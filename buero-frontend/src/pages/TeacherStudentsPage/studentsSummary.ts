import type { Student, StudentAccessKind } from '@/api/studentsAdmin';

export type StudentsSummary = {
  registered: number;
  withAnyCourse: number;
  /** Paid for at least one course. Courses handed out are deliberately not counted. */
  buyers: number;
  /** Holds something, but has never paid for anything. */
  onlyFree: number;
};

const PAID: ReadonlySet<StudentAccessKind> = new Set(['purchase', 'subscription']);

/**
 * The four numbers above the table.
 *
 * `granted` counts as free, not as a sale. A course the teacher opened by hand is revenue
 * that did not happen, and rolling it in with the purchases would make this screen - the
 * one place the figures get read - flatter the business quietly and in its own favour.
 */
export const summarise = (students: readonly Student[]): StudentsSummary => {
  let withAnyCourse = 0;
  let buyers = 0;

  for (const student of students) {
    if (student.courses.length > 0) withAnyCourse += 1;
    if (student.courses.some((course) => PAID.has(course.access))) buyers += 1;
  }

  return {
    registered: students.length,
    withAnyCourse,
    buyers,
    onlyFree: withAnyCourse - buyers,
  };
};

/** Searching by address, name, or the title of a course they hold. */
export const matchesSearch = (student: Student, rawQuery: string): boolean => {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return true;
  if (student.email.toLowerCase().includes(query)) return true;
  if ((student.name ?? '').toLowerCase().includes(query)) return true;
  return student.courses.some((course) =>
    course.course_title.toLowerCase().includes(query),
  );
};
