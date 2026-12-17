/**
 * Посилання на Telegram-канал «Büro.de Klub | лист очікування».
 *
 * Порожній рядок означає, що каналу ще немає: тоді кнопка Telegram просто не
 * малюється, а лист очікування на сайті збирає пошту. Щойно канал з'явиться,
 * достатньо вписати сюди його адресу - більше нічого міняти не треба.
 */
export const CLUB_TELEGRAM_URL = '';

/**
 * Ціни клубу в євро. Затверджено 17.12.2026.
 *
 * Перші учасники (до 15 січня) платять менше, і ця ціна закріплюється за ними при
 * продовженні. Головний тариф - на 3 місяці: за цей час звичка встигає скластися.
 * Null у будь-якому полі ховає суму на сторінці, і блок пише, що ціну назвемо пізніше.
 */
export const CLUB_FOUNDER_PRICE_EUR: number | null = 12;
export const CLUB_FOUNDER_QUARTER_PRICE_EUR: number | null = 29;
export const CLUB_REGULAR_PRICE_EUR: number | null = 19;
export const CLUB_REGULAR_QUARTER_PRICE_EUR: number | null = 45;
