import { NotFoundException } from "@nestjs/common";
import { WaitlistService } from "./waitlist.service";

/**
 * Лист очікування приймає пошту без акаунта, тому головне тут - що форму не можна
 * використати як скриньку для чужих адрес під вигаданим курсом, і що повторне
 * натискання не плодить рядки.
 */
describe("WaitlistService", () => {
  const build = (opts: { course?: { title: string } | null; existing?: { id: string } | null }) => {
    const prisma = {
      course: { findFirst: jest.fn().mockResolvedValue(opts.course ?? null) },
      waitlistEntry: {
        findFirst: jest.fn().mockResolvedValue(opts.existing ?? null),
        create: jest.fn().mockResolvedValue({}),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const brevo = {
      isConfigured: jest.fn().mockReturnValue(false),
      upsertContact: jest.fn().mockResolvedValue(false),
      trackEvent: jest.fn().mockResolvedValue(false),
    };
    const config = {
      get: jest.fn().mockReturnValue("https://buro-de.com"),
    };
    const mailer = {
      getSiteUrl: jest.fn().mockReturnValue("https://buro-de.com"),
      send: jest.fn().mockResolvedValue(undefined),
    };
    const service = new WaitlistService(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      prisma as any,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      brevo as any,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      config as any,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      mailer as any,
    );
    return { service, prisma, brevo, config, mailer };
  };

  it("записує на опублікований курс і нормалізує пошту", async () => {
    const { service, prisma, brevo } = build({ course: { title: "A2.2" } });

    const result = await service.join({
      email: "  Anna@Example.com ",
      topic: "course",
      courseId: "11111111-1111-4111-8111-111111111111",
      source: "catalog-card",
    });

    expect(result).toEqual({ status: "joined" });
    expect(prisma.course.findFirst).toHaveBeenCalledWith({
      where: { id: "11111111-1111-4111-8111-111111111111", isPublished: true },
      select: { title: true },
    });
    expect(prisma.waitlistEntry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        email: "anna@example.com",
        topic: "course",
        courseId: "11111111-1111-4111-8111-111111111111",
        locale: "uk",
      }),
    });
    expect(brevo.trackEvent).toHaveBeenCalledWith(
      expect.objectContaining({ name: "waitlist_joined", email: "anna@example.com" }),
    );
    expect(brevo.upsertContact).toHaveBeenCalledWith({
      email: "anna@example.com",
      attributes: { LANGUAGE: "uk", WAITLIST_COURSE: "A2.2" },
    });
  });

  /**
   * Подарунок віддає сама сторінка, одразу. Посилання в події - лише для листа тому, хто
   * закрив вікно, не завантаживши файл.
   */
  it("кладе посилання на подарунок у подію", async () => {
    const { service, brevo } = build({});

    await service.join({ email: "a@b.com", topic: "club" });

    expect(brevo.trackEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        properties: expect.objectContaining({
          gift_url: "https://buro-de.com/downloads/buero-de-frazy.pdf",
        }),
      }),
    );
  });

  /**
   * Без цієї позначки в контакті розсилка в день відкриття спиралася б на історію подій:
   * запис у базі є, а кому писати в Brevo - невідомо.
   */
  it("позначає в контакті, що людина чекає саме клуб", async () => {
    const { service, brevo } = build({});

    await service.join({ email: "a@b.com", topic: "club", source: "home-club" });

    expect(brevo.upsertContact).toHaveBeenCalledWith({
      email: "a@b.com",
      attributes: { LANGUAGE: "uk", WAITLIST_CLUB: true },
    });
  });

  it("не приймає курс, якого немає або який не опубліковано", async () => {
    const { service, prisma } = build({ course: null });

    await expect(
      service.join({
        email: "a@b.com",
        topic: "course",
        courseId: "11111111-1111-4111-8111-111111111111",
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.waitlistEntry.create).not.toHaveBeenCalled();
  });

  it("повторний запис на клуб не створює другий рядок", async () => {
    const { service, prisma } = build({ existing: { id: "w1" } });

    const result = await service.join({ email: "a@b.com", topic: "club", locale: "en" });

    expect(result).toEqual({ status: "already_joined" });
    expect(prisma.waitlistEntry.findFirst).toHaveBeenCalledWith({
      where: { email: "a@b.com", topic: "club", courseId: null },
      select: { id: true },
    });
    expect(prisma.waitlistEntry.create).not.toHaveBeenCalled();
    expect(prisma.waitlistEntry.update).toHaveBeenCalledWith({
      where: { id: "w1" },
      data: { locale: "en" },
    });
  });

  it("клубу курс не потрібен, навіть якщо його прислали", async () => {
    const { service, prisma } = build({});

    await service.join({
      email: "a@b.com",
      topic: "club",
      courseId: "11111111-1111-4111-8111-111111111111",
    });

    expect(prisma.course.findFirst).not.toHaveBeenCalled();
    expect(prisma.waitlistEntry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ courseId: null, topic: "club" }),
    });
  });
});
