import { Test, TestingModule } from "@nestjs/testing";
import { PrismaService } from "../../prisma/prisma.service";
import { MailerService } from "../mail/mailer.service";
import { BrevoService } from "../brevo/brevo.service";
import { StudentsService } from "./students.service";

/**
 * A course handed to a student is not a course they bought.
 *
 * Both open the whole thing, and `access_type` is `purchase` for both - deliberately, so
 * that every rule which asks "is this a trial" keeps working untouched. But the teacher's
 * list has to tell them apart, and `granted_by_teacher_at` is the only thing that does.
 * Without it, everyone who was given a course would appear among the people who paid for
 * one, and the figure the author would read off this screen to decide anything about
 * pricing would be wrong in her own favour.
 */
const STUDENT = "11111111-1111-1111-1111-111111111111";
const COURSE = "cccccccc-cccc-cccc-cccc-cccccccccccc";

describe("students on the teacher's list", () => {
  let service: StudentsService;
  let prisma: {
    user: { findMany: jest.Mock; findFirst: jest.Mock };
    userCourseAccess: {
      findMany: jest.Mock;
      findUnique: jest.Mock;
      upsert: jest.Mock;
      delete: jest.Mock;
    };
    courseProgress: { groupBy: jest.Mock };
    courseModule: { findMany: jest.Mock };
    course: { findUnique: jest.Mock };
  };
  let mailer: { send: jest.Mock; getSiteUrl: jest.Mock; resolveLogo: jest.Mock };

  const access = (over: Record<string, unknown> = {}) => ({
    userId: STUDENT,
    courseId: COURSE,
    accessType: "purchase",
    grantedByTeacherAt: null,
    /** Куплене доводить платіж, а не відсутність позначки викладачки. */
    paymentId: "pay-1",
    createdAt: new Date("2026-01-01"),
    course: { title: "Deutsch A1" },
    ...over,
  });

  beforeEach(async () => {
    prisma = {
      user: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: STUDENT,
            email: "student@example.com",
            name: "Олена",
            createdAt: new Date("2026-01-01"),
          },
        ]),
        findFirst: jest.fn().mockResolvedValue({
          id: STUDENT,
          email: "student@example.com",
          name: "Олена",
          language: "uk",
          role: "student",
        }),
      },
      userCourseAccess: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
        delete: jest.fn().mockResolvedValue({}),
      },
      courseProgress: { groupBy: jest.fn().mockResolvedValue([]) },
      courseModule: { findMany: jest.fn().mockResolvedValue([]) },
      course: {
        findUnique: jest.fn().mockResolvedValue({ id: COURSE, title: "Deutsch A1" }),
      },
    };
    mailer = {
      send: jest.fn().mockResolvedValue(undefined),
      getSiteUrl: jest.fn().mockReturnValue("https://buro-de.com"),
      resolveLogo: jest.fn().mockReturnValue({ logoUrl: "https://buro-de.com/logo.png" }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StudentsService,
        { provide: PrismaService, useValue: prisma },
        { provide: MailerService, useValue: mailer },
        {
          provide: BrevoService,
          useValue: {
            isConfigured: jest.fn().mockReturnValue(false),
            deleteContact: jest.fn().mockResolvedValue(true),
          },
        },
      ],
    }).compile();

    service = module.get(StudentsService);
  });

  describe("what the list calls each kind of access", () => {
    it("calls a paid course bought", async () => {
      prisma.userCourseAccess.findMany.mockResolvedValue([access()]);

      const [student] = await service.list();

      expect(student.courses[0].access).toBe("purchase");
    });

    /**
     * Доступи, відкриті руками до 05.12.2026, позначки не мають: стовпця тоді ще не
     * було. Поки список питав саме про позначку, кожен такий студент стояв у ньому
     * як покупець, і той самий рахунок з'їдав місце за ціною відкриття.
     */
    it("does not call a course given before the column existed bought", async () => {
      prisma.userCourseAccess.findMany.mockResolvedValue([
        access({ grantedByTeacherAt: null, paymentId: null }),
      ]);

      const [student] = await service.list();

      expect(student.courses[0].access).toBe("granted");
    });

    /** The distinction the column exists for. */
    it("calls a course the teacher opened given, not bought", async () => {
      prisma.userCourseAccess.findMany.mockResolvedValue([
        access({ grantedByTeacherAt: new Date("2026-02-01") }),
      ]);

      const [student] = await service.list();

      expect(student.courses[0].access).toBe("granted");
    });

    it("calls the free part a trial", async () => {
      prisma.userCourseAccess.findMany.mockResolvedValue([
        access({ accessType: "trial" }),
      ]);

      const [student] = await service.list();

      expect(student.courses[0].access).toBe("trial");
    });
  });

  describe("the progress shown beside each course", () => {
    it("counts the whole course, not the part that is open", async () => {
      prisma.userCourseAccess.findMany.mockResolvedValue([
        access({ accessType: "trial" }),
      ]);
      prisma.courseModule.findMany.mockResolvedValue([
        { courseId: COURSE, _count: { materials: 60 } },
        { courseId: COURSE, _count: { materials: 51 } },
      ]);
      prisma.courseProgress.groupBy.mockResolvedValue([
        { userId: STUDENT, courseId: COURSE, _count: { _all: 25 } },
      ]);

      const [student] = await service.list();

      expect(student.courses[0].total_materials).toBe(111);
      expect(student.courses[0].completed_materials).toBe(25);
      expect(student.courses[0].completion_percent).toBe(23);
    });

    /** A course with no materials yet must not divide by zero on the teacher's screen. */
    it("says zero rather than breaking on an empty course", async () => {
      prisma.userCourseAccess.findMany.mockResolvedValue([access()]);

      const [student] = await service.list();

      expect(student.courses[0].completion_percent).toBe(0);
    });
  });

  describe("a student with no courses", () => {
    it("is still on the list", async () => {
      const [student] = await service.list();

      expect(student.email).toBe("student@example.com");
      expect(student.courses).toEqual([]);
    });
  });

  /**
   * Whatever the number of students. A query per student would turn one screen into
   * hundreds of round trips on a 0.1 CPU database, holding the only connections there are
   * while every lesson page in the country waits behind it.
   */
  describe("what the list costs", () => {
    it("asks the database four times and no more", async () => {
      prisma.user.findMany.mockResolvedValue(
        Array.from({ length: 500 }, (_, i) => ({
          id: `u${i}`,
          email: `s${i}@example.com`,
          name: null,
          createdAt: new Date(),
        })),
      );

      await service.list();

      const calls =
        prisma.user.findMany.mock.calls.length +
        prisma.userCourseAccess.findMany.mock.calls.length +
        prisma.courseProgress.groupBy.mock.calls.length +
        prisma.courseModule.findMany.mock.calls.length;

      expect(calls).toBe(4);
    });
  });
});
