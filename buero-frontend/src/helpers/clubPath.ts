import { LEAD_MAGNET_URL } from './leadMagnet';

/**
 * Шлях «30 днів: Перестань мовчати» в особистому кабінеті клубу.
 *
 * Головне правило клубу (Анна, 19.12.2026): у клубі практика, знання в уроках платформи.
 * Тому кожен тиждень веде на свої уроки курсу. Номери й назви - як на платформі (19.12).
 * Тексти тижнів - у перекладах (clubApp.week1…week4), тут лише уроки.
 */
export const CLUB_COURSE_A1_ID = '03e28efb-04b9-4215-8084-12573291d50d';
export const CLUB_COURSE_A21_ID = '1a064639-a1fd-4319-ad44-08d01cfb3b55';

export type ClubPathLesson = { courseId: string; label: string };

export const CLUB_PATH_WEEKS: { key: string; lessons: ClubPathLesson[] }[] = [
  {
    key: 'week1',
    lessons: [
      { courseId: CLUB_COURSE_A1_ID, label: 'A1 · 1.2 Wie heißt du?' },
      { courseId: CLUB_COURSE_A1_ID, label: 'A1 · 1.3 Woher kommst du?' },
    ],
  },
  {
    key: 'week2',
    lessons: [
      { courseId: CLUB_COURSE_A1_ID, label: 'A1 · 1.4 A, B, C' },
      { courseId: CLUB_COURSE_A1_ID, label: 'A1 · 2.7 Wie alt bist du?' },
    ],
  },
  {
    key: 'week3',
    lessons: [
      { courseId: CLUB_COURSE_A1_ID, label: 'A1 · 4.3 Am Montag um neun?' },
      { courseId: CLUB_COURSE_A21_ID, label: 'A2.1 · 3.5 Дзвінок орендодавцю' },
    ],
  },
  {
    key: 'week4',
    lessons: [
      { courseId: CLUB_COURSE_A1_ID, label: 'A1 · 7.2 Beim Arzt' },
      { courseId: CLUB_COURSE_A21_ID, label: 'A2.1 · 6.3 Симптоми й запис на прийом' },
    ],
  },
];

/**
 * Бонуси в кабінеті. url = null - бонус ще готується, показуємо «скоро».
 * Шпаргалки клубу лежать у public/downloads/club.
 */
export const CLUB_BONUSES: { key: string; url: string | null }[] = [
  { key: 'bonusPhrases', url: LEAD_MAGNET_URL },
  { key: 'bonusCall', url: '/downloads/club/dzvinok-u-praxis.pdf' },
  { key: 'bonusSpelling', url: '/downloads/club/buchstabieren.pdf' },
  { key: 'bonusLetters', url: '/downloads/club/shablony-lystiv.pdf' },
];

/** Коли зустрічі в Zoom. Перша - 10.01.2027 (неділя). */
export const CLUB_MEETINGS_DAY_KEY = 'meetingsSunday';
