import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { CourseMaterialType, Role } from "src/generated/prisma/enums";
import { PrismaService } from "src/prisma/prisma.service";
import { CourseMaterialService } from "./course-material.service";

describe("CourseMaterialService", () => {
  let service: CourseMaterialService;
  let prisma: {
    course: { findUnique: jest.Mock };
    courseModule: { findFirst: jest.Mock; findMany: jest.Mock };
    courseMaterial: {
      findMany: jest.Mock;
      findFirst: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      delete: jest.Mock;
    };
    userCourseAccess: { findUnique: jest.Mock };
  };

  const courseId = "cccccccc-cccc-cccc-cccc-cccccccccccc";
  const moduleId = "mmmmmmmm-mmmm-mmmm-mmmm-mmmmmmmmmmmm";
  const materialId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

  beforeEach(async () => {
    prisma = {
      course: { findUnique: jest.fn() },
      courseModule: { findFirst: jest.fn(), findMany: jest.fn() },
      courseMaterial: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      userCourseAccess: { findUnique: jest.fn() },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CourseMaterialService,
        { provide: PrismaService, useValue: prisma as unknown as PrismaService },
      ],
    }).compile();

    service = module.get(CourseMaterialService);
  });

  describe("courseId / moduleId validation", () => {
    it("findAllByModuleId throws when module not in course", async () => {
      prisma.courseModule.findFirst.mockResolvedValue(null);
      await expect(
        service.findAllByModuleId(courseId, moduleId),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it("findOne throws when material not in module", async () => {
      prisma.courseModule.findFirst.mockResolvedValue({ id: moduleId });
      prisma.courseMaterial.findFirst.mockResolvedValue(null);
      await expect(
        service.findOne(courseId, moduleId, materialId),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it("create throws when module belongs to another course", async () => {
      prisma.courseModule.findFirst.mockResolvedValue(null);
      await expect(
        service.create(courseId, moduleId, {
          type: CourseMaterialType.video,
          title: "L1",
          content: { youtube_video_id: "x" },
          order_index: 0,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe("findAllByModuleId", () => {
    it("returns ordered materials", async () => {
      prisma.courseModule.findFirst.mockResolvedValue({ id: moduleId });
      prisma.courseMaterial.findMany.mockResolvedValue([
        {
          id: materialId,
          moduleId,
          type: "video",
          title: "V1",
          content: {},
          orderIndex: 0,
        },
      ]);

      /** No role given, so this is the student's view: drafts are not theirs to see. */
      const list = await service.findAllByModuleId(courseId, moduleId);
      expect(list).toHaveLength(1);
      expect(prisma.courseMaterial.findMany).toHaveBeenCalledWith({
        where: { moduleId, publishedAt: { not: null } },
        orderBy: { orderIndex: "asc" },
        include: { attachments: { orderBy: { orderIndex: "asc" } } },
      });
    });

    /**
     * The teacher's working copy. She has to see a material she has just imported in order
     * to publish it at all, so her list is the unfiltered one.
     */
    it("shows the teacher her drafts as well", async () => {
      prisma.courseModule.findFirst.mockResolvedValue({ id: moduleId });
      prisma.courseMaterial.findMany.mockResolvedValue([]);

      await service.findAllByModuleId(courseId, moduleId, Role.teacher);

      expect(prisma.courseMaterial.findMany).toHaveBeenCalledWith({
        where: { moduleId },
        orderBy: { orderIndex: "asc" },
        include: { attachments: { orderBy: { orderIndex: "asc" } } },
      });
    });
  });

  describe("findOne", () => {
    it("returns material when found", async () => {
      prisma.courseModule.findFirst.mockResolvedValue({ id: moduleId });
      prisma.courseMaterial.findFirst.mockResolvedValue({
        id: materialId,
        moduleId,
        type: "text",
        title: "T",
        content: {},
        orderIndex: 0,
      });

      const row = await service.findOne(courseId, moduleId, materialId);
      expect(row.id).toBe(materialId);
    });
  });

  describe("create", () => {
    it("creates material in module", async () => {
      prisma.courseModule.findFirst.mockResolvedValue({ id: moduleId });
      prisma.courseMaterial.create.mockResolvedValue({
        id: materialId,
        moduleId,
        type: CourseMaterialType.video,
        title: "Intro",
        content: { youtube_video_id: "abc" },
        orderIndex: 0,
      });

      const dto = {
        type: CourseMaterialType.video,
        title: "Intro",
        content: { youtube_video_id: "abc" },
        order_index: 0,
      };
      const out = await service.create(courseId, moduleId, dto);
      expect(prisma.courseMaterial.create).toHaveBeenCalledWith({
        data: {
          moduleId,
          type: CourseMaterialType.video,
          title: "Intro",
          content: { youtube_video_id: "abc" },
          orderIndex: 0,
        },
      });
      expect(out.title).toBe("Intro");
    });

    /**
     * This used to assert the opposite - that creating a material set `publishedAt` and so
     * published it at once. The author reported the consequence: a practice created by hand
     * was in front of students before a single question was in it, with no way to hold it
     * back. A material is made empty and filled afterwards, so new now means draft whatever
     * made it, and one button publishes it when it is ready.
     */
    it("leaves a new material unpublished, whatever its type", async () => {
      prisma.courseModule.findFirst.mockResolvedValue({ id: moduleId });
      prisma.courseMaterial.create.mockResolvedValue({ id: materialId });

      for (const type of [
        CourseMaterialType.video,
        CourseMaterialType.quiz,
        CourseMaterialType.practice,
      ]) {
        prisma.courseMaterial.create.mockClear();
        await service.create(courseId, moduleId, {
          type,
          title: "New",
          content: {},
          order_index: 0,
        });

        const sent = prisma.courseMaterial.create.mock.calls[0][0].data;
        expect(sent.publishedAt).toBeUndefined();
      }
    });
  });

  describe("update", () => {
    it("throws when material missing", async () => {
      prisma.courseModule.findFirst.mockResolvedValue({ id: moduleId });
      prisma.courseMaterial.findFirst.mockResolvedValue(null);
      await expect(
        service.update(courseId, moduleId, materialId, { title: "x" }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it("updates material", async () => {
      prisma.courseModule.findFirst.mockResolvedValue({ id: moduleId });
      prisma.courseMaterial.findFirst.mockResolvedValue({ id: materialId });
      prisma.courseMaterial.update.mockResolvedValue({
        id: materialId,
        title: "New title",
      });

      await service.update(courseId, moduleId, materialId, {
        title: "New title",
      });
      expect(prisma.courseMaterial.update).toHaveBeenCalledWith({
        where: { id: materialId },
        data: { title: "New title" },
      });
    });
  });

  describe("delete", () => {
    it("deletes after findOne", async () => {
      prisma.courseModule.findFirst.mockResolvedValue({ id: moduleId });
      prisma.courseMaterial.findFirst.mockResolvedValue({ id: materialId });
      prisma.courseMaterial.delete.mockResolvedValue({});

      const out = await service.delete(courseId, moduleId, materialId);
      expect(out).toEqual({ deleted: true, id: materialId });
    });
  });

  describe("assertCanAccessModule", () => {
    /** Module 0 holds the course instructions, module 1 the first real lessons. */
    const arrangeTrial = (trialEndsAt: Date) => {
      prisma.course.findUnique.mockResolvedValue({ id: courseId });
      prisma.userCourseAccess.findUnique.mockResolvedValue({
        accessType: "trial",
        trialEndsAt,
      });
      prisma.courseModule.findMany.mockResolvedValue([
        { id: "mod-0" },
        { id: "mod-1" },
      ]);
    };
    const anyDate = new Date("2099-01-01");

    it("allows both opening modules during a trial", async () => {
      arrangeTrial(anyDate);

      await expect(
        service.assertCanAccessModule("stu", Role.student, courseId, "mod-0"),
      ).resolves.toBeUndefined();
      await expect(
        service.assertCanAccessModule("stu", Role.student, courseId, "mod-1"),
      ).resolves.toBeUndefined();
    });

    it("forbids a later module during a trial", async () => {
      arrangeTrial(anyDate);

      await expect(
        service.assertCanAccessModule("stu", Role.student, courseId, "mod-2"),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it("still allows the opening modules when an old end date is stored", async () => {
      arrangeTrial(new Date("2000-01-01"));

      await expect(
        service.assertCanAccessModule("stu", Role.student, courseId, "mod-0"),
      ).resolves.toBeUndefined();
    });

    /**
     * A course that sells from its very first module. The check used to be skipped when the
     * trial scope came back empty, which would have served every material in the course.
     */
    it("forbids even the first module when the course opens none", async () => {
      prisma.course.findUnique.mockResolvedValue({
        id: courseId,
        trialModuleCount: 0,
      });
      prisma.userCourseAccess.findUnique.mockResolvedValue({
        accessType: "trial",
        trialEndsAt: anyDate,
      });

      await expect(
        service.assertCanAccessModule("stu", Role.student, courseId, "mod-0"),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  /**
   * The intro whole plus the first lessons of module 1. The module itself has to open - the
   * student lists its lessons - but a lesson past the free ones must not, or anyone could read
   * the whole module by asking for each material by id.
   */
  describe("a trial that opens the first lessons of a module", () => {
    beforeEach(() => {
      prisma.course.findUnique.mockResolvedValue({
        id: courseId,
        trialModuleCount: 1,
        trialLessonCount: 2,
      });
      prisma.userCourseAccess.findUnique.mockResolvedValue({ accessType: "trial" });
      prisma.courseModule.findMany.mockResolvedValue([{ id: "mod-0" }, { id: "mod-1" }]);
      prisma.courseMaterial.findMany.mockImplementation(({ select }: { select?: object }) =>
        Promise.resolve(
          select && "parentMaterialId" in select
            ? [
                { id: "l1", parentMaterialId: null },
                { id: "p1", parentMaterialId: "l1" },
                { id: "l2", parentMaterialId: null },
                { id: "l3", parentMaterialId: null },
                { id: "p3", parentMaterialId: "l3" },
              ]
            : [{ id: "l1" }, { id: "p1" }, { id: "l2" }, { id: "l3" }, { id: "p3" }],
        ),
      );
    });

    it("lets the student into the module to see its lesson list", async () => {
      await expect(
        service.assertCanAccessModule("stu", Role.student, courseId, "mod-1"),
      ).resolves.toBeUndefined();
    });

    it("opens a free lesson and the practice under it", async () => {
      await expect(
        service.assertCanAccessModule("stu", Role.student, courseId, "mod-1", "l2"),
      ).resolves.toBeUndefined();
      await expect(
        service.assertCanAccessModule("stu", Role.student, courseId, "mod-1", "p1"),
      ).resolves.toBeUndefined();
    });

    it("refuses a lesson past the free ones, and its practice", async () => {
      await expect(
        service.assertCanAccessModule("stu", Role.student, courseId, "mod-1", "l3"),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.assertCanAccessModule("stu", Role.student, courseId, "mod-1", "p3"),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it("names the locked lessons so the list can show them without content", async () => {
      const locked = await service.lockedMaterialIds("stu", Role.student, courseId, "mod-1");
      expect([...locked].sort()).toEqual(["l3", "p3"]);
      await expect(
        service.lockedMaterialIds("stu", Role.student, courseId, "mod-0"),
      ).resolves.toEqual(new Set());
    });

    it("lists a locked lesson without its content", async () => {
      prisma.courseModule.findFirst.mockResolvedValue({ id: "mod-1" });
      prisma.courseMaterial.findMany.mockResolvedValue([
        { id: "l2", content: { youtube_video_id: "free" }, attachments: [] },
        { id: "l3", content: { youtube_video_id: "paid" }, attachments: [{ id: "a" }] },
      ]);

      const out = await service.findAllByModuleId(
        courseId,
        "mod-1",
        Role.student,
        new Set(["l3"]),
      );

      expect(out[0]).toMatchObject({ id: "l2", content: { youtube_video_id: "free" } });
      expect(out[1]).toMatchObject({ id: "l3", content: null, attachments: [], locked: true });
    });
  });

  describe("assertCanAccessCourse", () => {
    it("allows teacher without DB access row", async () => {
      prisma.course.findUnique.mockResolvedValue({ id: courseId });
      await expect(
        service.assertCanAccessCourse("t1", Role.teacher, courseId),
      ).resolves.toBeUndefined();
      expect(prisma.userCourseAccess.findUnique).not.toHaveBeenCalled();
    });

    it("forbids student without course access", async () => {
      prisma.course.findUnique.mockResolvedValue({ id: courseId });
      prisma.userCourseAccess.findUnique.mockResolvedValue(null);

      await expect(
        service.assertCanAccessCourse("stu", Role.student, courseId),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it("allows a student whose trial row carries an old end date", async () => {
      prisma.course.findUnique.mockResolvedValue({ id: courseId });
      prisma.userCourseAccess.findUnique.mockResolvedValue({
        accessType: "trial",
        trialEndsAt: new Date("2000-01-01"),
      });

      // Trials are a standing free tier; a stored date must not revoke access.
      await expect(
        service.assertCanAccessCourse("stu", Role.student, courseId),
      ).resolves.toBeUndefined();
    });
  });
});

