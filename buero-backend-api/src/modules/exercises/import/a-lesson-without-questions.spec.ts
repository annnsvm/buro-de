import { Test, TestingModule } from '@nestjs/testing';
import {
  CourseMaterialType,
  PracticeElementKind,
  QuizMode,
} from '../../../generated/prisma/enums';
import { PrismaService } from '../../../prisma/prisma.service';
import { QuestionImportService } from './question-import.service';

/**
 * A lesson made of things that are not questions.
 *
 * Until now a lesson needed at least one question to exist at all: the plan ended on
 * `entry.questions.length > 0`, so a lesson of nothing but a text to read, a recording and a
 * spoken task was dropped in silence. It appeared in no preview, nothing was written, and the
 * author found out by noticing an absence - which is the worst way to be told.
 *
 * That was already true of `REC` and `WRITE` lessons long before a spoken task existed, so this
 * is not a change made for the new type. It is a change the new type made impossible to keep
 * putting off, because a lesson of three spoken tasks is now a perfectly ordinary lesson.
 *
 * The test is the exception, and deliberately. A test is its questions; an empty one sitting in
 * a student's list reads as a broken course rather than as one still being written.
 */
const COURSE = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const MODULE = 'mmmmmmmm-mmmm-mmmm-mmmm-mmmmmmmmmmmm';

const HEADER = 'ID,Урок,Тип,Питання,A,B,C,D,Правильна відповідь,Пояснення,Блок,Матеріал';

const quoted = (value: string) => `"${value.replace(/"/g, '""')}"`;

const RUBRIC = [
  'Критерії (2 бали):',
  '1. Ви відповіли на питання - 1 бал',
  '2. Названо день або час - 1 бал',
].join('\n');

const LESSON = '2.3 Перенесення зустрічі';

const voiceRow = (id = '2.3.V1', lesson = LESSON) =>
  [
    id,
    lesson,
    'VOICE',
    quoted('Зателефонуйте і попросіть перенести зустріч.'),
    '',
    '',
    '',
    '',
    quoted('Ja, das geht. Am Donnerstag habe ich Zeit.'),
    quoted(RUBRIC),
    'Sprechen',
    quoted('Персонаж: Frau Berg'),
  ].join(',');

