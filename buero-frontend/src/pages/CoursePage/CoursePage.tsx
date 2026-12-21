import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type SimpleBarCore from 'simplebar-core';
import { useSelector } from 'react-redux';
import { NavLink, useParams, useSearchParams } from 'react-router-dom';

import {
  getCachedCourseProgress,
  getCachedCourseTree,
  invalidateCourseWorkspace,
} from '@/api/courseWorkspaceCache';
import CheckoutButton from '@/features/subscriptions/components/CheckoutButton';
import { startCourseTrialRequest } from '@/features/courses-catalog/courseTrialFlow';
import { invalidateMyLearningCourses } from '@/api/myLearningCourses';
import { completeCourseMaterial, markLessonOpened } from '@/api/progressApi';
import { readOpeningOffer } from '@/api/openingOffer';
import type { CourseModule } from '@/features/courses-catalog/CourseStructure';
import {
  CourseLearningSidebar,
  CoursePageSkeleton,
  MaterialWindow,
} from '@/features/course-learning';
import LessonAttachments from '@/features/course-learning/MaterialWindow/LessonAttachments';
import QuizPanel, { type QuizResultSummary } from '@/features/course-learning/QuizPanel/QuizPanel';
import WritingPanel from '@/features/course-learning/WritingPanel/WritingPanel';
import PracticePanel from '@/features/course-learning/PracticePanel/PracticePanel';

import type { LearningLesson } from '@/types/features/learning/LearningPage.types';
import { getErrorMessage } from '@/helpers/getErrorMessage';
import CourseWorkspaceHeader from '@/components/layout/Header/CourseWorkspaceHeader';
import { WorkspaceScrollArea } from '@/components/modal';
import { ROUTES } from '@/helpers/routes';
import { selectCurrentUser, selectUserRole } from '@/redux/slices/user/userSelectors';
import useModal from '@/components/modal/context/useModal';
import {
  type ApiCourseWithTree,
  buildLearningLessonFromMaterial,
  findLockedModuleIds,
  findLockedMaterialIds,
  findNextMaterialId,
  nextStepKind,
  findNextModuleFirstMaterialId,
  flattenMaterialsInOrder,
  formatMaterialDuration,
  hasAnyUnlockedMaterial,
  mapApiModulesToCourseStructure,
  scopeToUnlockedModules,
  parseDurationLabelToSeconds,
  mapApiAttachments,
  resolveSelectedMaterialId,
  findLockedMaterialTitle,
} from './coursePageMappers';
import { courseProgress } from './courseProgress';

/**
 * The lesson is carried as a query parameter rather than a path segment. It gives the
 * same refresh, back button and bookmark behaviour without touching the route table,
 * and the module need not appear in the address at all - a lesson already knows which
 * module it belongs to.
 */
const LESSON_PARAM = 'lesson';

