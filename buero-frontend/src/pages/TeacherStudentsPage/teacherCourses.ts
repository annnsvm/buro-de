import { apiInstance } from '@/api/apiInstance';
import { API_ENDPOINTS } from '@/api/apiEndpoints';

export type TeacherCourseOption = { id: string; title: string };

/**
 * The courses the grant form can choose from - every course, published or not, because a
 * course can be opened for a tester before it goes on sale. `/courses/manage` is the
 * teacher-only list that already answers that; the public catalogue would hide drafts.
 */
export const fetchCoursesCatalogForTeacher = async (): Promise<TeacherCourseOption[]> => {
  const { data } = await apiInstance.get<Array<Record<string, unknown>>>(
    API_ENDPOINTS.courses.manage,
  );
  if (!Array.isArray(data)) return [];
  return data
    .map((row) => ({
      id: String(row.id ?? ''),
      title: String(row.title ?? 'Без назви'),
    }))
    .filter((row) => row.id !== '');
};
