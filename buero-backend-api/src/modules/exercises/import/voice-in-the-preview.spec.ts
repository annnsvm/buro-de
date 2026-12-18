import { Test, TestingModule } from '@nestjs/testing';
import { QuizMode } from '../../../generated/prisma/enums';
import { PrismaService } from '../../../prisma/prisma.service';
import { QuestionImportService } from './question-import.service';

/**
 * What the dry run says about a lesson made of spoken tasks.
 *
 * The preview used to report four things, all of them about questions: how many, worth how many
 * points, of which types, and which ones named another acceptable wording. A file whose lesson
 * carries a text to read, a recording and two spoken tasks therefore previewed as "0 questions"
 * and nothing more - which reads as a file that failed to parse rather than as a lesson made of
 * something else, and leaves the author pressing import to find out what happened.
 *
 * The warning is the other half. A spoken task is the one kind whose answer is paid for twice,
 * and a criterion about pronunciation is one the checker is expressly forbidden to judge - so it
 * would be marked against silently, every time, and the student could never earn the point. It
 * is said here, before the file is written, and said as a warning: the author may mean something
 * the words only resemble, and a file that refuses to import teaches nobody which line to fix.
 */
const COURSE = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const MODULE = 'mmmmmmmm-mmmm-mmmm-mmmm-mmmmmmmmmmmm';

const HEADER = 'ID,Урок,Тип,Питання,A,B,C,D,Правильна відповідь,Пояснення,Блок,Матеріал';

const quoted = (value: string) => `"${value.replace(/"/g, '""')}"`;

const RUBRIC = [
  'Критерії (3 бали):',
  '1. Ви відповіли на питання: так або ні - 1 бал',
  '2. Є речення з weil - 1 бал',
  '3. Названо день або час - 1 бал',
].join('\n');

/** A rubric whose third line asks for something the checker cannot hear. */
const RUBRIC_WITH_PRONUNCIATION = [
  'Критерії (3 бали):',
  '1. Ви відповіли на питання - 1 бал',
  '2. Є речення з weil - 1 бал',
  '3. Чітка вимова слова Donnerstag - 1 бал',
].join('\n');

const voiceRow = (
  over: { id?: string; explanation?: string; material?: string } = {},
) =>
  [
    over.id ?? '2.3.V1',
    '2.3 Перенесення зустрічі',
    'VOICE',
    quoted('Керівниця питає, чи можна перенести зустріч. Відповідайте усно.'),
    '',
    '',
    '',
    '',
    quoted('Ja, das geht. Am Donnerstag habe ich Zeit, weil ich keine Termine habe.'),
    quoted(over.explanation ?? RUBRIC),
    'Sprechen',
    quoted(over.material ?? 'Персонаж: Frau Berg, керівниця відділу'),
  ].join(',');

/**
 * One question in the same lesson, because a lesson with no questions at all is dropped from the
 * plan today - which is true of a lesson of nothing but REC or WRITE rows as well, and is its own
 * decision to make rather than something to change here.
 */
const QUESTION_ROW = [
  '2.3.G1',
  '2.3 Перенесення зустрічі',
  'ONE',
  'Wem hilfst du?',
  'dem Mann',
  'der Mann',
  'den Mann',
  '',
  'A) dem Mann',
  'Dativ після helfen.',
  'Grammatik',
  '',
].join(',');

const TEXT_ROW = [
  '2.3.T1',
  '2.3 Перенесення зустрічі',
  'TEXT',
  'Лист від керівниці',
  '',
  '',
  '',
  '',
  '',
  '',
  'Lesen',
  quoted('Sehr geehrte Frau Koval, können wir den Termin verschieben?'),
].join(',');

