/**
 * Посилання на Telegram-канал «Büro.de Klub | лист очікування».
 *
 * Порожній рядок означає, що каналу ще немає: тоді кнопка Telegram просто не
 * малюється, а лист очікування на сайті збирає пошту. Щойно канал з'явиться,
 * достатньо вписати сюди його адресу - більше нічого міняти не треба.
 */
export const CLUB_TELEGRAM_URL = 'https://t.me/burode_klub';

/**
 * Ціни клубу в євро. Затверджено 17.12.2026.
 *
 * Перші учасники платять менше, і ця ціна залишається за ними, поки вони продовжують
 * вчасно. Головний тариф - на 3 місяці: за цей час звичка встигає скластися.
 * Null у будь-якому полі ховає суму на сторінці, і блок пише, що ціну назвемо пізніше.
 */
export const CLUB_FOUNDER_PRICE_EUR: number | null = 12;
export const CLUB_FOUNDER_QUARTER_PRICE_EUR: number | null = 29;
export const CLUB_REGULAR_PRICE_EUR: number | null = 19;
export const CLUB_REGULAR_QUARTER_PRICE_EUR: number | null = 45;

/**
 * Скільки годин після відкриття /club тільки для своїх (лист очікування й канал).
 * Потім і головна веде на оплату. Саму дату відкриття сайт бере з сервера
 * (змінна CLUB_SALES_OPEN_AT у Render), тут дат немає.
 */
export const CLUB_EARLY_ACCESS_HOURS = 48;
