import { WaitlistService } from "./waitlist.service";

/**
 * Подарунок - це те, за що людина лишила адресу, тож він мусить дійти й до того,
 * хто закрив вікно, не натиснувши кнопку. І рівно один раз на адресу: форма не
 * підтверджує пошту, тому повторне натискання не має вміти слати листи комусь
 * третьому.
 */
describe("Подарунок за пошту", () => {
  const build = (opts: { existing?: { id: string } | null; site?: string | undefined } = {}) => {
    const prisma = {
      course: { findFirst: jest.fn().mockResolvedValue({ title: "A2.2" }) },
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
    const site = "site" in opts ? opts.site : "https://buro-de.com";
    const config = { get: jest.fn().mockReturnValue(site) };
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
    return { service, mailer, prisma };
  };

  it("перший запис у клуб отримує лист із посиланням на PDF", async () => {
    const { service, mailer } = build();

    await service.join({ email: "a@b.com", topic: "club", source: "home-club" });

    expect(mailer.send).toHaveBeenCalledTimes(1);
    const letter = mailer.send.mock.calls[0][0];
    expect(letter.to).toBe("a@b.com");
    expect(letter.html).toContain("https://buro-de.com/downloads/buero-de-frazy.pdf");
    expect(letter.text).toContain("https://buro-de.com/downloads/buero-de-frazy.pdf");
  });

  it("запис на курс обіцяє саме той курс, який чекають", async () => {
    const { service, mailer } = build();

    await service.join({
      email: "a@b.com",
      topic: "course",
      courseId: "11111111-1111-4111-8111-111111111111",
    });

    expect(mailer.send.mock.calls[0][0].html).toContain("A2.2");
  });

  it("повторне натискання листа не шле", async () => {
    const { service, mailer } = build({ existing: { id: "w1" } });

    await service.join({ email: "a@b.com", topic: "club" });

    expect(mailer.send).not.toHaveBeenCalled();
  });

  it("лист, який не пішов, не ламає запис у список", async () => {
    const { service, mailer, prisma } = build();
    mailer.send.mockRejectedValue(new Error("Brevo мовчить"));

    const result = await service.join({ email: "a@b.com", topic: "club" });

    expect(result).toEqual({ status: "joined" });
    expect(prisma.waitlistEntry.create).toHaveBeenCalled();
  });

  it("без адреси сайту листа немає, бо посилання вело б у нікуди", async () => {
    const { service, mailer } = build({ site: undefined });

    await service.join({ email: "a@b.com", topic: "club" });

    expect(mailer.send).not.toHaveBeenCalled();
  });
});