describe('the dry run of a file with spoken tasks', () => {
  let service: QuestionImportService;

  beforeEach(async () => {
    const prisma = {
      courseModule: { findFirst: jest.fn().mockResolvedValue({ id: MODULE }) },
      courseMaterial: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        aggregate: jest.fn().mockResolvedValue({ _max: { orderIndex: 2 } }),
      },
    };

    const mod: TestingModule = await Test.createTestingModule({
      providers: [
        QuestionImportService,
        { provide: PrismaService, useValue: prisma as unknown as PrismaService },
      ],
    }).compile();
    service = mod.get(QuestionImportService);
  });

  const preview = (rows: string[]) =>
    service.preview(COURSE, MODULE, [HEADER, ...rows].join('\n'), QuizMode.practice);

  it('counts the elements the lesson brings, by kind', async () => {
    const { targets } = await preview([QUESTION_ROW, TEXT_ROW, voiceRow()]);

    expect(targets).toHaveLength(1);
    expect(targets[0].elementCounts).toEqual({ text: 1, voice: 1 });
  });

  it('says nothing about elements when a lesson has none', async () => {
    const { targets } = await preview([QUESTION_ROW]);

    expect(targets[0].elementCounts).toEqual({});
    expect(targets[0].voiceTasks).toEqual([]);
  });

  it('lists each spoken task with who answers it and how many criteria it has', async () => {
    const { targets } = await preview([
      QUESTION_ROW,
      voiceRow(),
      voiceRow({ id: '2.3.V2', material: '' }),
    ]);

    expect(targets[0].voiceTasks).toEqual([
      {
        id: '2.3.V1',
        title: 'Керівниця питає, чи можна перенести зустріч. Відповідайте усно.',
        persona: 'Frau Berg, керівниця відділу',
        criteriaCount: 3,
        warnings: [],
      },
      {
        /** No `Персонаж:` line at all: a neutral colleague answers, which is a fine answer. */
        id: '2.3.V2',
        title: 'Керівниця питає, чи можна перенести зустріч. Відповідайте усно.',
        persona: null,
        criteriaCount: 3,
        warnings: [],
      },
    ]);
  });

  /** The point of the file. */
  it('warns about a criterion the checker is not allowed to judge', async () => {
    const { targets } = await preview([
      QUESTION_ROW,
      voiceRow({ explanation: RUBRIC_WITH_PRONUNCIATION }),
    ]);

    const [task] = targets[0].voiceTasks;
    expect(task.warnings).toHaveLength(1);
    expect(task.warnings[0]).toContain('Чітка вимова слова Donnerstag');
    expect(task.warnings[0]).toContain('не чує запису');
  });

  /** A warning, not a refusal: the row is imported and counted like any other. */
  it('imports the row anyway', async () => {
    const { targets, problems } = await preview([
      QUESTION_ROW,
      voiceRow({ explanation: RUBRIC_WITH_PRONUNCIATION }),
    ]);

    expect(problems).toEqual([]);
    expect(targets[0].elementCounts).toEqual({ voice: 1 });
    expect(targets[0].voiceTasks[0].criteriaCount).toBe(3);
  });

  it.each([
    ['наголос', 'Правильний наголос у Donnerstag - 1 бал'],
    ['акцент', 'Без сильного акценту - 1 бал'],
    ['інтонація', 'Питальна інтонація наприкінці - 1 бал'],
  ])('warns about %s too', async (_name, criterion) => {
    const { targets } = await preview([
      QUESTION_ROW,
      voiceRow({
        explanation: ['Критерії (2 бали):', '1. Ви відповіли - 1 бал', `2. ${criterion}`].join(
          '\n',
        ),
      }),
    ]);

    expect(targets[0].voiceTasks[0].warnings).toHaveLength(1);
  });

  /** The questions' own figures are untouched: a spoken task is worth no quiz points. */
  it('leaves the question count and the points where they were', async () => {
    const { targets, totalQuestions } = await preview([QUESTION_ROW, voiceRow()]);

    expect(totalQuestions).toBe(1);
    expect(targets[0].questionCount).toBe(1);
    expect(targets[0].typeCounts).toEqual({ single_choice: 1 });
  });
});
