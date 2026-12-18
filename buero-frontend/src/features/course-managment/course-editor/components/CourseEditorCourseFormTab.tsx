import React from 'react';
import { Container, Section } from '@/components/layout';
import CourseCoverSection from '@/features/course-managment/components/CourseManagementWorkspace/parts/CourseCoverSection';
import CourseDetailsSection from '@/features/course-managment/components/CourseManagementWorkspace/parts/CourseDetailsSection';
import CoursePriceSection from '@/features/course-managment/components/CourseManagementWorkspace/parts/CoursePriceSection';
import CourseOpeningOfferSection from '@/features/course-managment/components/CourseManagementWorkspace/parts/CourseOpeningOfferSection';
import CourseTrialSection from '@/features/course-managment/components/CourseManagementWorkspace/parts/CourseTrialSection';
import CourseTrackSection from '@/features/course-managment/components/CourseManagementWorkspace/parts/CourseTrackSection';
import CourseDurationSection from '@/features/course-managment/components/CourseManagementWorkspace/parts/CourseDurationSection';
import CourseCreateActions from '@/features/course-managment/components/CourseManagementWorkspace/parts/CourseCreateActions';
import type { CourseLevel } from '@/types/features/courseManagment/CourseLevel.types';
import type { CourseEditorCourseFormTabProps } from '@/types/features/courseManagment/CourseEditorComponents.types';

const CourseEditorCourseFormTab: React.FC<CourseEditorCourseFormTabProps> = ({
  mode,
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
  moduleCount,
  coverFile,
}) => {
  const fieldsLocked = isFormDisabled || isUpdatingCourse;

  return (
  <Section className="py-8">
    <Container className="max-w-[1100px] px-4 sm:px-6">
      <form className="space-y-6" onSubmit={handleSubmit(handleFormSubmit)}>
        <CourseCoverSection
          coverPreviewUrl={coverPreviewUrl}
          disabled={fieldsLocked}
          onPick={(file, previewUrl) => {
            setCoverFile(file);
            setCoverPreviewUrl(previewUrl);
          }}
          onClear={() => {
            setCoverFile(null);
            setCoverPreviewUrl(null);
          }}
        />

        <CourseDetailsSection
          courseName={watchedTitle}
          courseDescription={watchedDescription}
          level={watchedLevel as CourseLevel}
          levelTo={watchedLevelTo as CourseLevel}
          nameError={errors.title?.message}
          descriptionError={errors.description?.message}
          levelError={errors.level?.message}
          disabled={fieldsLocked}
          onChangeName={(value) =>
            setValue('title', value, { shouldDirty: true, shouldValidate: true })
          }
          onChangeDescription={(value) =>
            setValue('description', value, { shouldDirty: true, shouldValidate: true })
          }
          onChangeLevel={(value: CourseLevel) =>
            setValue('level', value, { shouldDirty: true, shouldValidate: true })
          }
          onChangeLevelTo={(value: CourseLevel) =>
            setValue('levelTo', value, { shouldDirty: true, shouldValidate: true })
          }
        />

        <CourseTrackSection
          isIntegration={watchedIsIntegration}
          disabled={fieldsLocked}
          onChangeIsIntegration={(next) =>
            setValue('isIntegration', next, {
              shouldDirty: true,
              shouldValidate: true,
            })
          }
        />

        <CoursePriceSection
          amount={watchedPrice}
          currencySymbol={priceCurrencySymbol}
          error={errors.price?.message}
          disabled={fieldsLocked}
          onChangeAmount={(value) =>
            setValue('price', value, { shouldDirty: true, shouldValidate: true })
          }
          onChangeCurrencySymbol={setPriceCurrencySymbol}
        />

        <CourseOpeningOfferSection
          openingPrice={watchedOpeningPrice}
          openingSeats={watchedOpeningSeats}
          currencySymbol={priceCurrencySymbol}
          priceError={errors.openingPrice?.message}
          seatsError={errors.openingSeats?.message}
          disabled={fieldsLocked}
          onChangeOpeningPrice={(value) =>
            setValue('openingPrice', value, { shouldDirty: true, shouldValidate: true })
          }
          onChangeOpeningSeats={(value) =>
            setValue('openingSeats', value, { shouldDirty: true, shouldValidate: true })
          }
        />

        <CourseTrialSection
          trialModuleCount={watchedTrialModuleCount}
          trialLessonCount={watchedTrialLessonCount}
          moduleCount={moduleCount}
          error={errors.trialModuleCount?.message ?? errors.trialLessonCount?.message}
          disabled={fieldsLocked}
          onChangeTrialModuleCount={(value) =>
            setValue('trialModuleCount', value, {
              shouldDirty: true,
              shouldValidate: true,
            })
          }
          onChangeTrialLessonCount={(value) =>
            setValue('trialLessonCount', value, {
              shouldDirty: true,
              shouldValidate: true,
            })
          }
        />

        <CourseDurationSection
          durationMinutes={computedDurationMinutes}
          videoLessonsCount={watchedVideoLessonsCount}
          manual={watchedDurationManual}
          hours={watchedDurationHours}
          onHoursChange={(value) =>
            setValue('durationHours', value, { shouldDirty: true, shouldValidate: true })
          }
          onManualChange={(manual) =>
            setValue('durationHoursManual', manual, { shouldDirty: true })
          }
          disabled={fieldsLocked}
          error={errors.durationHours?.message}
        />

        <CourseCreateActions
          isCreating={isCreatingCourse}
          error={createCourseError}
          mode={mode}
          canCreate={canCreate}
          canUpdate={canUpdate}
          isUpdating={isUpdatingCourse}
          lastCommitKind={lastCourseCommitKind}
          onCreateCourse={handleSubmit(handleCreateCourseSubmit)}
          onUpdateCourse={runCourseUpdate}
        />

        <input type="hidden" value={coverFile ? coverFile.name : ''} readOnly />
      </form>
    </Container>
  </Section>
  );
};

export default CourseEditorCourseFormTab;
