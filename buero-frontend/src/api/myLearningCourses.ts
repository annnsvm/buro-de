import { apiInstance } from '@/api/apiInstance';
import { API_ENDPOINTS } from '@/api/apiEndpoints';
import type { CoursesCatalogFilters } from '@/redux/slices/coursesCatalog/coursesCatalogSlice';
import type { CourseInfoData } from '@/types/components/modal/UIModalType.types';
import type {
  CourseCardProps,
  OpeningOffer,
} from '@/types/features/courses-catalog/CourseCard.types';
import type {
  CatalogCourse,
} from '@/types/api/myLearningCourses.types';

export type { CatalogCourse } from '@/types/api/myLearningCourses.types';

const readAvgVideoLessonMinutes = (course: CatalogCourse): number | null => {
  const raw = course.avgVideoLessonMinutes ?? course.avg_video_lesson_minutes;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw);
  }
  const durationRaw = course.durationHours ?? course.duration_hours;
  const durationHours = typeof durationRaw === 'number' ? durationRaw : Number(durationRaw ?? 0);
  const videoCount =
    typeof course.videoLessonCount === 'number'
      ? course.videoLessonCount
      : typeof course.video_lesson_count === 'number'
        ? course.video_lesson_count
        : 0;
  if (Number.isFinite(durationHours) && durationHours > 0 && videoCount > 0) {
    return Math.max(1, Math.round((durationHours * 60) / videoCount));
  }
  return null;
};

/**
 * Whether this student's access to the course is a trial rather than the whole thing.
 *
 * Read off `my_access`, which only the endpoints that know who is asking return - the
 * student's own list and a single course. The public catalogue is the same cached response
 * for everybody and carries no such field, so the catalogue list fills this in from the
 * access list it fetches alongside.
 */
const readAccessIsTrial = (course: CatalogCourse): boolean => {
  const access = course.my_access;
  if (!access || typeof access !== 'object') return false;
  return (access as { access_type?: string }).access_type === 'trial';
};

const readIsPublished = (course: CatalogCourse): boolean | undefined => {
  const raw = course as Record<string, unknown>;
  if (typeof raw.isPublished === 'boolean') return raw.isPublished;
  if (typeof raw.is_published === 'boolean') return raw.is_published;
  return undefined;
};

/**
 * The opening offer, taken from the server or not at all.
 *
 * Every field has to be a real number and the seats have to be left, because this is what
 * decides whether a price gets struck through on the page. A half-built object from an
 * older server must read as "no offer", never as a discount of zero.
 */
const readOpeningOffer = (course: CatalogCourse): OpeningOffer | null => {
  const raw = course.opening_offer;
  if (raw == null || typeof raw !== 'object') return null;
  const offer = raw as Record<string, unknown>;
  const price = Number(offer.price);
  const fullPrice = Number(offer.full_price);
  const seats = Number(offer.seats);
  const seatsLeft = Number(offer.seats_left);
  const sound =
    [price, fullPrice, seats, seatsLeft].every(Number.isFinite) &&
    price > 0 &&
    price < fullPrice &&
    seatsLeft > 0 &&
    seatsLeft <= seats;
  return sound ? { price, fullPrice, seats, seatsLeft } : null;
};

export const mapApiCourseToCourseInfo = (course: CatalogCourse): CourseInfoData => {
  const categoryRaw = String(course.category ?? 'language');
  const level = course.level != null ? String(course.level) : 'A1';
  const priceRaw = course.price;
  const priceNum =
    typeof priceRaw === 'number'
      ? priceRaw
      : priceRaw != null && typeof priceRaw === 'object' && 'toString' in priceRaw
        ? Number(String((priceRaw as { toString: () => string }).toString()))
        : Number(priceRaw ?? 0);

  const durationRaw = course.durationHours ?? course.duration_hours;
  const durationHours =
    typeof durationRaw === 'number' ? durationRaw : Number(durationRaw ?? 0);

  return {
    id: String(course.id),
    title: String(course.title ?? ''),
    description: String(course.description ?? ''),
    category: categoryRaw.charAt(0).toUpperCase() + categoryRaw.slice(1),
    levelLabel: level,
    /**
     * The raw level range and catalogue position, for grouping and ordering the list.
     * `levelLabel` is for display; these are for deciding what goes where.
     */
    level,
    levelTo: course.levelTo != null ? String(course.levelTo) : null,
    orderIndex: typeof course.orderIndex === 'number' ? course.orderIndex : 0,
    imageUrl:
      typeof course.imageUrl === 'string'
        ? course.imageUrl
        : typeof course.image_url === 'string'
          ? course.image_url
          : '/images/courses/course-1.webp',
    price: `€${Number.isFinite(priceNum) ? priceNum.toFixed(2) : '0.00'}`,
    openingOffer: readOpeningOffer(course),
    lessonsCount:
      typeof course.lessonsCount === 'number'
        ? course.lessonsCount
        : typeof course.videoLessonCount === 'number'
          ? course.videoLessonCount
          : 0,
    durationHours: Number.isFinite(durationHours) && durationHours > 0 ? durationHours : 1,
    avgVideoLessonMinutes: readAvgVideoLessonMinutes(course),
    isIntegration: course.isIntegration === true,
    /**
     * `hasTrial` used to be set here, to this same expression - the student's access being
     * a trial. That is not what the name meant to the card, which read it as "a trial is
     * on offer", so the value is now under the name that asks the question it answers.
     */
    accessIsTrial: readAccessIsTrial(course),
    variant: 'my-learning',
  };
};