const textRow = (id = '2.3.T1', lesson = LESSON) =>
  [
    id,
    lesson,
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

const questionRow = (id = '2.3.G1', lesson = LESSON) =>
  [
    id,
    lesson,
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

describe('importing a lesson that has no questions', () => {
  let service: QuestionImportService;
  let created: Array<Record<string, unknown>>;
  let elements: Array<Record<string, unknown>>;
  let deletedQuestions: Array<Record<string, unknown>>;
  let existingMaterials: Array<{ id: string; title: string }>;

  beforeEach(async () => {
    created = [];
    elements = [];
    deletedQuestions = [];
    existingMaterials = [];

    const tx = {
      courseMaterial: {
        update: jest.fn(),
        create: jest.fn((args: { data: Record<string, unknown> }) => {
          created.push(args.data);
          return Promise.resolve({ id: `mat-${created.length}` });
        }),
      },
      question: {
        deleteMany: jest.fn((args: { where: Record<string, unknown> }) => {
          deletedQuestions.push(args.where);
          return Promise.resolve({ count: 0 });
        }),
        upsert: jest.fn(),
        createMany: jest.fn(),
        updateMany: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
      practiceElement: {
        upsert: jest.fn((args: { create: Record<string, unknown> }) => {
          elements.push(args.create);
          return Promise.resolve({ id: String(args.create.id) });
        }),
        deleteMany: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };

    const prisma = {
      courseModule: { findFirst: jest.fn().mockResolvedValue({ id: MODULE }) },
      courseMaterial: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn(() => Promise.resolve(existingMaterials)),
        aggregate: jest.fn().mockResolvedValue({ _max: { orderIndex: 2 } }),
      },
      $transaction: jest.fn(
        (fn: (t: typeof tx) => Promise<unknown>) => fn(tx) as Promise<unknown>,
      ),
    };

    const mod: TestingModule = await Test.createTestingModule({
      providers: [
        QuestionImportService,
        { provide: PrismaService, useValue: prisma as unknown as PrismaService },
      ],
    }).compile();
    service = mod.get(QuestionImportService);
  });

  const csv = (rows: string[]) => [HEADER, ...rows].join('\n');
  const preview = (rows: string[], mode = QuizMode.practice) =>
    service.preview(COURSE, MODULE, csv(rows), mode);
  const commit = (rows: string[], mode = QuizMode.practice) =>
    service.commit(COURSE, MODULE, csv(rows), mode);

  /** The point of the change. */
  it('appears in the preview instead of vanishing', async () => {
    const { targets } = await preview([textRow(), voiceRow()]);

    expect(targets).toHaveLength(1);
    expect(targets[0].title).toBe(LESSON);
    expect(targets[0].questionCount).toBe(0);
    expect(targets[0].elementCounts).toEqual({ text: 1, voice: 1 });
  });

  it('is written as a practice, with its tasks in it', async () => {
    await commit([textRow(), voiceRow()]);

    expect(created).toHaveLength(1);
    expect(created[0].type).toBe(CourseMaterialType.practice);
    expect(created[0].title).toBe(LESSON);
    /** A draft like any other import: nothing reaches a student until the module is published. */
    expect(created[0].publishedAt).toBeNull();

    expect(elements.map((element) => element.kind)).toEqual([
      PracticeElementKind.text,
      PracticeElementKind.voice,
    ]);
  });

  /** A lesson of one spoken task and nothing else is the case that prompted all this. */
  it('works for a single spoken task too', async () => {
    const { targets } = await preview([voiceRow()]);

    expect(targets).toHaveLength(1);
    expect(targets[0].voiceTasks).toHaveLength(1);
    expect(targets[0].voiceTasks[0].persona).toBe('Frau Berg');
  });

  it('still keeps the lessons that do have questions', async () => {
    const { targets, totalQuestions } = await preview([
      questionRow(),
      voiceRow(),
      questionRow('2.4.G1', '2.4 Dativ'),
    ]);

    expect(targets.map((target) => target.title)).toEqual([LESSON, '2.4 Dativ']);
    expect(totalQuestions).toBe(2);
  });

  /**
   * The hazard this change opened, closed in the same breath.
   *
   * A practice already in the database is matched by its title. Importing a file that holds only
   * this lesson's spoken rows - a perfectly ordinary way to keep files - would otherwise reach
   * the prune with nothing to keep, and `notIn: []` deletes every question the practice has. The
   * author would have imported one spoken task and lost ten grammar questions.
   */
  it('leaves an existing practice its questions when the file brings none', async () => {
    existingMaterials = [{ id: 'mat-existing', title: LESSON }];

    await commit([voiceRow()]);

    expect(deletedQuestions).toEqual([]);
    expect(elements.map((element) => element.kind)).toEqual([PracticeElementKind.voice]);
  });

  /** And a file that does bring questions still rules: a row removed from it is removed here. */
  it('still prunes the questions a file no longer has', async () => {
    existingMaterials = [{ id: 'mat-existing', title: LESSON }];

    await commit([questionRow(), voiceRow()]);

    expect(deletedQuestions).toHaveLength(1);
    expect(deletedQuestions[0]).toEqual({
      materialId: 'mat-existing',
      id: { notIn: ['2.3.G1'] },
    });
  });

  /**
   * The lesson's only row cannot be read, and there is nothing else in it. Nothing is written,
   * and the preview names the row rather than inventing an empty material to put it in.
   */
  it('writes nothing when a lesson has neither questions nor tasks', async () => {
    const broken = [
      '2.5.G1',
      '2.5 Порожній',
      'ONE',
      'Wem hilfst du?',
      '',
      '',
      '',
      '',
      'A)',
      '',
      'Grammatik',
      '',
    ].join(',');

    const { targets, problems, unusable } = await preview([broken]);

    expect(targets).toEqual([]);
    /** Named one way or the other: unreadable as a row, or readable and unanswerable. */
    expect(problems.length + unusable.length).toBeGreaterThan(0);
  });
});

describe('the module test', () => {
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

  /**
   * A test is its questions. An empty one in a student's list reads as a broken course, so the
   * relaxation above stops at the practice.
   */
  it('is not created from a file that has no questions', async () => {
    const { targets } = await service.preview(
      COURSE,
      MODULE,
      [HEADER, textRow(), voiceRow()].join('\n'),
      QuizMode.test,
    );

    expect(targets).toEqual([]);
  });

  it('is still created when the file has questions', async () => {
    const { targets } = await service.preview(
      COURSE,
      MODULE,
      [HEADER, questionRow(), textRow()].join('\n'),
      QuizMode.test,
    );

    expect(targets).toHaveLength(1);
    expect(targets[0].questionCount).toBe(1);
  });
});
