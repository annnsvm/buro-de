import {
  CLUB_COURSE_A1_ID,
  CLUB_COURSE_A21_ID,
  CLUB_PATH_WEEKS,
  type ClubPathLesson,
} from './clubPath';

/**
 * Тест «Твій маршрут» у кабінеті клубу: 5 питань, по одній картці.
 * Відповідь не оцінює людину, а підбирає уроки курсу під її найближчу потребу
 * (клуб ведє до курсу, план v3, розділ 7.1). Тексти варіантів - у перекладах clubApp.route.
 */
export const CLUB_ROUTE_QUESTIONS = [
  { key: 'time_in_de', options: ['notYet', 'underYear', 'oneToThree', 'overThree'] },
  { key: 'can_do', options: ['nothing', 'introduce', 'simpleDialog', 'speakWithMistakes'] },
  { key: 'need', options: ['doctor', 'amt', 'work', 'kids', 'calm'] },
  { key: 'minutes', options: ['ten', 'twenty', 'forty'] },
  { key: 'hardest', options: ['speaking', 'listening', 'words', 'grammar'] },
] as const;

export type ClubRouteAnswers = Record<string, string>;

const lessonsOf = (...weeks: number[]): ClubPathLesson[] =>
  weeks.flatMap((week) => CLUB_PATH_WEEKS[week - 1]?.lessons ?? []);

/** Які тижні сезону 1 найближчі до потреби людини. */
const WEEKS_BY_NEED: Record<string, number[]> = {
  doctor: [4, 3, 1],
  amt: [2, 1, 3],
  work: [1, 3, 2],
  kids: [1, 2, 4],
  calm: [1, 2, 3],
};

export type ClubRoute = {
  lessons: ClubPathLesson[];
  courseId: string;
  courseKey: 'courseA1' | 'courseA21';
  focusKey: string;
};

/** Маршрут: 4–6 уроків без повторів, рекомендований курс і на чому зосередитись. */
export const buildClubRoute = (answers: ClubRouteAnswers): ClubRoute => {
  const weeks = WEEKS_BY_NEED[answers.need] ?? WEEKS_BY_NEED.calm;
  const seen = new Set<string>();
  const lessons = lessonsOf(...weeks)
    .filter((lesson) => {
      if (seen.has(lesson.materialId)) return false;
      seen.add(lesson.materialId);
      return true;
    })
    .slice(0, answers.minutes === 'ten' ? 4 : 6);
  const advanced = answers.can_do === 'simpleDialog' || answers.can_do === 'speakWithMistakes';
  return {
    lessons,
    courseId: advanced ? CLUB_COURSE_A21_ID : CLUB_COURSE_A1_ID,
    courseKey: advanced ? 'courseA21' : 'courseA1',
    focusKey: answers.hardest || 'speaking',
  };
};