export const mapApiCourseToCourseCard = (course: CatalogCourse): CourseCardProps => {
  const categoryRaw = String(course.category ?? course.language ?? 'language');
  const level = course.level != null ? String(course.level) : 'A1';
  const priceRaw = course.price;
  const priceNum =
    typeof priceRaw === 'number'
      ? priceRaw
      : priceRaw != null && typeof priceRaw === 'object' && 'toString' in priceRaw
        ? Number(String((priceRaw as { toString: () => string }).toString()))
        : Number(priceRaw ?? 0);

  const durationRaw = course.durationHours ?? course.duration_hours;
  const durationHours =
    typeof durationRaw === 'number' ? durationRaw : Number(durationRaw ?? 0);

  const myAccess = course.my_access;
  const isAdded =
    myAccess != null &&
    typeof myAccess === 'object' &&
    'access_type' in (myAccess as object);

  return {
    id: String(course.id),
    title: String(course.title ?? ''),
    description: String(course.description ?? ''),
    category: categoryRaw.charAt(0).toUpperCase() + categoryRaw.slice(1),
    levelLabel: level,
    /**
     * The raw level range and catalogue position, for grouping and ordering the list.
     * `levelLabel` is for display; these are for deciding what goes where.
     */
    level,
    levelTo: course.levelTo != null ? String(course.levelTo) : null,
    orderIndex: typeof course.orderIndex === 'number' ? course.orderIndex : 0,
    imageUrl:
      typeof course.imageUrl === 'string'
        ? course.imageUrl
        : typeof course.image_url === 'string'
          ? course.image_url
          : '/images/courses/course-1.webp',
    price: `€${Number.isFinite(priceNum) ? priceNum.toFixed(2) : '0.00'}`,
    openingOffer: readOpeningOffer(course),
    lessonsCount:
      typeof course.lessonsCount === 'number'
        ? course.lessonsCount
        : typeof course.videoLessonCount === 'number'
          ? course.videoLessonCount
          : 0,
    durationHours: Number.isFinite(durationHours) && durationHours > 0 ? durationHours : 1,
    avgVideoLessonMinutes: readAvgVideoLessonMinutes(course),
    isIntegration: course.isIntegration === true,
    isPublished: readIsPublished(course),
    isAdded,
    accessIsTrial: readAccessIsTrial(course),
  };
};

const MY_LEARNING_TTL_MS = 20_000;
let myLearningCache: { at: number; data: CourseInfoData[] } | null = null;

export const fetchMyLearningCoursesFromCatalog = async (
  force = false,
): Promise<CourseInfoData[]> => {
  if (
    !force &&
    myLearningCache &&
    Date.now() - myLearningCache.at < MY_LEARNING_TTL_MS
  ) {
    return myLearningCache.data;
  }
  const { data } = await apiInstance.get<CatalogCourse[]>(API_ENDPOINTS.courses.my);
  const accessible = Array.isArray(data) ? data : [];
  const mapped = accessible.map((course) => mapApiCourseToCourseInfo(course));
  myLearningCache = { at: Date.now(), data: mapped };
  return mapped;
};

export const peekMyLearningCourses = (): CourseInfoData[] | null =>
  myLearningCache?.data ?? null;

export const invalidateMyLearningCourses = (): void => {
  myLearningCache = null;
};

export const prefetchMyLearningCourses = (): void => {
  void fetchMyLearningCoursesFromCatalog();
};

export const filterMyLearningCourses = (
  courses: CourseInfoData[],
  filters: CoursesCatalogFilters,
): CourseInfoData[] => {
  let out = courses;
  const { category, search } = filters;

  /**
   * The same two categories the catalogue offers, decided the same way - by the course's own
   * `isIntegration`, which the editor sets with a switch.
   *
   * These used to be read off `c.category`, which does not exist on a course: the mapper
   * fills it in as "language" for every one of them, so the language filter matched
   * everything and a "culture & life" filter matched nothing. Then it read an `Integration`
   * tag, which the editor offered no way to apply. Tags are gone; the flag is the answer.
   */
  const isIntegration = (course: CourseInfoData) => course.isIntegration === true;

  if (category === 'language') {
    out = out.filter((course) => !isIntegration(course));
  } else if (category === 'integration') {
    out = out.filter(isIntegration);
  }

  const q = search?.trim().toLowerCase();
  if (q) {
    /**
     * Title and description. It used to match tags as well, which is the one thing tags
     * really did - and it did more harm than good: every course carried `Beginner`, so
     * searching for it returned the whole shelf, including a B1 course.
     */
    out = out.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q),
    );
  }

  return out;
};
