/**
 * Механіка клубу v3: брецелі, «Драбина сміливості», рівні за продовження, магазин, сезони.
 * Числа живуть тут (одне джерело правди), тексти для людей - у кабінеті й у боті.
 */

/** «Драбина сміливості»: індекс = ступінь. За першу появу на ступені - брецелі. */
export const LADDER_REWARDS = [10, 15, 20, 25, 40, 60] as const;
export const LADDER_TOP = LADDER_REWARDS.length - 1;

/** Скільки дає кожна дія (див. план v3, розділ 5.2). */
export const PRETZELS = {
  zoom: 10,
  voice: 5,
  streak7: 50,
  mission: 50,
  role: 20,
  referral: 300,
} as const;

/** Подарунок другові, який прийшов за запрошенням і оплатив: +7 днів клубу. */
export const REFERRAL_FRIEND_DAYS = 7;

/** Магазин. Дорогі товари (від 800) - не частіше разу на місяць на людину. */
export const SHOP_ITEMS = [
  { key: "streakFreeze", cost: 100 },
  { key: "voiceReply", cost: 200 },
  { key: "lessonForever", cost: 400 },
  { key: "freeMonth", cost: 600 },
  { key: "liveFirst", cost: 800 },
  { key: "privateLesson", cost: 1500 },
  { key: "fullCourse", cost: 3000 },
] as const;
export type ShopItemKey = (typeof SHOP_ITEMS)[number]["key"];
export const SHOP_EXPENSIVE_FROM = 800;

/**
 * Рівні за продовження. Рівень N відкривається на N-му оплаченому місяці.
 * secret - подарунок ще не оголошений («Поки секрет»).
 */
export const LEVELS = [
  { level: 1, key: "Neuling", secret: false },
  { level: 2, key: "Ankommer", secret: false },
  { level: 3, key: "Stammgast", secret: false },
  { level: 4, key: "Macher", secret: false },
  { level: 5, key: "Glückspilz", secret: false },
  { level: 6, key: "Kollege", secret: false },
  { level: 7, key: "Level7", secret: true },
  { level: 8, key: "Level8", secret: true },
  { level: 9, key: "Level9", secret: true },
  { level: 10, key: "Level10", secret: true },
  { level: 11, key: "Level11", secret: true },
  { level: 12, key: "Einheimischer", secret: false },
] as const;

/** Подарунки рівнів для бота (у кабінеті ті самі тексти лежать у перекладах). */
export const LEVEL_GIFTS: Record<number, string> = {
  1: "шпаргалки клубу і стікерпак Бюрошки",
  2: "база листів: Jobcenter, Vermieter, Arbeitgeber",
  3: "міні-курс Міші «Співбесіда німецькою»",
  4: "розбір твого Lebenslauf від Міші",
  5: "колесо фортуни: урок, знижка або урок 1 на 1",
  6: "курс A1 або A2.1 у подарунок",
  12: "30 хвилин у Zoom з Анею і місце в «Залі слави»",
};

export const levelForMonths = (months: number): number =>
  Math.max(1, Math.min(LEVELS.length, months));

/** Сезони: 4 тижні + фінал. Дати за Берліном (старт неділі першої зустрічі). */
export const SEASONS = [
  { number: 1, key: "season1", start: "2027-01-10T00:00:00+01:00", end: "2027-02-08T00:00:00+01:00" },
] as const;

export const currentSeason = (now: Date) =>
  SEASONS.find((season) => now.getTime() < new Date(season.end).getTime()) ??
  SEASONS[SEASONS.length - 1];

/** «Прохідний бал сезону»: виконав - наступний місяць 0 €. */
export const SEASON_PASS = { zoom: 4, mission: 3, voice: 15 } as const;

/** Ключі налаштувань, які Аня міняє в боті. */
export const SETTING_KEYS = {
  mission: "mission_text",
  nextMeeting: "next_meeting_at",
  recording: (week: number) => `recording_week_${week}`,
} as const;
