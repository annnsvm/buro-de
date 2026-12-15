import { apiInstance } from '@/api/apiInstance';
import { API_ENDPOINTS } from '@/api/apiEndpoints';

/**
 * How a student came by a course.
 *
 * `granted` and `purchase` both open the whole course - the difference is whether anyone
 * paid. Keeping them apart is the point of this screen: a course handed out counted as a
 * sale would overstate the takings on the one page the figures are read from.
 */
export type StudentAccessKind = 'trial' | 'purchase' | 'granted' | 'subscription';

export type StudentCourse = {
  course_id: string;
  course_title: string;
  access: StudentAccessKind;
  opened_at: string;
  completed_materials: number;
  total_materials: number;
  completion_percent: number;
};

export type Student = {
  id: string;
  email: string;
  name: string | null;
  registered_at: string;
  courses: StudentCourse[];
};

export const fetchStudents = async (): Promise<Student[]> => {
  const { data } = await apiInstance.get<Student[]>(API_ENDPOINTS.students.list);
  return Array.isArray(data) ? data : [];
};

export const grantCourseAccess = async (
  email: string,
  courseId: string,
): Promise<{ promoted_from_trial: boolean }> => {
  const { data } = await apiInstance.post<{ promoted_from_trial: boolean }>(
    API_ENDPOINTS.students.grantAccess,
    { email, course_id: courseId },
  );
  return data;
};

export const revokeCourseAccess = async (
  userId: string,
  courseId: string,
): Promise<void> => {
  await apiInstance.delete(API_ENDPOINTS.students.revokeAccess(userId, courseId));
};

/**
 * Видаляє акаунт студента.
 *
 * Повертає пошту, яка звільнилася: сторінці це потрібно, щоб сказати вчительці
 * не "готово", а яку саме адресу тепер знову можна використати - бо заради
 * цього кнопку зазвичай і натискають.
 */
export const deleteStudentAccount = async (
  userId: string,
): Promise<{ freed_email: string }> => {
  const { data } = await apiInstance.delete<{ freed_email: string }>(
    API_ENDPOINTS.students.deleteAccount(userId),
  );
  return data;
};
