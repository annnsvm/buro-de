import { useCallback, useEffect, useState, type FC, type MouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { GripVertical } from 'lucide-react';
import Icon from '@/components/ui/Icon';
import { useModal } from '@/components/modal';
import { ROUTES, getTeacherCourseEditPath } from '@/helpers/routes';
import LinkBtn from '@/components/ui/Link';
import { Button } from '@/components/ui';
import { apiInstance } from '@/api/apiInstance';
import { API_ENDPOINTS } from '@/api/apiEndpoints';
import ConfirmDeleteEntityModal from '@/features/course-managment/components/CourseManagementWorkspace/ConfirmDeleteEntityModal';
import { deleteCourseCopy } from '@/features/course-managment/domain/deleteCourseCopy';
import { isCourseComingSoon } from '@/features/courses-catalog/isCourseComingSoon';
import { prefetchCourseWorkspace } from '@/api/courseWorkspaceCache';
import { requestCourseTrial } from '@/features/courses-catalog/courseTrialFlow';
import { WaitlistDialog } from '@/features/waitlist';
import { useAppDispatch } from '@/redux/hooks';
import { selectIsAuthenticated } from '@/redux/slices/auth';
import { optimizeCloudinaryUrl } from '@/helpers/optimizeCloudinaryUrl';
import type { CourseCardProps } from '@/types/features/courses-catalog/CourseCard.types';
export type { CourseCardProps } from '@/types/features/courses-catalog/CourseCard.types';

/**
 * Чотири однакові слоти в підвалі кожної картки: заголовок (ціна або «готуємо»), тихий
 * рядок під ним, головна кнопка, друга кнопка. Висота слотів однакова навіть тоді, коли
 * слот порожній - саме через це «Повідомити, коли вийде» більше не стоїть вище за «Купити».
 */
const HEADLINE_ROW = 'flex min-h-9 flex-wrap items-baseline gap-x-2 gap-y-1';
const NOTE_ROW = 'min-h-5 text-sm leading-5 text-[var(--color-text-secondary)]';
const SECOND_ACTION_ROW = 'min-h-12';

const CourseCard: FC<CourseCardProps> = (rawProps) => {
  const {
    id,
    title,
    category,
    levelLabel,
    badge,
    imageUrl,
    description,
    price,
    openingOffer,
    lessonsCount,
    durationHours,
    rating,
    isAdded,
    progress,
    trialOnOffer = true,
    accessIsTrial = false,
    isPublished,
    variant = '',
    modulesCount: modulesCountProp,
    onCourseDeleted,
    dragHandleProps,
    isDragging = false,
    imagePriority = false,
  } = rawProps;

  const cleanPrice =
    parseFloat(
      String(price)
        .replace(/[^\d.,]/g, '')
        .replace(',', '.'),
    ) || 69;

  const asEuro = (value: number) =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency: 'EUR' }).format(value);

  /**
   * Знижку малює тільки сервер.
   *
   * Картка не рахує її сама і не вміє: або з відповіді прийшла пропозиція з живою ціною і
   * живою кількістю місць, або жодної перекресленої ціни немає. Перекреслена ціна - це
   * обіцянка, за яку магазин відповідає, і вона мусить збігатися з тим, що візьме каса.
   */
  const displayPrice = asEuro(openingOffer ? openingOffer.price : cleanPrice);

  
  const { pushUiModal } = useModal();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { t } = useTranslation();
  const isAuthenticated = useSelector(selectIsAuthenticated);

  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [resolvedModuleCount, setResolvedModuleCount] = useState<number | null>(null);
  const [isLoadingDeleteInfo, setIsLoadingDeleteInfo] = useState(false);
  const [isDeletingCourse, setIsDeletingCourse] = useState(false);

  const openCourseInfo = () => {
    pushUiModal({
      type: 'courseInfo',
      courseId: id,
      course: {
        id,
        title,
        category,
        levelLabel,
        badge,
        imageUrl,
        description,
        price,
        /** Без цього модалка показувала б звичайну ціну поруч зі знижкою на картці. */
        openingOffer,
        lessonsCount,
        durationHours,
        rating,
        isAdded,
        trialOnOffer,
        accessIsTrial,
        isPublished,
      },
    });
  };
  const handleCardClick = (e: MouseEvent) => {
    
    const isButtonClick = (e.target as HTMLElement).closest('button, a, input, form, label');
    
    if (isButtonClick) {
      return;
    }
  
    openCourseInfo();
  };
  const handleBuyClick = (e: MouseEvent) => {
    e.stopPropagation();
    openCourseInfo();
  };

  /**
   * Both buttons span the card and sit one under the other. Side by side they had to share
   * whatever width the price left, so "Спробувати безкоштовно" wrapped or pushed "Купити"
   * onto a line of its own, and every card broke in a different place.
   */
  const actionButtonBase =
    'inline-flex h-12 w-full items-center justify-center rounded-full px-5 text-base font-semibold transition-colors';
  const trialButtonClassName = `${actionButtonBase} border border-[var(--opacity-neutral-darkest-15)] bg-[var(--color-neutral-white)] text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)] hover:bg-[var(--opacity-neutral-darkest-5)]`;
  const primaryButtonClassName = `${actionButtonBase} bg-[var(--color-primary)] text-[var(--color-text-on-accent)] hover:bg-[var(--color-primary-hover)]`;

  /**
   * A trial is a standing free tier granted per course, not one trial per account,
   * so having a trial on another course must not hide the button here. Courses the
   * student already has access to render "Continue learning" via `isAdded` instead.
   */
  const canShowTrialButton = trialOnOffer;

  const handleTrialClick = async (e: MouseEvent) => {
    e.stopPropagation();
    if (!canShowTrialButton) return;
    /**
     * A student already on the trial has nothing to start, and must not be asked to.
     * `POST /start-trial` answers 409 Conflict on an existing access row, and
     * `requestCourseTrial` reads any failure as a dead end and drops them back on the
     * catalogue - so the button would look broken to exactly the people it is for. The
     * free modules are already theirs; this opens them.
     */
    if (accessIsTrial) {
      prefetchCourseWorkspace(id);
      navigate(`${ROUTES.COURSES}/${id}`);
      return;
    }
    await requestCourseTrial(id, isAuthenticated, dispatch, navigate);
  };

  const continueLearningButton = (
    <LinkBtn
      to={`${ROUTES.COURSES}/${id}`}
      variant="dark"
      className="!px-6 !py-3 !text-base"
      onMouseEnter={() => prefetchCourseWorkspace(id)}
    >
      {t('courses.continueLearning')}
    </LinkBtn>
  );

  const comingSoon = isCourseComingSoon({ isPublished, lessonsCount });

  /**
   * «Незабаром» нічого не продавав і нікого не запам'ятовував. Тепер курс, якого ще немає,
   * збирає пошти тих, хто його чекає: у день відкриття їм буде кому написати першими.
   * Ціни й "0 уроків" тут немає - на порожньому курсі вони лише підточують довіру до готових.
   */
  /**
   * Same three rows as a course on sale - a headline where the price goes, the main button,
   * and a quiet second row - so a course that is not out yet lines up with its neighbours
   * instead of starting its own layout.
   */
  const waitlistActions = (
    <div className="flex w-full flex-col gap-2">
      {/**
       * Панель рівно на висоту ціни й тихого рядка під нею.
       *
       * Доти тут було порожнє місце: курс, якого ще немає, не має ні ціни, ні кількості
       * уроків, і картка поруч із готовими виглядала недоробленою, а не «ще не вийшов».
       * Тепер місце ціни займає те єдине, що про такий курс правда: що він у роботі і
       * про що він буде.
       */}
      <div className="flex h-16 flex-col justify-center gap-0.5 overflow-hidden rounded-2xl bg-[var(--color-surface-section)] px-4">
        <p className="flex items-center gap-2 text-base leading-tight font-semibold text-[var(--color-neutral-darkest)]">
          <span
            aria-hidden
            className="size-2 shrink-0 animate-pulse rounded-full bg-[var(--color-accent-primary)]"
          />
          {t('courses.comingSoonTitle')}
        </p>
        {description ? (
          <p className="line-clamp-1 pl-4 text-xs leading-tight text-[var(--color-text-secondary)]">
            {description}
          </p>
        ) : null}
      </div>
      <WaitlistDialog
        topic="course"
        courseId={id}
        source="catalog-card"
        label={t('courses.notifyWhenOut')}
        buttonClassName={primaryButtonClassName}
        title={t('waitlist.courseTitle', { title })}
      />
      {/**
       * Обіцянка стоїть під кнопкою, на місці, де в сусідніх картках друга кнопка.
       * Над кнопкою вона читалася як умова, яку треба виконати, щоб натиснути.
       */}
      <p className={`${SECOND_ACTION_ROW} flex items-center justify-center text-center text-sm text-[var(--color-text-secondary)]`}>
        {t('courses.comingSoonNote')}
      </p>
    </div>
  );

  const purchaseActions = comingSoon ? (
    waitlistActions
  ) : (
    <div className="flex w-full flex-col gap-2">
      <p className={HEADLINE_ROW}>
        <span className="text-2xl font-semibold tracking-[-0.02em] text-[var(--color-neutral-darkest)]">
          {displayPrice}
        </span>
        {openingOffer ? (
          <>
            <span className="sr-only">{t('courses.openingInsteadOf')}</span>
            {/** Червона риска: саме вона читається як знижка, а не сірий дрібний напис. */}
            <s className="text-base text-[var(--color-text-secondary)] [text-decoration-color:var(--color-primary)] [text-decoration-thickness:2px]">
              {asEuro(openingOffer.fullPrice)}
            </s>
          </>
        ) : null}
      </p>
      {/**
       * Один тихий рядок під ціною: або скільки лишилося місць за ціною відкриття,
       * або «один платіж, назавжди», коли пропозиції немає.
       */}
      <p className={`${NOTE_ROW} ${openingOffer ? 'font-semibold text-[var(--color-primary)]' : ''}`}>
        {openingOffer
          ? t('courses.openingSeatsLeft', {
              count: openingOffer.seatsLeft,
              seats: openingOffer.seats,
            })
          : t('courses.priceOnce')}
      </p>
      <button type="button" onClick={handleBuyClick} className={primaryButtonClassName}>
        {t('courses.buyCourse')}
      </button>
      <div className={SECOND_ACTION_ROW}>
        {canShowTrialButton ? (
          <button
            type="button"
            onClick={handleTrialClick}
            className={trialButtonClassName}
            aria-label={t('courses.startTrialAria', { title })}
          >
            {t('courses.trial')}
          </button>
        ) : null}
      </div>
    </div>
  );

  const showPublicationBadge =
    variant === 'teacher-catalog' && typeof isPublished === 'boolean';

  const handleDeleteModalOpenChange = useCallback((open: boolean) => {
    setIsDeleteModalOpen(open);
    if (!open) {
      setResolvedModuleCount(null);
      setIsLoadingDeleteInfo(false);
    }
  }, []);

  useEffect(() => {
    if (!isDeleteModalOpen || variant !== 'teacher-catalog') return;
    if (typeof modulesCountProp === 'number') {
      setResolvedModuleCount(modulesCountProp);
      setIsLoadingDeleteInfo(false);
      return;
    }

    let cancelled = false;
    setIsLoadingDeleteInfo(true);
    setResolvedModuleCount(null);

    const load = async () => {
      try {
        const { data } = await apiInstance.get<{ modules?: unknown[] }>(
          API_ENDPOINTS.courses.byId(id),
        );
        if (cancelled) return;
        const n = Array.isArray(data.modules) ? data.modules.length : 0;
        setResolvedModuleCount(n);
      } catch {
        if (!cancelled) setResolvedModuleCount(0);
      } finally {
        if (!cancelled) setIsLoadingDeleteInfo(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [isDeleteModalOpen, variant, id, modulesCountProp]);

  const handleRemoveCourseClick = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDeleteModalOpen(true);
  };

  let buttonsComponent = null;
  switch (variant) {
    case 'teacher-catalog': {
      buttonsComponent = (
        <div className="flex w-full min-w-0 flex-col gap-2 sm:gap-3">
          <div className="flex w-full min-w-0 flex-row items-stretch gap-2 sm:gap-3">
            <span className="min-w-0 flex-1" onClick={(e) => e.stopPropagation()}>
              <LinkBtn
                to={getTeacherCourseEditPath(id)}
                variant="dark"
                className="min-w-0 w-full !w-auto"
              >
                Edit course
              </LinkBtn>
            </span>
            <Button
              type="button"
              variant="outlineDark"
              className="min-w-0 flex-1"
              onClick={handleRemoveCourseClick}
              aria-label={`Remove course ${title}`}
            >
              Remove course
            </Button>
          </div>
        </div>
      );
      break;
    }

    case 'my-learning': {
      buttonsComponent = (
        <>
          {/**
           * Where the student got to, on the card they choose from. Without it the list
           * of started courses says nothing about any of them, and the only way to find
           * out was to open each one.
           */}
          {progress ? (
            <div className="w-full">
              <div className="flex items-baseline justify-between gap-2 text-xs text-[var(--color-text-secondary)]">
                <span>
                  {t('courses.progressOf', {
                    completed: progress.completed,
                    total: progress.total,
                  })}
                </span>
                <span className="font-semibold tabular-nums text-[var(--color-text-primary)]">
                  {progress.percent}%
                </span>
              </div>
              <div
                className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-surface-section)]"
                role="progressbar"
                aria-valuenow={progress.percent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={t('courses.courseProgress')}
              >
                <div
                  className="h-full rounded-full bg-[var(--color-primary)] transition-[width]"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
            </div>
          ) : null}
          {/**
           * Only a course that was bought simply carries on. A trial is an unbought
           * course the student happens to have opened part of, so it gets the catalogue's
           * own panel - the price, "try" and "buy" - under a progress bar that counts the
           * whole course. "25 of 111" above "buy" is the whole argument.
           */}
          {accessIsTrial ? purchaseActions : continueLearningButton}
        </>
      );
      break;
    }

    case 'catalog': {
      if (isAdded) {
        /**
         * "Has" used to cover both a purchase and a trial, and the two were drawn
         * identically: "continue learning", no price, nothing left to buy. The free part
         * of a course was therefore the last thing the catalogue would offer anybody.
         */
        buttonsComponent = accessIsTrial ? purchaseActions : continueLearningButton;
      } else {
        buttonsComponent = purchaseActions;
      }
      break;
    }

    default:
      buttonsComponent = purchaseActions;
  }

  const moduleCountForModal =
    typeof modulesCountProp === 'number' ? modulesCountProp : resolvedModuleCount;

  const deleteDescription =
    moduleCountForModal === null && isLoadingDeleteInfo
      ? t('courses.loadingCourseDetails')
      : deleteCourseCopy(moduleCountForModal ?? 0);

  const isDeleteSubmitBlocked =
    isDeletingCourse || (moduleCountForModal === null && isLoadingDeleteInfo);
  return (
    <>
      <article
        tabIndex={0}
        onClick={handleCardClick}
         
  onKeyDown={(e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openCourseInfo();
    }
  }}
        className={`group flex h-full w-full min-w-0 cursor-pointer flex-col overflow-hidden rounded-2xl border border-[var(--opacity-neutral-darkest-15)] bg-[var(--color-neutral-white)] shadow-sm transition-shadow hover:shadow-md ${isDragging ? 'ring-2 ring-[var(--color-primary)] shadow-xl' : ''}`}
      >
        <div className="relative aspect-[16/10] w-full overflow-hidden">
          {dragHandleProps ? (
            <button
              type="button"
              ref={dragHandleProps.ref}
              {...(() => {
                const { ref: _ref, ...rest } = dragHandleProps;
                return rest;
              })()}
              onClick={(e) => e.stopPropagation()}
              className="absolute top-3 right-3 z-10 flex h-9 w-9 cursor-grab items-center justify-center rounded-full border border-[var(--opacity-neutral-darkest-15)] bg-[var(--color-neutral-white)] text-[var(--color-text-secondary)] shadow-sm transition hover:border-[var(--color-primary)] hover:text-[var(--color-primary)] active:cursor-grabbing"
            >
              <GripVertical className="h-5 w-5" aria-hidden />
            </button>
          ) : null}
          <img
            src={optimizeCloudinaryUrl(imageUrl, 'card')}
            alt={title}
            width={405}
            height={253}
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
            loading={imagePriority ? 'eager' : 'lazy'}
            fetchPriority={imagePriority ? 'high' : undefined}
            decoding="async"
          />
          {/**
           * Стан курсу видно, не читаючи картки. Праворуч, бо ліворуч на обкладинках
           * часто стоїть власний напис, а позначка вчительки про публікацію - зліва.
           */}
          {comingSoon && variant !== 'teacher-catalog' ? (
            <span className="absolute top-4 right-4 inline-flex items-center justify-center rounded-full bg-[var(--color-accent-primary)] px-3.5 py-1.5 text-xs font-bold leading-none tracking-[0.08em] text-[var(--color-cod-gray-base)] uppercase shadow-sm">
              {t('courses.comingSoonBadge')}
            </span>
          ) : null}
          <div className="absolute top-4 left-4 flex flex-wrap items-center gap-2">
            {showPublicationBadge ? (
              <span
                className={
                  isPublished
                    ? 'inline-flex items-center justify-center rounded-full bg-[#16a34a] px-3.5 py-1.5 text-xs font-semibold leading-none text-white shadow-sm sm:text-sm'
                    : 'inline-flex items-center justify-center rounded-full bg-[#f06a4d] px-3.5 py-1.5 text-xs font-semibold leading-none text-white shadow-sm sm:text-sm'
                }
              >
                {isPublished ? t('courses.published') : t('courses.unpublished')}
              </span>
            ) : null}
          </div>

        </div>
        <div className="flex flex-1 flex-col p-5">
          {/**
           * Назва крупна і притиснута до верху, кнопки - до низу. Висоту під другий
           * рядок назви більше не тримаємо порожньою: у картки з коротким заголовком
           * між назвою і ціною зяяла діра. Рівняння лишилося, бо підвал у всіх карток
           * однаковий і стоїть на дні, а не на відстані від заголовка.
           */}
          <h3 className="line-clamp-2 text-2xl leading-[1.15] font-semibold tracking-[-0.02em] text-[var(--color-neutral-darkest)]">
            {title}
          </h3>

          {/**
           * Факти плашками під назвою. Опису тут немає: два речення, обрізані на
           * півслові, нікого ще не переконали, а повний опис відкриває модалка.
           */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center rounded-full bg-[var(--color-neutral-darkest)] px-2.5 py-1 text-xs font-bold leading-none text-[var(--color-text-on-accent)]">
              {levelLabel}
            </span>
            {comingSoon && variant !== 'teacher-catalog' ? null : (
              <>
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-surface-section)] px-2.5 py-1 text-xs font-medium leading-none text-[var(--color-text-primary)]">
                  <Icon name="icon-book" size={13} />
                  {t('courses.lessonsCount', { count: lessonsCount })}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-surface-section)] px-2.5 py-1 text-xs font-medium leading-none text-[var(--color-text-primary)]">
                  <Icon name="icon-schedule" size={13} />
                  {durationHours}h
                </span>
              </>
            )}
          </div>

          <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-6">
            {buttonsComponent}
          </div>
        </div>
        
      </article>

      {variant === 'teacher-catalog' ? (
        <ConfirmDeleteEntityModal
          isOpen={isDeleteModalOpen}
          handleOpenChange={handleDeleteModalOpenChange}
          title={t('courses.deleteCourseTitle')}
          description={deleteDescription}
          confirmButtonLabel={t('common.delete')}
          isSubmitting={isDeleteSubmitBlocked}
          onConfirm={async () => {
            setIsDeletingCourse(true);
            try {
              await apiInstance.delete(API_ENDPOINTS.courses.delete(id));
              onCourseDeleted?.();
            } finally {
              setIsDeletingCourse(false);
            }
          }}
        />
      ) : null}
    </>
  );
};

export default CourseCard;
