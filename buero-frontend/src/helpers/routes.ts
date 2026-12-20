export const ROUTES = Object.freeze({
  HOME: '/',
  PURCHES_SUCCESS: '/purchase/success',
  PURCHES_CANCEL: '/purchase/cancel',
  COURSE_MANAGEMENT: '/course-management',
  TEACHER_STUDENTS: '/teacher/students',
  TEACHER_COURSES_CREATE: '/teacher/courses/create',
  TEACHER_COURSES_EDIT: '/teacher/courses/:courseId/edit',
  TEACHER_COURSE: '/teacher/courses/',
  COURSES: '/courses',
  MY_LEARNING: '/my-learning',
  COURSE: '/courses/:courseId',
  VOCABULARY: '/courses/:courseId/vocabulary',
  PRIVACY: '/privacy',
  TERMS: '/terms',
  COOKIES: '/cookies',
  PAYMENT: '/payment',
  OFFER: '/offer',
  CLUB: '/club',
  CLUB_WELCOME: '/club/welcome',
  CLUB_APP: '/club/app',
  NOT_FOUND: '/404',
} as const);

export type RoutePath = (typeof ROUTES)[keyof typeof ROUTES];

const HEADER_LIGHT_PATHS: readonly string[] = [ROUTES.HOME, ROUTES.COURSES, ROUTES.CLUB];

export const isHeaderLightByPath = (pathname: string): boolean =>
  HEADER_LIGHT_PATHS.some((p) => p === pathname || (p !== '/' && pathname.startsWith(p)));

export const getCoursePath = (courseId: string): string => `/courses/${courseId}`;
export const getTeacherCourseEditPath = (courseId: string): string =>
  `/teacher/courses/${courseId}/edit`;
