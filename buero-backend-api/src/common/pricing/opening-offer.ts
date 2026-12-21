/**
 * The opening offer: a real price for a real, countable number of seats.
 *
 * One place computes it, and both the card and the till read it from here. That is the
 * whole point of the file: a shop may strike a price through only when the struck price is
 * one somebody actually pays, and the moment the page and the checkout each work it out on
 * their own, the day comes when they disagree and a student is charged more than they were
 * shown.
 *
 * A seat is taken by a payment. Access opened by the teacher by hand leaves `accessType`
 * at `purchase` too, but no money changed hands, so it must not eat a seat the counter has
 * promised to a buyer.
 */

/** What the course carries. Narrow on purpose: this file never touches the rest of it. */
export type CoursePricing = {
  price: unknown;
  openingPrice?: unknown;
  openingSeats?: number | null;
};

export type OpeningOffer = {
  /** What a buyer pays right now. */
  price: number;
  /** The usual price, which is what gets struck through. */
  fullPrice: number;
  /** Seats in the offer, in total. */
  seats: number;
  /** Seats still to be had. Always at least 1 while the offer stands. */
  seatsLeft: number;
};

/** Prisma gives Decimal, JSON gives a number, an empty field gives null. */
const toNumber = (value: unknown): number | null => {
  if (value == null) return null;
  const parsed =
    typeof value === "number"
      ? value
      : Number((value as { toString: () => string }).toString());
  return Number.isFinite(parsed) ? parsed : null;
};

/**
 * The offer, or null when there is none.
 *
 * Null covers every way the offer can fail to be real, and they are all treated the same
 * because the honest answer to each is the same: show the plain price. An opening price
 * that is not below the full one is not an offer; neither is one with no seats left, nor
 * one on a course that has no price to be measured against.
 */
export const openingOffer = (
  course: CoursePricing,
  seatsTaken: number,
): OpeningOffer | null => {
  const fullPrice = toNumber(course.price);
  const price = toNumber(course.openingPrice);
  const seats = course.openingSeats ?? 0;

  if (fullPrice == null || fullPrice <= 0) return null;
  if (price == null || price <= 0 || price >= fullPrice) return null;
  if (seats <= 0) return null;

  const seatsLeft = seats - Math.max(0, seatsTaken);
  if (seatsLeft <= 0) return null;

  return { price, fullPrice, seats, seatsLeft };
};

/**
 * What to charge for this course right now.
 *
 * Null means the course cannot be sold at all, which is what the checkout already answers
 * for a course with no price.
 */
export const priceToCharge = (
  course: CoursePricing,
  seatsTaken: number,
): number | null => openingOffer(course, seatsTaken)?.price ?? toNumber(course.price);

/**
 * Які рядки доступу рахуються за зайняте місце.
 *
 * Місце займає платіж, і доказ платежу - це `paymentId`. Спершу тут стояло
 * `grantedByTeacherAt: null`, тобто «не видано руками», і воно рахувало зайвих:
 * стовпець `granted_by_teacher_at` з'явився 05.12.2026, і в кожного доступу,
 * відкритого руками до того дня, він порожній. На курсі, якого ще ніхто не купив,
 * лічильник показував одинадцять проданих місць.
 *
 * Питання «чи за це заплатили» має одну правильну відповідь: чи є платіж.
 */
export const PAID_SEAT = {
  accessType: "purchase",
  paymentId: { not: null },
} as const;

/**
 * Те саме, але лише за поточну партію місць.
 *
 * `PAID_SEAT` відповідає на питання «чи за це заплатили», а цього мало: пропозиція
 * відкриття - партія, яку автор відкриває руками, і покупка, зроблена до того, як він її
 * відкрив, місця в ній не займає. Без дати курс зі ста давніми покупцями показував би нову
 * знижку на п'ять місць розкупленою ще до того, як її побачила перша людина.
 *
 * Null означає «рахувати все», як було до появи стовпця. Через API так не стається, але
 * тихо обнулити лічильник на курсі, якому дату не проставили, було б гірше.
 *
 * Живе тут, а не в сервісі курсів, бо місця рахують три різні місця - картка, сторінка
 * курсу й каса, - і розбіжність між ними означала б перекреслену ціну, якої каса не візьме.
 */
export const paidSeatSince = (openingStartedAt: Date | null | undefined) =>
  openingStartedAt
    ? { ...PAID_SEAT, createdAt: { gte: openingStartedAt } }
    : { ...PAID_SEAT };
