import { describe, expect, it } from 'vitest';

import { courseCreatePayload } from '@/features/course-managment/domain/courseCreatePayload';
import { courseUpdatePayload } from '@/features/course-managment/domain/courseUpdatePayload';
import { createCourseSchema } from '@/features/course-managment/validation/createCourseSchema';

describe('courseCreatePayload / courseUpdatePayload', () => {
  const parsed = createCourseSchema.parse({
    title: '  Trim me  ',
    description: '  Desc  ',
    language: 'en',
    category: 'sociocultural',
    price: '10',
    durationHours: '2',
    durationHoursManual: true,
    level: 'B1',
    levelTo: '' as const,
    trialModuleCount: '2',
    trialLessonCount: '0',
    isIntegration: true,
  });

  it('create payload trims title/description and sets is_published false', () => {
    expect(courseCreatePayload(parsed)).toEqual({
      title: 'Trim me',
      description: 'Desc',
      language: 'en',
      price: 10,
      level: 'B1',
      /** Нуль у обох - знижки немає; поля шлються завжди, щоб її можна було прибрати. */
      opening_price: 0,
      opening_seats: 0,
      duration_hours: 2,
      duration_hours_manual: true,
      trial_module_count: 2,
      trial_lesson_count: 0,
      /**
       * Which half of the catalogue the course is in, sent on create and on update alike.
       * It used to ride on an `Integration` tag, which the editor offered no way to apply
       * and which the server compared case-sensitively while the page did not.
       */
      is_integration: true,
      is_published: false,
    });
  });

  it('update payload omits is_published', () => {
    expect(courseUpdatePayload(parsed)).toEqual({
      title: 'Trim me',
      description: 'Desc',
      language: 'en',
      price: 10,
      level: 'B1',
      /** Нуль у обох - знижки немає; поля шлються завжди, щоб її можна було прибрати. */
      opening_price: 0,
      opening_seats: 0,
      duration_hours: 2,
      duration_hours_manual: true,
      trial_module_count: 2,
      trial_lesson_count: 0,
      is_integration: true,
    });
  });

  /**
   * Sent even when it is zero, unlike the duration. Leaving it out would let the server keep
   * the number it had, and "this course has no free preview" is exactly the change that must
   * not be quietly dropped.
   */
  it('sends no free modules as a zero rather than omitting it', () => {
    const noPreview = createCourseSchema.parse({
      ...parsed,
      trialModuleCount: '0',
    });
    expect(courseCreatePayload(noPreview)).toMatchObject({ trial_module_count: 0 });
  });

  it('omits duration_hours when empty', () => {
    const minimal = createCourseSchema.parse({
      ...parsed,
      durationHours: '',
      durationHoursManual: false,
    });
    expect(courseCreatePayload(minimal)).not.toHaveProperty('duration_hours');
  });

  /**
   * The server validates the top of the range as a level, so an empty string would be
   * refused rather than read as "this course sits at one level". The ordinary course has no
   * range, so leaving the field out is the common path, not the exception.
   */
  it('leaves the level range out when the course sits at one level', () => {
    const payload = courseCreatePayload({ ...parsed, levelTo: '' as const });
    expect(payload).not.toHaveProperty('level_to');
  });

  it('sends the level range for a course that spans one', () => {
    const payload = courseCreatePayload({
      ...parsed,
      level: 'A2' as const,
      levelTo: 'B1' as const,
    });
    expect(payload).toMatchObject({ level: 'A2', level_to: 'B1' });
  });
});
