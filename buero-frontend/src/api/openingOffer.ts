import type { OpeningOffer } from '@/types/features/courses-catalog/CourseCard.types';

/**
 * Пропозиція відкриття, прочитана з відповіді сервера, і більше нізвідки.
 *
 * Один парсер на весь фронтенд навмисно: перекреслена ціна - це обіцянка, за яку
 * відповідає магазин, і щойно картка в каталозі й сторінка курсу почнуть кожна
 * по-своєму вирішувати, чи є знижка, настане день, коли вони скажуть різне, а каса
 * візьме третє. Сервер рахує ціну тим самим кодом, що й при створенні оплати.
 *
 * Кожне поле має бути справжнім числом і місця мають лишатися: напівзібраний об'єкт
 * від старішого сервера має читатися як «пропозиції немає», ніколи як знижка в нуль.
 */
export const readOpeningOffer = (
  course: { opening_offer?: unknown } | null | undefined,
): OpeningOffer | null => {
  const raw = course?.opening_offer;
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
