import { Test, TestingModule } from "@nestjs/testing";
import {
  PracticeBlock,
  PracticeElementKind,
  Role,
  VoiceSubmissionStatus,
} from "src/generated/prisma/enums";
import { PrismaService } from "src/prisma/prisma.service";
import { CourseMaterialService } from "../course-materials/course-material.service";
import { PracticeService } from "./practice.service";

/**
 * Two microphones in one block, counted the same way and judged differently.
 *
 * Sprechen now holds two kinds: `rec`, which nobody but the student hears, and `voice`, which is
 * transcribed and marked against the author's criteria. The hub does not care which is which -
 * both are work, and a block where one of them is outstanding is not finished.
 *
 * What this pins above all is that adding the second kind did not change the figure. Sprechen is
 * optional and stays optional: `done_count` and `total_count` must read exactly as they did
 * before any of this existed, or a lesson a student had finished would quietly reopen.
 */
describe("a spoken task inside the speaking block", () => {
  const MATERIAL = "practice-1";

  const element = (id: string, kind: PracticeElementKind) => ({
    id,
    block: PracticeBlock.sprechen,
    kind,
  });

  let service: PracticeService;
  let prisma: {
    courseMaterial: { findUnique: jest.Mock };
    question: { findMany: jest.Mock };
    practiceElement: { findMany: jest.Mock };
    questionAttempt: { findMany: jest.Mock };
    writingSubmission: { findMany: jest.Mock };
    speakingRecording: { findMany: jest.Mock };
    voiceSubmission: { findMany: jest.Mock };
  };

  const sprechen = async () => {
    const overview = await service.getOverview(MATERIAL, "user-1", Role.student);
    const block = overview.blocks.find((entry) => entry.block === PracticeBlock.sprechen);
    if (!block) throw new Error("the speaking block is missing from the overview");
    return { block, overview };
  };

  beforeEach(async () => {
    prisma = {
      courseMaterial: {
        findUnique: jest.fn().mockResolvedValue({
          id: MATERIAL,
          type: "practice",
          title: "Praktische Übungen",
          moduleId: "module-1",
          module: { id: "module-1", courseId: "course-1", title: "Modul 2" },
          parentMaterial: { title: "2.3" },
        }),
      },
      /** One ordinary question, so the figure has something in it to compare against. */
      question: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: "g1", block: PracticeBlock.grammatik, points: 1 }]),
      },
      /** One of each kind, side by side, as a lesson would have them. */
      practiceElement: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            element("s1", PracticeElementKind.rec),
            element("v1", PracticeElementKind.voice),
          ]),
      },
      questionAttempt: { findMany: jest.fn().mockResolvedValue([]) },
      writingSubmission: { findMany: jest.fn().mockResolvedValue([]) },
      speakingRecording: { findMany: jest.fn().mockResolvedValue([]) },
      voiceSubmission: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PracticeService,
        { provide: PrismaService, useValue: prisma as unknown as PrismaService },
        {
          provide: CourseMaterialService,
          useValue: { assertCanAccessModule: jest.fn() },
        },
      ],
    }).compile();

    service = module.get(PracticeService);
  });

  const recorded = () =>
    prisma.speakingRecording.findMany.mockResolvedValue([{ practiceElementId: "s1" }]);
  const checked = () =>
    prisma.voiceSubmission.findMany.mockResolvedValue([{ practiceElementId: "v1" }]);

  it("counts the spoken task as work, so the block is not empty", async () => {
    const { block } = await sprechen();

    expect(block.task_count).toBe(2);
    expect(block.ready).toBe(true);
  });

  it("is not done while the spoken task is unanswered", async () => {
    recorded();

    const { block } = await sprechen();

    expect(block.done).toBe(false);
  });

  it("is not done while the recording is missing either", async () => {
    checked();

    const { block } = await sprechen();

    expect(block.done).toBe(false);
  });

  it("is done once both have been answered", async () => {
    recorded();
    checked();

    const { block } = await sprechen();

    expect(block.done).toBe(true);
  });

  /**
   * The counter reads rows that were marked, and only those. A transcription that led nowhere -
   * silence, too few words, a provider that fell over - cost money but is not work the student
   * did, and counting it would call a task done that nobody has answered.
   */
  it("asks only for answers that were actually marked", async () => {
    await sprechen();

    expect(prisma.voiceSubmission.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: "user-1",
          courseMaterialId: MATERIAL,
          status: VoiceSubmissionStatus.checked,
        }),
      }),
    );
  });

  describe("the figure the lesson is measured by", () => {
    /**
     * The whole point of the change being safe. Sprechen is optional, so neither of its two
     * kinds may move these - otherwise a lesson a student had finished would reopen the moment
     * a spoken task was added to it.
     */
    it("is untouched when nothing in the block is answered", async () => {
      const { overview } = await sprechen();

      expect(overview.total_count).toBe(1);
      expect(overview.done_count).toBe(0);
    });

    it("is untouched when both are answered", async () => {
      recorded();
      checked();

      const { overview } = await sprechen();

      expect(overview.total_count).toBe(1);
      expect(overview.done_count).toBe(0);
    });

    it("still reports the block as optional", async () => {
      const { block } = await sprechen();

      expect(block.optional).toBe(true);
    });
  });

  /**
   * No points on the block, exactly as before.
   *
   * A spoken answer does carry a mark, and it is deliberately not added up here: the block's
   * figure is the letters', and folding a second scored kind into it would change what a
   * finished sprechen block reports. The per-task marks are read from the spoken task's own
   * endpoint instead, where the criteria they were earned against are also available.
   */
  it("reports no points for the block, as before", async () => {
    recorded();
    checked();

    const { block } = await sprechen();

    expect(block.points).toBeNull();
  });
});
