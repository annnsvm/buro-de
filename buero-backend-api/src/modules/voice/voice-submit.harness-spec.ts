import { Test, TestingModule } from '@nestjs/testing';
import { PracticeElementKind, VoiceSubmissionStatus } from 'src/generated/prisma/enums';
import { PrismaService } from 'src/prisma/prisma.service';
import { CourseMaterialService } from '../course-materials/course-material.service';
import { VoiceService } from './voice.service';

/**
 * The shared stand-in for one submission, so the specs below it can each say one thing.
 *
 * About the file name: `tsconfig.build.json` excludes `**\/*spec.ts`, which keeps this out of the
 * production build, while jest's own pattern wants a literal `.spec.ts` and so does not run it as
 * a suite. Both are existing project settings; the name is chosen to satisfy them.
 */

export const ELEMENT_ID = 'element-voice-1';
export const MATERIAL_ID = 'practice-1';
export const USER_ID = 'user-1';

/** A task as the author authored it, valid in every respect. */
export const element = (over: Record<string, unknown> = {}) => ({
  id: ELEMENT_ID,
  materialId: MATERIAL_ID,
  kind: PracticeElementKind.voice,
  title: 'Відповісти керівниці про перенесення зустрічі',
  body: 'Керівниця питає, чи можна перенести зустріч на четвер. Відповідайте усно.',
  criteria: ['Ви відповіли на питання', 'Є речення з weil', 'Названо день або час'],
  sampleAnswer: 'Ja, das geht. Am Donnerstag habe ich Zeit, weil ich keine Termine habe.',
  checkerNote: 'Konjunktiv II ще не вивчали.',
  voicePersona: 'Frau Berg, керівниця відділу',
  material: { moduleId: 'module-1', module: { id: 'module-1', courseId: 'course-1' } },
  ...over,
});

export const transcription = (over: Record<string, unknown> = {}) => ({
  text: 'Ja das geht am Donnerstag habe ich Zeit weil ich keine Termine habe',
  seconds: 7,
  languageCode: 'deu',
  languageProbability: 0.97,
  provider: 'elevenlabs',
  model: 'scribe_v3',
  ...over,
});

export const markResult = (score = 3) => ({
  score,
  maxScore: 3,
  marked: {
    criteria: [1, 1, 1].map((point, index) => ({ n: index + 1, point, comment: '' })),
    corrections: [],
    reply: 'Sehr gut, dann sehen wir uns am Donnerstag.',
    praise: 'Ви відповіли по суті.',
    summary: 'Так тримати.',
  },
  usage: {
    model: 'claude-opus-5-5',
    inputTokens: 140,
    outputTokens: 220,
    cacheWriteTokens: 1200,
    cacheReadTokens: 0,
  },
});

/** Three quarters of a megabyte: comfortably over the floor and under the ceiling. */
export const answerFile = (size = 800_000) => ({
  buffer: Buffer.alloc(Math.min(size, 4096), 7),
  mimetype: 'audio/webm',
  size,
});

export type VoicePrisma = {
  practiceElement: { findFirst: jest.Mock; findMany: jest.Mock };
  courseMaterial: { findUnique: jest.Mock };
  voiceSubmission: {
    findFirst: jest.Mock;
    findMany: jest.Mock;
    count: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
  };
  voiceCheckGrant: { aggregate: jest.Mock };
};

export const buildHarness = async () => {
  const prisma: VoicePrisma = {
    practiceElement: {
      findFirst: jest.fn().mockResolvedValue(element()),
      findMany: jest.fn().mockResolvedValue([]),
    },
    courseMaterial: {
      findUnique: jest.fn().mockResolvedValue({
        id: MATERIAL_ID,
        moduleId: 'module-1',
        module: { courseId: 'course-1', course: { voiceChecksPerTask: 3 } },
      }),
    },
    voiceSubmission: {
      /** No earlier recording with these bytes. */
      findFirst: jest.fn().mockResolvedValue(null),
      /** No attempts yet. */
      findMany: jest.fn().mockResolvedValue([]),
      /** Nothing wasted, nothing spent today, nothing spent this month. */
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockResolvedValue({ id: 'row-1' }),
      update: jest.fn().mockResolvedValue({ id: 'row-1' }),
    },
    voiceCheckGrant: { aggregate: jest.fn().mockResolvedValue({ _sum: { extra: 0 } }) },
  };

  const module: TestingModule = await Test.createTestingModule({
    providers: [
      VoiceService,
      { provide: PrismaService, useValue: prisma as unknown as PrismaService },
      { provide: CourseMaterialService, useValue: { assertCanAccessModule: jest.fn() } },
    ],
  }).compile();

  return { service: module.get(VoiceService), prisma };
};

/** What the row was moved to, in the order it happened. */
export const statusesWritten = (prisma: VoicePrisma): VoiceSubmissionStatus[] =>
  prisma.voiceSubmission.update.mock.calls.map(
    (call) => (call[0] as { data: { status?: VoiceSubmissionStatus } }).data.status,
  ).filter((status): status is VoiceSubmissionStatus => Boolean(status));

/** The data of the update that set this status, for checking what was written down with it. */
export const writtenWith = (
  prisma: VoicePrisma,
  status: VoiceSubmissionStatus,
): Record<string, unknown> => {
  const call = prisma.voiceSubmission.update.mock.calls.find(
    (entry) => (entry[0] as { data: { status?: string } }).data.status === status,
  );
  if (!call) throw new Error(`the row was never moved to ${status}`);
  return (call[0] as { data: Record<string, unknown> }).data;
};
