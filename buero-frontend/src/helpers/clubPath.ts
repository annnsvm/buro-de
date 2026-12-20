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

/** materialId - id уроку на платформі (відео уроку), щоб посилання відкривало саме його. */
export type ClubPathLesson = {
  courseId: string;
  course: string;
  title: string;
  materialId: string;
};

/**
 * Посилання на конкретний урок. from=club: без акаунта платформа одразу пропонує реєстрацію,
 * а якщо урок закритий, показує «є в повній версії курсу» з кнопкою купити.
 */
export const getClubLessonPath = (lesson: ClubPathLesson): string =>
  `/courses/${lesson.courseId}?lesson=${lesson.materialId}&from=club`;

/** image - обкладинка тижня (сцена з Бюрошкою), phrase - німецька фраза «від руки» на картці. */
export const CLUB_PATH_WEEKS: {
  key: string;
  image: string;
  phrase: string;
  lessons: ClubPathLesson[];
}[] = [
  {
    key: 'week1',
    image: '/images/club/app/week1.webp',
    phrase: 'Ich heiße …',
    lessons: [
      {
        courseId: CLUB_COURSE_A1_ID,
        course: 'A1',
        title: '1.2 Wie heißt du?',
        materialId: 'b1d8423c-1c53-499a-a92a-fd8d9c8abf1f',
      },
      {
        courseId: CLUB_COURSE_A1_ID,
        course: 'A1',
        title: '1.3 Woher kommst du?',
        materialId: '47e05131-f8cd-4c7d-8006-56f1675a7a1c',
      },
    ],
  },
  {
    key: 'week2',
    image: '/images/club/app/week2.webp',
    phrase: 'B wie Berta',
    lessons: [
      {
        courseId: CLUB_COURSE_A1_ID,
        course: 'A1',
        title: '1.4 A, B, C',
        materialId: '703fffed-bd97-4ebc-87ce-077a15af11a3',
      },
      {
        courseId: CLUB_COURSE_A1_ID,
        course: 'A1',
        title: '2.7 Wie alt bist du?',
        materialId: '51b7ce5c-c775-4077-a074-d2120c1c03b7',
      },
    ],
  },
  {
    key: 'week3',
    image: '/images/club/app/week3.webp',
    phrase: 'Wie bitte?',
    lessons: [
      {
        courseId: CLUB_COURSE_A1_ID,
        course: 'A1',
        title: '4.3 Am Montag um neun?',
        materialId: 'be4d2235-5a92-4b63-ba33-2cc1b3551c7d',
      },
      {
        courseId: CLUB_COURSE_A21_ID,
        course: 'A2.1',
        title: '3.5 Дзвінок орендодавцю',
        materialId: '8ef32d65-799c-4c09-8d10-06d0507daf53',
      },
    ],
  },
  {
    key: 'week4',
    image: '/images/club/app/week4.webp',
    phrase: 'Ich brauche einen Termin',
    lessons: [
      {
        courseId: CLUB_COURSE_A1_ID,
        course: 'A1',
        title: '7.2 Beim Arzt',
        materialId: '6f50ea50-6f4e-4d45-8f9e-48524f8f8d82',
      },
      {
        courseId: CLUB_COURSE_A21_ID,
        course: 'A2.1',
        title: '6.3 Симптоми й запис на прийом',
        materialId: 'ca169492-9aee-441c-b5b7-b1718e56ecc2',
      },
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
