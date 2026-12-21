/**
 * Ціни Büro.de Klub. Затверджено 17.12.2026.
 *
 * Одне місце, з якого беруть і сторінка, і каса: інакше одного дня сайт покаже одне
 * число, а WayForPay візьме інше. Фронтенд тримає ті самі числа в helpers/clubLinks.ts
 * лише для показу; що списати, вирішує тільки цей файл.
 */

export const CLUB_PLANS = ["month", "quarter", "half"] as const;
export type ClubPlan = (typeof CLUB_PLANS)[number];

export const CLUB_PRICES_EUR: Record<"founder" | "regular", Record<ClubPlan, number>> = {
  founder: { month: 12, quarter: 29, half: 54 },
  regular: { month: 19, quarter: 45, half: 79 },
};

/** Пів року (half) додано 19.12.2026: хто оплатив 6 місяців, той майже не йде. */
export const PLAN_MONTHS: Record<ClubPlan, number> = { month: 1, quarter: 3, half: 6 };

/** Скільки перших засновників отримують 15 хв у Zoom з Анною або Мішею. */
export const FOUNDER_GIFT_SEATS = 30;

/** 31.01.2027, 23:59:59 за Берліном (CET, UTC+1). */
export const FOUNDER_DEADLINE = new Date("2027-01-31T22:59:59Z");

/** Скільки людей можуть зайти за ціною засновника. */
export const FOUNDER_SEATS = 100;

/**
 * Скільки днів після кінця оплаченого періоду засновник ще може продовжити за своєю ціною.
 * Правило Ані (21.12): ціна засновника тримається, лише поки продовжуєш вчасно. Не продовжив
 * до кінця доступу - повертаєшся вже за звичайною ціною.
 */
export const FOUNDER_GRACE_DAYS = 0;

const DAY_MS = 24 * 60 * 60 * 1000;

export type FounderContext = {
  now: Date;
  /** Скільки людей уже заплатили за ціною засновника. */
  foundersSoFar: number;
  /** Учасник, якщо він уже є. */
  member?: { founder: boolean; paidUntil: Date | null } | null;
};

/**
 * Чи платить ця людина зараз ціною засновника.
 *
 * Новий учасник - поки не минув дедлайн і не скінчилися місця. Той, хто вже засновник, -
 * поки продовжує вчасно, до кінця оплаченого доступу.
 */
export function paysFounderPrice(ctx: FounderContext): boolean {
  const { now, member } = ctx;
  if (member?.founder) {
    if (!member.paidUntil) return true;
    return now.getTime() <= member.paidUntil.getTime() + FOUNDER_GRACE_DAYS * DAY_MS;
  }
  return now.getTime() <= FOUNDER_DEADLINE.getTime() && ctx.foundersSoFar < FOUNDER_SEATS;
}

export function clubPrice(plan: ClubPlan, founder: boolean): number {
  return CLUB_PRICES_EUR[founder ? "founder" : "regular"][plan];
}

/** Додати календарні місяці. 31 січня + 1 місяць = 28/29 лютого, а не 3 березня. */
export function addMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
  ).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

/**
 * Який період відкриває оплата.
 *
 * Продовження до кінця поточного періоду додається в хвіст, а не з сьогодні: людина, яка
 * заплатила наперед, не втрачає жодного дня.
 */
export function nextPeriod(
  now: Date,
  paidUntil: Date | null,
  plan: ClubPlan,
): { start: Date; end: Date } {
  const start =
    paidUntil && paidUntil.getTime() > now.getTime() ? paidUntil : now;
  return { start, end: addMonths(start, PLAN_MONTHS[plan]) };
}
