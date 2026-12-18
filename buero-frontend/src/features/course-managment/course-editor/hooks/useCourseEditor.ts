import { useCallback } from 'react';

import { useCourseEditorEffects } from './effects/useCourseEditorEffects';
import { useCourseEditorHandlers } from './handlers/useCourseEditorHandlers';
import { useCourseEditorRouter } from './router/useCourseEditorRouter';
import { useCourseEditorState } from './state/useCourseEditorState';
import { useCourseEditorTree } from './tree/useCourseEditorTree';
import { useCourseEditorStructureDnd } from './useCourseEditorStructureDnd';

export const useCourseEditor = () => {
  const router = useCourseEditorRouter();
  const state = useCourseEditorState();
  /**
   * Stable, and it has to be.
   *
   * Written inline this was a new function on every render, which gave
   * `syncCourseDurationHours` a new identity on every render, which re-ran the effect that
   * loads the course - and that effect sets state, so it rendered again. The editor fetched
   * the same course until the rate limiter cut it off, and showed an empty course because
   * every request after the first few came back 429.
   *
   * `getValues` is stable, so this is too.
   */
  const { getValues } = state;
  const getIsDurationManual = useCallback(
    () => getValues('durationHoursManual') === true,
    [getValues],
  );

  const tree = useCourseEditorTree({
    setValue: state.setValue,
    getIsDurationManual,
    setModules: state.setModules,
    setIsCoursePublished: state.setIsCoursePublished,
  });
  const { persistStructure } = useCourseEditorStructureDnd({
    courseId: state.courseId,
    setModules: state.setModules,
    fetchCourseTree: tree.fetchCourseTree,
  });

  useCourseEditorEffects({
    pathname: router.location.pathname,
    routeCourseId: router.routeCourseId,
    state,
    tree,
  });

  const handlers = useCourseEditorHandlers({ state, tree, router });

  const {
    modules,
    courseId,
    isCoursePublished,
    setIsEditingCourse,
    handleSubmit,
    isDirty,
    errors,
    isFormDisabled,
    canCreate,
    canUpdate,
    isCreatingCourse,
    isUpdatingCourse,
    setIsUpdatingCourse,
    lastCourseCommitKind,
    setLastCourseCommitKind,
    isStructureDirty,
    setIsStructureDirty,
    createCourseError,
    setCreateCourseError,
    setCoverFile,
    setCoverPreviewUrl,
    watchedTitle,
    watchedDescription,
    watchedLevel,
    watchedLevelTo,
    watchedTrialModuleCount,
    watchedTrialLessonCount,
    watchedIsIntegration,
    watchedPrice,
    watchedOpeningPrice,
    watchedOpeningSeats,
    priceCurrencySymbol,
    setPriceCurrencySymbol,
    setValue,
    computedDurationMinutes,
    watchedDurationHours,
    watchedDurationManual,
    watchedVideoLessonsCount,
    coverFile,
    coverPreviewUrl,
    activeRightTab,
    setActiveRightTab,
    activeModuleIdForMaterial,
    setActiveModuleIdForMaterial,
    activeMaterialIdForEdit,
    setActiveMaterialIdForEdit,
    isCreateModuleOpen,
    setIsCreateModuleOpen,
    moduleModalMode,
    setModuleModalMode,
    activeModuleIdForEdit,
    setActiveModuleIdForEdit,
    moduleInitialTitle,
    setModuleInitialTitle,
    isCreatingMaterial,
    isPublishModalOpen,
    setIsPublishModalOpen,
    isPublishingCourse,
    isUnpublishModalOpen,
    setIsUnpublishModalOpen,
    isUnpublishingCourse,
    isBootstrappingCourse,
    activeModuleTitle,
    deleteTarget,
    setDeleteTarget,
    isDeletingEntity,
  } = state;

  const {
    handleFormSubmit,
    handleCreateCourseSubmit,
    handleUpdateCourseSubmit,
    submitCourseCoverOnly,
    handleRequestDeleteModule,
    handleRequestDeleteMaterial,
    handleConfirmDelete,
    deleteModalCopy,
    handleMaterialCreate,
    handleMaterialUpdate,
    handleSubmitModuleModal,
    handleConfirmPublishCourse,
    handleConfirmUnpublishCourse,
  } = handlers;

  const runCourseUpdate = useCallback(() => {
    void (async () => {
      if (coverFile !== null && !isDirty) {
        await submitCourseCoverOnly();
      } else if (isDirty) {
        await handleSubmit(handleUpdateCourseSubmit)();
      }

      if (!courseId || !isStructureDirty) return;

      setIsUpdatingCourse(true);
      try {
        await persistStructure(modules);
        setIsStructureDirty(false);
        setLastCourseCommitKind('update');
        setCreateCourseError(null);
      } catch {
        setCreateCourseError('Не вдалося зберегти порядок модулів і уроків');
        setIsStructureDirty(false);
      } finally {
        setIsUpdatingCourse(false);
      }
    })();
  }, [
    coverFile,
    courseId,
    handleSubmit,
    handleUpdateCourseSubmit,
    isDirty,
    isStructureDirty,
    modules,
    persistStructure,
    setCreateCourseError,
    setIsStructureDirty,
    setIsUpdatingCourse,
    setLastCourseCommitKind,
    submitCourseCoverOnly,
  ]);

  const showBootstrapLoading = Boolean(router.routeCourseId && isBootstrappingCourse);

  return {
    showBootstrapLoading,
    /** Re-reads the course after something outside the editor changed it. */
    refreshStructure: () => {
      if (courseId) void tree.fetchCourseTree(courseId);
    },
    asideProps: {
      modules,
      courseId,
      courseTitle: watchedTitle,
      onSelectCourse: () => {
        setIsEditingCourse(true);
        setActiveRightTab('course');
      },
      onCreateModule: () => {
        if (!courseId) return;
        setModuleModalMode('create');
        setActiveModuleIdForEdit(null);
        setModuleInitialTitle('');
        setIsCreateModuleOpen(true);
      },
      onEditModule: (moduleId: string, moduleTitle: string) => {
        if (!courseId) return;
        setModuleModalMode('edit');
        setActiveModuleIdForEdit(moduleId);
        setModuleInitialTitle(moduleTitle);
        setIsCreateModuleOpen(true);
      },
      onCreateMaterial: (moduleId: string) => {
        if (!courseId) return;
        setActiveModuleIdForMaterial(moduleId);
        setActiveMaterialIdForEdit(null);
        setActiveRightTab('material');
      },
      onSelectMaterial: (moduleId: string, materialId: string) => {
        if (!courseId) return;
        setActiveModuleIdForMaterial(moduleId);
        setActiveMaterialIdForEdit(materialId);
        setActiveRightTab('material');
      },
      onRequestDeleteCourse: courseId
        ? () =>
            setDeleteTarget({
              kind: 'course',
              moduleCount: modules.length,
            })
        : undefined,
      onRequestDeleteModule: courseId ? handleRequestDeleteModule : undefined,
      onRequestDeleteMaterial: courseId ? handleRequestDeleteMaterial : undefined,
      showPublishCourseButton: Boolean(courseId) && !isCoursePublished,
      onRequestPublishCourse: () => setIsPublishModalOpen(true),
      showUnpublishCourseButton: Boolean(courseId) && isCoursePublished,
      onRequestUnpublishCourse: () => setIsUnpublishModalOpen(true),
      onDraftStructureChange: courseId
        ? (next) => {
            state.setModules(next);
            setIsStructureDirty(true);
          }
        : undefined,
      hasUnsavedStructure: isStructureDirty,
    },
    headerProps: {
      watchedTitle,
      watchedDescription,
      activeRightTab,
      activeModuleTitle,
    },
    courseFormProps: {
      mode: courseId ? ('edit' as const) : ('create' as const),
      handleSubmit,
      handleFormSubmit,
      handleCreateCourseSubmit,
      runCourseUpdate,
      errors,
      isFormDisabled,
      canCreate,
      canUpdate,
      isCreatingCourse,
      isUpdatingCourse,
      lastCourseCommitKind,
      createCourseError,
      coverPreviewUrl,
      setCoverFile,
      setCoverPreviewUrl,
      watchedTitle,
      watchedDescription,
      watchedLevel,
      watchedLevelTo,
      watchedPrice,
      watchedOpeningPrice,
      watchedOpeningSeats,
      priceCurrencySymbol,
      setPriceCurrencySymbol,
      setValue,
      computedDurationMinutes,
      watchedDurationHours,
      watchedDurationManual,
      watchedVideoLessonsCount,
      watchedTrialModuleCount,
      watchedTrialLessonCount,
      watchedIsIntegration,
      moduleCount: modules.length,
      coverFile,
    },
    materialPanelProps: {
      courseId,
      modules,
      activeModuleIdForMaterial,
      activeMaterialIdForEdit,
      isCreatingMaterial,
      onRequestDeleteMaterial:
        courseId && activeModuleIdForMaterial && activeMaterialIdForEdit
          ? () =>
              handleRequestDeleteMaterial(
                activeModuleIdForMaterial,
                activeMaterialIdForEdit,
              )
          : undefined,
      onCreate: handleMaterialCreate,
      onUpdate: handleMaterialUpdate,
    },
    activeRightTab,
    createModuleModalProps: {
      isOpen: isCreateModuleOpen,
      mode: moduleModalMode,
      initialTitle: moduleInitialTitle,
      handleOpenChange: (open: boolean) => {
        if (!open) setIsCreateModuleOpen(false);
        else setIsCreateModuleOpen(open);
      },
      onSubmitModule: handleSubmitModuleModal,
    },
    deleteModalProps: {
      isOpen: deleteTarget !== null,
      handleOpenChange: (open: boolean) => {
        if (!open && !isDeletingEntity) setDeleteTarget(null);
      },
      title: deleteModalCopy.title,
      description: deleteModalCopy.description,
      isSubmitting: isDeletingEntity,
      onConfirm: handleConfirmDelete,
    },
    publishModalProps: {
      isOpen: isPublishModalOpen,
      handleOpenChange: (open: boolean) => {
        if (!open && !isPublishingCourse) setIsPublishModalOpen(false);
      },
      isSubmitting: isPublishingCourse,
      onConfirm: handleConfirmPublishCourse,
    },
    unpublishModalProps: {
      isOpen: isUnpublishModalOpen,
      handleOpenChange: (open: boolean) => {
        if (!open && !isUnpublishingCourse) setIsUnpublishModalOpen(false);
      },
      isSubmitting: isUnpublishingCourse,
      onConfirm: handleConfirmUnpublishCourse,
    },
    createModuleModalKey: `${moduleModalMode}:${activeModuleIdForEdit ?? 'new'}`,
  };
};
