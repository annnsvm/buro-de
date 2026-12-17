import { PrismaService } from "../../prisma/prisma.service";
import {
  DEFAULT_TRIAL_FREE_MODULES,
  getTrialModuleIds,
  getTrialScope,
  trialOpensMaterial,
} from "./trial-scope";

/**
 * What a trial opens, now that the number belongs to the course.
 *
 * The case that matters most is zero. It used to be unreachable - the count was a constant 2,
 * so an empty list only happened for a course with no modules - and the callers took an empty
 * list to mean "nothing to restrict". A teacher can now ask for zero free modules, and these
 * tests pin down that zero means zero rather than everything.
 */
describe("getTrialModuleIds", () => {
  const courseId = "cccccccc-cccc-cccc-cccc-cccccccccccc";

  const prismaWith = (
    course: { trialModuleCount: number } | null,
    moduleIds: string[],
  ) => {
    const findMany = jest.fn().mockImplementation(({ take }: { take: number }) =>
      Promise.resolve(moduleIds.slice(0, take).map((id) => ({ id }))),
    );
    const prisma = {
      course: { findUnique: jest.fn().mockResolvedValue(course) },
      courseModule: { findMany },
    } as unknown as PrismaService;
    return { prisma, findMany };
  };

  it("opens the first N modules in display order, where N is the course's own figure", async () => {
    const { prisma } = prismaWith({ trialModuleCount: 1 }, ["m1", "m2", "m3"]);

    await expect(getTrialModuleIds(prisma, courseId)).resolves.toEqual(["m1"]);
  });

  it("opens nothing when the course sells from its first module", async () => {
    const { prisma, findMany } = prismaWith({ trialModuleCount: 0 }, ["m1", "m2"]);

    await expect(getTrialModuleIds(prisma, courseId)).resolves.toEqual([]);
    /** No point asking for zero rows - and `take: 0` is not a query worth sending. */
    expect(findMany).not.toHaveBeenCalled();
  });

  it("never opens more modules than the course has", async () => {
    const { prisma } = prismaWith({ trialModuleCount: 5 }, ["m1", "m2"]);

    await expect(getTrialModuleIds(prisma, courseId)).resolves.toEqual(["m1", "m2"]);
  });

  it("falls back to the default when the course row carries no figure", async () => {
    const { prisma, findMany } = prismaWith(null, ["m1", "m2", "m3"]);

    await expect(getTrialModuleIds(prisma, courseId)).resolves.toEqual(["m1", "m2"]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: DEFAULT_TRIAL_FREE_MODULES }),
    );
  });

  it("reads the modules of this course only, and in display order", async () => {
    const { prisma, findMany } = prismaWith({ trialModuleCount: 2 }, ["m1", "m2"]);

    await getTrialModuleIds(prisma, courseId);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { courseId },
        orderBy: { orderIndex: "asc" },
      }),
    );
  });
});

/**
 * A trial that opens the intro module whole and the first lessons of the next one.
 *
 * The author asked for this because the first teaching module of A1 is long: a student could
 * study it for a month on the free tier and never feel a reason to buy. These tests pin down
 * what "the first three lessons" means, since everything that guards a material relies on it.
 */
describe("getTrialScope", () => {
  const courseId = "cccccccc-cccc-cccc-cccc-cccccccccccc";

  const prismaWith = (
    course: { trialModuleCount: number; trialLessonCount: number } | null,
    moduleIds: string[],
    materials: Array<{ id: string; parentMaterialId: string | null }>,
  ) => {
    const materialFind = jest.fn().mockResolvedValue(materials);
    const prisma = {
      course: { findUnique: jest.fn().mockResolvedValue(course) },
      courseModule: {
        findMany: jest.fn().mockImplementation(({ take }: { take: number }) =>
          Promise.resolve(moduleIds.slice(0, take).map((id) => ({ id }))),
        ),
      },
      courseMaterial: { findMany: materialFind },
    } as unknown as PrismaService;
    return { prisma, materialFind };
  };

  const lessons = [
    { id: "l1", parentMaterialId: null },
    { id: "p1", parentMaterialId: "l1" },
    { id: "l2", parentMaterialId: null },
    { id: "l3", parentMaterialId: null },
    { id: "p3", parentMaterialId: "l3" },
    { id: "l4", parentMaterialId: null },
    { id: "p4", parentMaterialId: "l4" },
  ];

  it("opens the intro whole and the first three lessons of the next module with their practice", async () => {
    const { prisma } = prismaWith(
      { trialModuleCount: 1, trialLessonCount: 3 },
      ["m0", "m1", "m2"],
      lessons,
    );

    const scope = await getTrialScope(prisma, courseId);

    expect(scope.moduleIds).toEqual(["m0", "m1"]);
    expect(scope.partial?.moduleId).toBe("m1");
    expect([...(scope.partial?.materialIds ?? [])].sort()).toEqual(
      ["l1", "l2", "l3", "p1", "p3"].sort(),
    );
    expect(trialOpensMaterial(scope, "m0", "anything")).toBe(true);
    expect(trialOpensMaterial(scope, "m1", "p3")).toBe(true);
    expect(trialOpensMaterial(scope, "m1", "l4")).toBe(false);
    expect(trialOpensMaterial(scope, "m1", "p4")).toBe(false);
    expect(trialOpensMaterial(scope, "m2", "x")).toBe(false);
  });

  it("counts published lessons only", async () => {
    const { prisma, materialFind } = prismaWith(
      { trialModuleCount: 1, trialLessonCount: 3 },
      ["m0", "m1"],
      lessons,
    );

    await getTrialScope(prisma, courseId);

    expect(materialFind).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ moduleId: "m1", publishedAt: { not: null } }),
        orderBy: { orderIndex: "asc" },
      }),
    );
  });

  it("keeps the boundary at whole modules when no lessons are opened", async () => {
    const { prisma, materialFind } = prismaWith(
      { trialModuleCount: 2, trialLessonCount: 0 },
      ["m0", "m1", "m2"],
      lessons,
    );

    await expect(getTrialScope(prisma, courseId)).resolves.toEqual({
      moduleIds: ["m0", "m1"],
      partial: null,
    });
    expect(materialFind).not.toHaveBeenCalled();
  });

  it("opens nothing extra when there is no module after the free ones", async () => {
    const { prisma } = prismaWith(
      { trialModuleCount: 2, trialLessonCount: 3 },
      ["m0", "m1"],
      lessons,
    );

    await expect(getTrialScope(prisma, courseId)).resolves.toEqual({
      moduleIds: ["m0", "m1"],
      partial: null,
    });
  });

  it("can open the first lessons of the very first module alone", async () => {
    const { prisma } = prismaWith(
      { trialModuleCount: 0, trialLessonCount: 1 },
      ["m0", "m1"],
      lessons,
    );

    const scope = await getTrialScope(prisma, courseId);

    expect(scope.moduleIds).toEqual(["m0"]);
    expect(trialOpensMaterial(scope, "m0", "l1")).toBe(true);
    expect(trialOpensMaterial(scope, "m0", "l2")).toBe(false);
  });
});