const CoursePage: React.FC = () => {
  const { t } = useTranslation();
  const { courseId } = useParams<{ courseId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { pushUiModal } = useModal();

  const [course, setCourse] = useState<ApiCourseWithTree | null>(null);
  const [loadStatus, setLoadStatus] = useState<'idle' | 'loading' | 'error'>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [quizResult, setQuizResult] = useState<QuizResultSummary | null>(
    null,
  );
  const [completedMaterialIds, setCompletedMaterialIds] = useState<Set<string>>(() => new Set());
  const [videoCompletionSaving, setVideoCompletionSaving] = useState(false);
  const [videoCompletionError, setVideoCompletionError] = useState<string | null>(null);
  const [courseOutline, setCourseOutline] = useState<CourseModule[]>([]);
  /**
   * Every lesson in the course, including the ones behind the paywall.
   *
   * Progress is measured against the whole course rather than against the part this
   * student can open. On a trial that is the honest figure - and the useful one: finishing
   * the free modules showed "25 of 25, 100%", which reads as a course completed when most
   * of it has not been seen. Against the real total the bar fills a little and stops, which
   * is what it means.
   *
   * Kept apart because `course` holds only the modules the student may study; see
   * `scopeToUnlockedModules`.
   */
  const [lessonsInWholeCourse, setLessonsInWholeCourse] = useState(0);
  const [lockedModuleIds, setLockedModuleIds] = useState<ReadonlySet<string>>(() => new Set());
  /** Lessons past the free start of a module a trial opens only partly. */
  const [lockedMaterialIds, setLockedMaterialIds] = useState<ReadonlySet<string>>(() => new Set());
  const [courseStructureMobileOpen, setCourseStructureMobileOpen] = useState(false);
  /** No enrolment and no trial yet: offer both instead of a dead end. */
  const [noAccess, setNoAccess] = useState(false);
  const [trialStarting, setTrialStarting] = useState(false);
  const [trialFailed, setTrialFailed] = useState(false);
  /** Bumped after a trial starts, so the course loads again with its new access. */
  const [reloadKey, setReloadKey] = useState(0);
  /** A lesson asked for by link (e.g. from the club cabinet) that is not open to this student. */
  const [paywallLesson, setPaywallLesson] = useState<string | null>(null);
  const mainScrollRef = useRef<SimpleBarCore | null>(null);
  const currentUser = useSelector(selectCurrentUser);
  const userRole = useSelector(selectUserRole);


  useEffect(() => {
    if (!courseId) return;

    let cancelled = false;
    const load = async () => {
      setLoadStatus('loading');
      setLoadError(null);
      setNoAccess(false);
      setCourseOutline([]);
      setLockedModuleIds(new Set());
      setLockedMaterialIds(new Set());
      setCompletedMaterialIds(new Set());
      try {
        const [data, progress] = await Promise.all([
          getCachedCourseTree(courseId),
          getCachedCourseProgress(courseId),
        ]);
        if (cancelled) return;

        /**
         * The server now withholds content for modules the user has not paid for, so
         * a course with nothing unlocked cannot be studied at all. Say so instead of
         * rendering an empty player.
         */
        if ((data.modules?.length ?? 0) > 0 && !hasAnyUnlockedMaterial(data)) {
          setNoAccess(true);
          setLoadError(t('coursePage.noAccess'));
          setLoadStatus('error');
          setCourse(null);
          return;
        }

        const courseForUi = scopeToUnlockedModules(data);
        setCourse(courseForUi);
        /** Counted before the locked modules are dropped, which is the whole point. */
        setLessonsInWholeCourse(flattenMaterialsInOrder(data).length);

        // The full outline stays visible; locked modules are marked, not hidden.
        setCourseOutline(mapApiModulesToCourseStructure(data.modules ?? []));
        setLockedModuleIds(findLockedModuleIds(data));
        setLockedMaterialIds(findLockedMaterialIds(data));
        const requested = new URLSearchParams(window.location.search).get(LESSON_PARAM);
        setPaywallLesson(requested ? findLockedMaterialTitle(data, requested) : null);

        setQuizResult(null);
        setCompletedMaterialIds(
          new Set(progress?.completed_materials.map((row) => row.course_material_id) ?? []),
        );
        setLoadStatus('idle');
      } catch (err: unknown) {
        if (cancelled) return;
        const status =
          err && typeof err === 'object' && 'response' in err
            ? (err as { response?: { status?: number } }).response?.status
            : undefined;
        if (status === 403) {
          setNoAccess(true);
          setLoadError(t('coursePage.noAccess'));
          setLoadStatus('error');
          setCourse(null);
          return;
        }
        const message =
          err && typeof err === 'object' && 'response' in err
            ? String(
                (err as { response?: { data?: { message?: unknown } } }).response?.data?.message ??
                  '',
              )
            : err instanceof Error
              ? err.message
              : t('coursePage.loadFailed');
        setLoadError(message || t('coursePage.loadFailed'));
        setLoadStatus('error');
        setCourse(null);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [courseId, t, reloadKey]);

  const startTrialHere = useCallback(async () => {
    if (!courseId) return;
    setTrialStarting(true);
    setTrialFailed(false);
    try {
      await startCourseTrialRequest(courseId);
      invalidateCourseWorkspace(courseId);
      invalidateMyLearningCourses();
      setReloadKey((key) => key + 1);
    } catch {
      setTrialFailed(true);
    } finally {
      setTrialStarting(false);
    }
  }, [courseId]);

  const structureModules = useMemo(() => {
    if (courseOutline.length > 0) return courseOutline;
    return mapApiModulesToCourseStructure(course?.modules);
  }, [courseOutline, course?.modules]);

  const flatMaterials = useMemo(() => (course ? flattenMaterialsInOrder(course) : []), [course]);

  /**
   * The lesson being read lives in the address bar, not in component state. Keeping it
   * in state meant a refresh threw the student back to the start of the course, the
   * back button left the page entirely, and a lesson could not be bookmarked.
   */
  const lessonParam = searchParams.get(LESSON_PARAM);
  const selectedMaterialId = useMemo(
    () => resolveSelectedMaterialId(flatMaterials, lessonParam, completedMaterialIds),
    [flatMaterials, lessonParam, completedMaterialIds],
  );

  /**
   * Writes that fallback into the address as soon as the course is known, replacing the
   * entry rather than adding one - arriving at a course should not put a step in the
   * history that the back button has to walk through.
   *
   * It also pins the lesson down. Left unpinned, finishing a video would change where
   * "no lesson named" points to, and the student would be moved on mid-lesson.
   */
  useEffect(() => {
    if (!selectedMaterialId || selectedMaterialId === lessonParam) return;
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set(LESSON_PARAM, selectedMaterialId);
        return next;
      },
      { replace: true },
    );
  }, [selectedMaterialId, lessonParam, setSearchParams]);

  /** Moving to another lesson is a step the back button can undo. */
  const goToMaterial = useCallback(
    (materialId: string) => {
      setQuizResult(null);
      setSearchParams((current) => {
        const next = new URLSearchParams(current);
        next.set(LESSON_PARAM, materialId);
        /**
         * Whichever practice block was open belonged to the lesson being left. Carried over,
         * the next lesson's practice would open straight into a block the student never
         * chose - and on Hören, into one that may not exist there at all.
         */
        next.delete('block');
        return next;
      });
    },
    [setSearchParams],
  );

  const selectedMaterial = useMemo(
    () => flatMaterials.find((r) => r.material.id === selectedMaterialId)?.material,
    [flatMaterials, selectedMaterialId],
  );

  const selectedModuleId = useMemo(
    () => flatMaterials.find((r) => r.material.id === selectedMaterialId)?.moduleId ?? null,
    [flatMaterials, selectedMaterialId],
  );

  /**
   * The module's own name, for a heading that has to say which module it belongs to.
   *
   * A module test falls back to "Final test: Module 2" when the teacher has not named it
   * herself - the test of one module has to be told from the test of another, and the
   * material's default name cannot do that on its own.
   */
  const selectedModuleTitle = useMemo(
    () =>
      structureModules.find((module) => module.id === selectedModuleId)?.title ?? null,
    [structureModules, selectedModuleId],
  );

  /**
   * A practice opens on its hub of blocks; a quiz and the module test go straight to their
   * questions. Both end up in the same question panel - the hub is a step in front of it.
   */
  const isPracticeSelected = Boolean(
    selectedMaterial && String(selectedMaterial.type).toLowerCase() === 'practice',
  );
  const isQuizSelected = Boolean(
    selectedMaterial && String(selectedMaterial.type).toLowerCase() === 'quiz',
  );
  const isWritingSelected = Boolean(
    selectedMaterial && String(selectedMaterial.type).toLowerCase() === 'writing',
  );
  /** The video player is for everything that is not a step of its own. */
  const showsOwnPanel = isQuizSelected || isWritingSelected || isPracticeSelected;


  const currentLesson: LearningLesson | undefined = useMemo(() => {
    if (!course?.title) return undefined;
    const idx = flatMaterials.findIndex((r) => r.material.id === selectedMaterialId);
    const ref = idx >= 0 ? flatMaterials[idx] : flatMaterials[0];
    if (!ref) return undefined;
    const base = buildLearningLessonFromMaterial(
      course.title,
      ref.material,
      idx >= 0 ? idx : 0,
      flatMaterials.length,
    );
    const { done, total, percent } = courseProgress(
      flatMaterials,
      completedMaterialIds,
      lessonsInWholeCourse,
    );
    return {
      ...base,
      progress: percent,
      progressText: t('coursePage.progressCompletedText', { current: done, total }),
    };
  }, [
    course,
    flatMaterials,
    lessonsInWholeCourse,
    selectedMaterialId,
    completedMaterialIds,
    t,
  ]);

  const isStudentVideoProgress =
    currentUser?.role === 'student' &&
    Boolean(
      selectedMaterialId &&
      selectedMaterial &&
      String(selectedMaterial.type).toLowerCase() === 'video',
    );

  const videoFallbackSeconds = useMemo(() => {
    if (!selectedMaterial || String(selectedMaterial.type).toLowerCase() !== 'video') return null;
    return parseDurationLabelToSeconds(formatMaterialDuration(selectedMaterial)) ?? 480;
  }, [selectedMaterial]);

  /**
   * A practice counts towards the course once its required blocks are behind the student.
   *
   * Recorded here rather than inside the practice, for the same reason the video's completion
   * is: this page owns the set of finished materials and the ids the endpoint needs. It is
   * silent on failure - a student in the middle of a lesson should not be interrupted by a
   * bookkeeping error, and the next visit records it again.
   */
  /**
   * Tells the server which lesson is open, so "continue" leads back here.
   *
   * Opening a lesson asks the server for nothing - the whole course tree came in one
   * request and this is navigation inside the page - so unless it is reported, the server
   * only ever learns what was *finished*, and the card goes on offering the first
   * unfinished lesson, often one already read past.
   *
   * Teachers are left out: a teacher reading a course is not a student's bookmark.
   */
  useEffect(() => {
    if (!courseId || !selectedMaterialId) return;
    if (currentUser?.role !== 'student') return;
    void markLessonOpened(courseId, selectedMaterialId);
  }, [courseId, selectedMaterialId, currentUser?.role]);

  const handlePracticeComplete = useCallback(async () => {
    if (!courseId || !selectedMaterialId || !selectedModuleId) return;
    if (currentUser?.role !== 'student') return;
    if (completedMaterialIds.has(selectedMaterialId)) return;
    const materialId = selectedMaterialId;
    try {
      await completeCourseMaterial(courseId, selectedModuleId, materialId);
      setCompletedMaterialIds((prev) => new Set(prev).add(materialId));
    } catch {
      /** Left unrecorded; the practice itself is unaffected and the next visit tries again. */
    }
  }, [courseId, selectedMaterialId, selectedModuleId, currentUser?.role, completedMaterialIds]);

  const handleMarkVideoComplete = useCallback(async () => {
    if (!courseId || !selectedMaterialId || !selectedModuleId || currentUser?.role !== 'student') {
      return;
    }
    setVideoCompletionError(null);
    setVideoCompletionSaving(true);
    try {
      await completeCourseMaterial(courseId, selectedModuleId, selectedMaterialId);
      setCompletedMaterialIds((prev) => new Set(prev).add(selectedMaterialId));
    } catch (err: unknown) {
      setVideoCompletionError(getErrorMessage(err, t('coursePage.progressUpdateFailed')));
    } finally {
      setVideoCompletionSaving(false);
    }
  }, [courseId, selectedMaterialId, selectedModuleId, currentUser?.role, t]);

  const handleSelectLesson = useCallback(
    (payload: { moduleId: string; materialId: string }) => {
      if (lockedModuleIds.has(payload.moduleId)) return;
      if (lockedMaterialIds.has(payload.materialId)) return;
      goToMaterial(payload.materialId);
    },
    [goToMaterial, lockedModuleIds, lockedMaterialIds],
  );

  /**
   * The next step through the course, whatever kind of material it is.
   *
   * This used to look for the next *video*, so "next lesson" stepped straight over the
   * quiz that belongs to the lesson just watched - the student was carried past the
   * practice without being shown it.
   */
  const nextMaterialId = useMemo(
    () => findNextMaterialId(flatMaterials, selectedMaterialId),
    [flatMaterials, selectedMaterialId],
  );

  /** What the button after a video should call the thing it leads to. */
  const nextStep = useMemo(
    () =>
      nextStepKind(
        flatMaterials.find((row) => row.material.id === nextMaterialId)?.material,
      ),
    [flatMaterials, nextMaterialId],
  );

  const handleNextLesson = useCallback(() => {
    if (!nextMaterialId) return;
    goToMaterial(nextMaterialId);
  }, [nextMaterialId, goToMaterial]);

  /**
   * Where a finished quiz leads. A lesson quiz goes to the next lesson of any kind; a
   * module test goes to the first lesson of the next module, because finishing a test
   * means the module is behind you even when material still follows it in order.
   *
   * Undefined at the end of the course, which hides the button rather than offering a
   * step that goes nowhere.
   */
  const quizMoveOnTarget = useMemo(() => {
    if (!isQuizSelected || !selectedMaterialId) return null;
    const isTest = selectedMaterial?.quizMode === 'test';
    return isTest
      ? findNextModuleFirstMaterialId(flatMaterials, selectedMaterialId)
      : findNextMaterialId(flatMaterials, selectedMaterialId);
  }, [isQuizSelected, selectedMaterial, selectedMaterialId, flatMaterials]);

  const isFirstScrollRef = useRef(true);
  useEffect(() => {
    const el = mainScrollRef.current?.getScrollElement();
    if (!el) return;
    if (isFirstScrollRef.current) {
      el.scrollTo({ top: 0 });
      isFirstScrollRef.current = false;
    } else {
      el.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [selectedMaterialId]);

  useEffect(() => {
    setVideoCompletionError(null);
  }, [selectedMaterialId]);

  const handleAddWord = useCallback(() => {
    pushUiModal({ type: 'addVocabulary' });
  }, [pushUiModal]);

  if (!courseId) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--color-neutral-white)]">
        <p className="text-[var(--color-text-secondary)]">{t('coursePage.missingId')}</p>
      </div>
    );
  }

  if (loadStatus === 'loading') {
    return <CoursePageSkeleton />;
  }

  if (loadStatus === 'error' || !course) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[var(--color-neutral-white)] px-4">
        {noAccess && courseId ? (
          <div className="flex max-w-md flex-col items-center gap-4 text-center">
            <h1 className="text-2xl font-semibold text-[var(--color-text-primary)]">
              {t('coursePage.noAccessTitle')}
            </h1>
            <p className="text-[var(--color-neutral-dark)]">{t('coursePage.noAccessText')}</p>
            <div className="flex w-full flex-col items-center gap-3 sm:flex-row sm:justify-center">
              <CheckoutButton
                courseId={courseId}
                label={t('coursePage.buyFullCourse')}
                className="w-full rounded-full bg-[var(--color-primary)] px-5 py-2.5 text-[1.0625rem] font-medium text-[var(--color-text-on-accent)] hover:bg-[var(--color-primary-hover)] sm:w-auto"
              />
              <button
                type="button"
                onClick={() => void startTrialHere()}
                disabled={trialStarting}
                className="w-full rounded-full border border-[var(--opacity-neutral-darkest-15)] px-5 py-2.5 text-[1.0625rem] text-[var(--color-text-primary)] hover:border-[var(--color-primary)] disabled:opacity-60 sm:w-auto"
              >
                {t('coursePage.tryFreeLessons')}
              </button>
            </div>
            {trialFailed ? (
              <p className="text-sm text-[var(--color-error)]">{t('coursePage.trialFailed')}</p>
            ) : null}
          </div>
        ) : (
          <p className="max-w-md text-center text-[var(--color-error)]">
            {loadError ?? t('coursePage.notFound')}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-center gap-4">
          <NavLink
            to={ROUTES.COURSES}
            className="rounded-full border border-[var(--opacity-neutral-darkest-15)] px-4 py-2 text-[1.125rem] text-[var(--color-text-primary)] hover:border-[var(--color-primary)]"
          >
            {t('coursePage.allCourses')}
          </NavLink>
          <NavLink
            to={ROUTES.MY_LEARNING}
            className="rounded-full bg-[var(--color-primary)] px-4 py-2 text-[1.125rem] text-[var(--color-text-on-accent)] hover:bg-[var(--color-primary-hover)]"
          >
            {t('header.myLearning')}
          </NavLink>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-[100vh] overflow-hidden bg-[var(--color-surface-section)]">
      {paywallLesson !== null && courseId ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="locked-lesson-title"
            className="w-full max-w-md rounded-3xl bg-[var(--color-neutral-white)] p-6 text-center shadow-2xl"
          >
            <h2
              id="locked-lesson-title"
              className="text-xl font-semibold text-[var(--color-text-primary)]"
            >
              {t('coursePage.lockedFromLinkTitle')}
            </h2>
            {paywallLesson ? (
              <p className="mt-2 font-medium text-[var(--color-text-primary)]">«{paywallLesson}»</p>
            ) : null}
            <p className="mt-2 text-[var(--color-neutral-dark)]">
              {t('coursePage.lockedFromLinkText')}
            </p>
            <div className="mt-5 flex flex-col gap-3">
              <CheckoutButton
                courseId={courseId}
                label={t('coursePage.buyFullCourse')}
                className="w-full rounded-full bg-[var(--color-primary)] px-5 py-2.5 text-[1.0625rem] font-medium text-[var(--color-text-on-accent)] hover:bg-[var(--color-primary-hover)]"
              />
              <button
                type="button"
                onClick={() => setPaywallLesson(null)}
                className="w-full rounded-full border border-[var(--opacity-neutral-darkest-15)] px-5 py-2.5 text-[1.0625rem] text-[var(--color-text-primary)] hover:border-[var(--color-primary)]"
              >
                {t('coursePage.lockedFromLinkLater')}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      <CourseLearningSidebar
        modules={structureModules}
        onSelectLesson={handleSelectLesson}
        selectedMaterialId={selectedMaterialId}
        completedMaterialIds={completedMaterialIds}
        lockedModuleIds={lockedModuleIds}
        lockedMaterialIds={lockedMaterialIds}
        checkoutCourseId={
          lockedModuleIds.size > 0 || lockedMaterialIds.size > 0 ? courseId : undefined
        }
        coursePrice={course.price ?? null}
        courseOpeningOffer={readOpeningOffer(course)}
        courseStructureMobileOpen={courseStructureMobileOpen}
        onCourseStructureMobileChange={setCourseStructureMobileOpen}
        hideMobileFloatingStructureButton
      />

      <WorkspaceScrollArea
        ref={mainScrollRef}
        className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-[var(--color-soapstone-base)]"
      >
        <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col bg-[var(--color-soapstone-base)]">
        <CourseWorkspaceHeader
          desktopStart={
            <>
              <NavLink
                to={ROUTES.COURSES}
                className="text-[1.125rem] text-[var(--color-text-primary)] hover:text-[var(--color-primary)]"
              >
                {t('coursePage.allCourses')}
              </NavLink>
              {userRole === 'student' ? (
                <NavLink
                  to={ROUTES.MY_LEARNING}
                  className="text-[1.125rem] text-[var(--color-text-primary)] hover:text-[var(--color-primary)]"
                >
                  {t('header.myLearning')}
                </NavLink>
              ) : null}
              {userRole === 'student' ? (
                <NavLink
                  to={ROUTES.VOCABULARY.replace(':courseId', courseId)}
                  className="text-[1.125rem] font-bold text-[var(--color-text-primary)] hover:text-[var(--color-primary)]"
                >
                  {t('coursePage.vocabulary')}
                </NavLink>
              ) : null}
            </>
          }
          renderMobileNav={({ className: navClass }) => (
            <nav className={navClass} aria-label={t('coursePage.quickLinks')}>
              <NavLink
                to={ROUTES.COURSES}
                className={({ isActive }) =>
                  [
                    'text-lg font-medium transition-colors',
                    isActive
                      ? 'text-[var(--color-primary)]'
                      : 'text-white/95 hover:text-[var(--color-primary)]',
                  ].join(' ')
                }
              >
                {t('coursePage.allCourses')}
              </NavLink>
              {userRole === 'student' ? (
                <NavLink
                  to={ROUTES.MY_LEARNING}
                  className={({ isActive }) =>
                    [
                      'text-lg font-medium transition-colors',
                      isActive
                        ? 'text-[var(--color-primary)]'
                        : 'text-white/95 hover:text-[var(--color-primary)]',
                    ].join(' ')
                  }
                >
                  {t('header.myLearning')}
                </NavLink>
              ) : null}
              {userRole === 'student' ? (
                <NavLink
                  to={ROUTES.VOCABULARY.replace(':courseId', courseId)}
                  className={({ isActive }) =>
                    [
                      'text-lg font-bold transition-colors',
                      isActive
                        ? 'text-[var(--color-primary)]'
                        : 'text-white/95 hover:text-[var(--color-primary)]',
                    ].join(' ')
                  }
                >
                  {t('coursePage.vocabulary')}
                </NavLink>
              ) : null}
            </nav>
          )}
          onOpenCourseStructure={() => setCourseStructureMobileOpen(true)}
        />

        <section
          className="flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--color-soapstone-base)]"
          aria-label={t('coursePage.lessonContent')}
        >
          {flatMaterials.length === 0 ? (
            <div className="flex flex-1 items-center justify-center p-8 text-[var(--color-text-secondary)]">
              {t('coursePage.noLessons')}
            </div>
          ) : null}
          {flatMaterials.length > 0 && currentLesson && !showsOwnPanel ? (
            <MaterialWindow
              key={selectedMaterialId ?? currentLesson.materialId ?? currentLesson.videoUrl}
              lesson={currentLesson}
              courseId={courseId}
              moduleId={selectedModuleId ?? undefined}
              hasNextLesson={Boolean(nextMaterialId)}
              nextStepKind={nextStep}
              onNextLesson={handleNextLesson}
              isVideoLessonCompleted={
                isStudentVideoProgress && selectedMaterialId
                  ? completedMaterialIds.has(selectedMaterialId)
                  : false
              }
              onMarkVideoComplete={
                isStudentVideoProgress && selectedModuleId ? handleMarkVideoComplete : undefined
              }
              isVideoCompletionSaving={videoCompletionSaving}
              videoCompletionError={videoCompletionError}
              fallbackMarkReadyAfterSeconds={videoFallbackSeconds}
              onAddWord={handleAddWord}
            />
          ) : null}
          {flatMaterials.length > 0 && isQuizSelected && selectedMaterial ? (
            <QuizPanel
              key={selectedMaterial.id}
              courseMaterialId={selectedMaterial.id}
              courseId={courseId}
              moduleId={selectedModuleId ?? undefined}
              quizMaterialTitle={selectedMaterial.title || t('coursePage.quiz')}
              moduleTitle={selectedModuleTitle}
              attachments={mapApiAttachments(selectedMaterial.attachments)}
              onQuizResult={setQuizResult}
              onMoveOn={
                quizMoveOnTarget ? () => goToMaterial(quizMoveOnTarget) : undefined
              }
            />
          ) : null}
          {flatMaterials.length > 0 && isPracticeSelected && selectedMaterial ? (
            <PracticePanel
              key={selectedMaterial.id}
              courseMaterialId={selectedMaterial.id}
              courseId={courseId}
              moduleId={selectedModuleId ?? undefined}
              attachments={mapApiAttachments(selectedMaterial.attachments)}
              onMoveOn={
                nextMaterialId ? () => goToMaterial(nextMaterialId) : undefined
              }
              nextStepLabel={t(`coursePage.nextStep.${nextStep}`)}
              onAllRequiredDone={handlePracticeComplete}
            />
          ) : null}
          {flatMaterials.length > 0 && isWritingSelected && selectedMaterial ? (
            <WritingPanel
              key={selectedMaterial.id}
              courseMaterialId={selectedMaterial.id}
              courseId={courseId}
              moduleId={selectedModuleId ?? undefined}
              materialTitle={selectedMaterial.title || t('writing.title')}
              attachments={mapApiAttachments(selectedMaterial.attachments)}
            />
          ) : null}
        </section>
        </div>
      </WorkspaceScrollArea>

    </div>
  );
};

export default CoursePage;
