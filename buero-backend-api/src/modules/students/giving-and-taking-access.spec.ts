import { Test, TestingModule } from "@nestjs/testing";
import { BadRequestException, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { MailerService } from "../mail/mailer.service";
import { BrevoService } from "../brevo/brevo.service";
import { StudentsService } from "./students.service";

/**
 * The two buttons that change somebody else's account, and the ways they could do it
 * quietly wrong.
 */
const STUDENT = "11111111-1111-1111-1111-111111111111";
const COURSE = "cccccccc-cccc-cccc-cccc-cccccccccccc";

describe("opening a course for a student", () => {
  let service: StudentsService;
  let prisma: any;
  let mailer: { send: jest.Mock; getSiteUrl: jest.Mock; resolveLogo: jest.Mock };

  beforeEach(async () => {
    prisma = {
      user: {
        findMany: jest.fn().mockResolvedValue([]),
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

  it("opens the whole course and marks who opened it", async () => {
    await service.grantAccess("student@example.com", COURSE);

    const written = prisma.userCourseAccess.upsert.mock.calls[0][0];
    expect(written.create.accessType).toBe("purchase");
    expect(written.create.grantedByTeacherAt).toBeInstanceOf(Date);
  });

  it("writes to the student the address belongs to, by that address", async () => {
    await service.grantAccess("student@example.com", COURSE);

    expect(mailer.send).toHaveBeenCalledTimes(1);
    expect(mailer.send.mock.calls[0][0].to).toBe("student@example.com");
  });

  /**
   * Addresses are stored lowercased and compared exactly - a `String` column in Postgres
   * is case-sensitive and there is no citext here. A teacher typing an address off a
   * message will capitalise it sooner or later, and "no such account" would be a lie.
   */
  it("finds the account however the address was typed", async () => {
    await service.grantAccess("  Student@Example.COM ", COURSE);

    expect(prisma.user.findFirst.mock.calls[0][0].where.email).toBe(
      "student@example.com",
    );
  });

  /** The common case: they started the free part, now they are getting the course. */
  it("promotes a student who was on the trial", async () => {
    prisma.userCourseAccess.findUnique.mockResolvedValue({
      accessType: "trial",
      grantedByTeacherAt: null,
    });

    const out = await service.grantAccess("student@example.com", COURSE);

    expect(out.promoted_from_trial).toBe(true);
    expect(prisma.userCourseAccess.upsert).toHaveBeenCalled();
    expect(prisma.userCourseAccess.upsert.mock.calls[0][0].update.paymentId).toBeNull();
  });

  /**
   * Pressing the button twice must not post a second letter. Nothing changes the second
   * time, and a student who is told again that their course is open assumes something
   * went wrong the first time.
   */
  it("changes nothing and writes nothing when the course is already open", async () => {
    prisma.userCourseAccess.findUnique.mockResolvedValue({
      accessType: "purchase",
      grantedByTeacherAt: new Date(),
    });

    await service.grantAccess("student@example.com", COURSE);

    expect(prisma.userCourseAccess.upsert).not.toHaveBeenCalled();
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it("refuses an address nobody is registered with", async () => {
    prisma.user.findFirst.mockResolvedValue(null);

    await expect(service.grantAccess("nobody@example.com", COURSE)).rejects.toThrow(
      NotFoundException,
    );
    expect(prisma.userCourseAccess.upsert).not.toHaveBeenCalled();
  });

  it("refuses a course that does not exist", async () => {
    prisma.course.findUnique.mockResolvedValue(null);

    await expect(service.grantAccess("student@example.com", COURSE)).rejects.toThrow(
      NotFoundException,
    );
    expect(prisma.userCourseAccess.upsert).not.toHaveBeenCalled();
  });

  /** A teacher account would gain nothing and the row would read as a sale. */
  it("refuses to hand a course to anyone but a student", async () => {
    prisma.user.findFirst.mockResolvedValue({
      id: STUDENT,
      email: "teacher@example.com",
      name: null,
      language: "uk",
      role: "teacher",
    });

    await expect(service.grantAccess("teacher@example.com", COURSE)).rejects.toThrow(
      BadRequestException,
    );
  });

  /**
   * The course is open the moment the row is written. A mail server that is down must not
   * turn that into an error the teacher reads as "it did not work" and presses again.
   */
  it("leaves the course open when the letter will not go", async () => {
    mailer.send.mockRejectedValue(new Error("smtp down"));

    await expect(
      service.grantAccess("student@example.com", COURSE),
    ).resolves.toMatchObject({ email: "student@example.com" });
    expect(prisma.userCourseAccess.upsert).toHaveBeenCalled();
  });
});

describe("taking a course back", () => {
  let service: StudentsService;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      user: { findMany: jest.fn(), findFirst: jest.fn() },
      userCourseAccess: {
        findMany: jest.fn(),
        findUnique: jest.fn().mockResolvedValue({
          accessType: "purchase",
          grantedByTeacherAt: new Date(),
        }),
        upsert: jest.fn(),
        delete: jest.fn().mockResolvedValue({}),
      },
      courseProgress: { groupBy: jest.fn() },
      courseModule: { findMany: jest.fn() },
      course: { findUnique: jest.fn() },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StudentsService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: MailerService,
          useValue: { send: jest.fn(), getSiteUrl: jest.fn(), resolveLogo: jest.fn() },
        },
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

  it("removes the access and says what it was", async () => {
    const out = await service.revokeAccess(STUDENT, COURSE);

    expect(prisma.userCourseAccess.delete).toHaveBeenCalled();
    expect(out.removed).toBe("granted");
  });

  /**
   * Progress is the student's own record and lives in its own table. Taking a course back
   * must not touch it: give the course again and everything they did is still there.
   */
  it("leaves their progress alone", async () => {
    await service.revokeAccess(STUDENT, COURSE);

    expect(prisma.courseProgress.groupBy).not.toHaveBeenCalled();
  });

  it("says so when there was nothing to take", async () => {
    prisma.userCourseAccess.findUnique.mockResolvedValue(null);

    await expect(service.revokeAccess(STUDENT, COURSE)).rejects.toThrow(NotFoundException);
    expect(prisma.userCourseAccess.delete).not.toHaveBeenCalled();
  });
});
