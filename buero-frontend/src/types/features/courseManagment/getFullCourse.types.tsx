import type { OpeningOffer } from '@/types/features/courses-catalog/CourseCard.types';

export type TrialSidebarBlurTailProps = {
  courseId: string;
  previewModule?: { number: number; title: string; materialCount: number } | null;
  /** Zero-based number of the first locked module, shown in the teaser header. */
  moduleNumber?: number;
  /** Full course price, so a trial student can always see what unlocking costs. */
  price?: number | null;
  /**
   * Пропозиція відкриття, коли сервер її підтвердив. Без неї блок показував би
   * повну ціну там, де каса бере ціну відкриття - тобто більше, ніж з людини
   * справді візьмуть.
   */
  openingOffer?: OpeningOffer | null;
};
