/* eslint-disable @typescript-eslint/no-explicit-any */
import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { ClubService } from "./club.service";

/**
 * Клуб продає доступ у Telegram-групу. Тут перевіряємо те, що б'є по грошах і по
 * людях: період додається рівно раз, у групу пускає лише того, хто заплатив,
 * а той, у кого скінчилось, отримує нагадування і виходить з групи один раз.
 */
type Member = {
  id: string;
  email: string;
  joinCode: string;
  telegramUserId: bigint | null;
  telegramUsername: string | null;
  paidUntil: Date | null;
  founder: boolean;
  reminder3SentAt: Date | null;
  reminder1SentAt: Date | null;
  removedAt: Date | null;
  winbackSentAt: Date | null;
};

const member = (over: Partial<Member> = {}): Member => ({
  id: "m1",
  email: "anna@example.com",
  joinCode: "code123",
  telegramUserId: null,
  telegramUsername: null,
  paidUntil: null,
  founder: false,
  reminder3SentAt: null,
  reminder1SentAt: null,
  removedAt: null,
  winbackSentAt: null,
  ...over,
});

const inRange = (value: Date | null, range: any): boolean => {
  if (range === undefined) return true;
  if (range === null) return value === null;
  if (range && typeof range === "object" && "not" in range) {
    return range.not === null ? value !== null : true;
  }
  if (value === null) return false;
  const t = value.getTime();
  if (range.gt && !(t > range.gt.getTime())) return false;
  if (range.lte && !(t <= range.lte.getTime())) return false;
  return true;
};

function build(
  opts: { members?: Member[]; payments?: any[]; chatId?: string | null; env?: Record<string, string> } = {},
) {
  const members: Member[] = opts.members ?? [];
  const payments: any[] = opts.payments ?? [];

  const findMember = (where: any) =>
    members.find(
      (m) =>
        (where.id === undefined || m.id === where.id) &&
        (where.email === undefined || m.email === where.email) &&
        (where.joinCode === undefined || m.joinCode === where.joinCode) &&
        (where.telegramUserId === undefined || m.telegramUserId === where.telegramUserId),
    ) ?? null;

  const prisma: any = {
    clubMember: {
      count: jest.fn(async ({ where }: any) => members.filter((m) => m.founder === where.founder).length),
      findUnique: jest.fn(async ({ where }: any) => findMember(where)),
      findUniqueOrThrow: jest.fn(async ({ where }: any) => findMember(where)),
      upsert: jest.fn(async ({ where, create }: any) => {
        const found = findMember(where);
        if (found) return found;
        const created = member({ id: `m${members.length + 1}`, ...create });
        members.push(created);
        return created;
      }),
      create: jest.fn(async ({ data }: any) => {
        const created = member({ id: `m${members.length + 1}`, ...data });
        members.push(created);
        return created;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const found = findMember(where)!;
        Object.assign(found, data);
        return found;
      }),
      findMany: jest.fn(async ({ where }: any) =>
        members.filter(
          (m) =>
            inRange(m.paidUntil, where.paidUntil) &&
            (where.reminder3SentAt === undefined || m.reminder3SentAt === where.reminder3SentAt) &&
            (where.reminder1SentAt === undefined || m.reminder1SentAt === where.reminder1SentAt) &&
            (where.winbackSentAt === undefined || m.winbackSentAt === where.winbackSentAt) &&
            inRange(m.removedAt, where.removedAt),
        ),
      ),
    },
    clubPayment: {
      create: jest.fn(async ({ data }: any) => {
        const p = { id: `p${payments.length + 1}`, ...data };
        payments.push(p);
        return p;
      }),
      delete: jest.fn(),
      findUnique: jest.fn(async ({ where }: any) => {
        const p = payments.find((x) => x.orderReference === where.orderReference);
        return p ? { ...p, member: findMember({ id: p.memberId }) } : null;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const p = payments.find(
          (x) =>
            (where.id === undefined || x.id === where.id) &&
            (where.orderReference === undefined || x.orderReference === where.orderReference) &&
            (where.status === undefined ||
              (typeof where.status === "string"
                ? x.status === where.status
                : x.status !== where.status.not)),
        );
        if (!p) return { count: 0 };
        Object.assign(p, data);
        return { count: 1 };
      }),
      update: jest.fn(),
      findFirst: jest.fn(async ({ where, orderBy }: any) => {
        const list = payments
          .filter(
            (x) =>
              x.memberId === where.memberId &&
              (where.status === undefined || x.status === where.status) &&
              (where.plan === undefined || x.plan === where.plan),
          )
          .sort((a, b) =>
            orderBy ? (a.periodStart?.getTime() ?? 0) - (b.periodStart?.getTime() ?? 0) : 0,
          );
        return list[0] ?? null;
      }),
    },
  };
  prisma.$transaction = jest.fn(async (fn: any) => (Array.isArray(fn) ? Promise.all(fn) : fn(prisma)));

  const config = {
    get: jest.fn((key: string) =>
      ({ CLUB_SALES_OPEN_AT: "2027-01-05T09:00:00Z", CLUB_CRON_SECRET: "s3cret", ...opts.env })[key],
    ),
  };
  const wayForPay = {
    getDefaultCurrency: () => "EUR",
    generateOrderReference: () => "bd-1-abc",
    createPaymentPageUrl: jest.fn().mockResolvedValue("https://secure.wayforpay.com/page"),
    getReturnUrl: () => "https://api/return",
    getServiceUrl: () => "https://api/webhook",
    isConfigured: () => false,
  };
  const telegram = {
    startLink: (code: string) => `https://t.me/BuroDeKlubBot?start=${code}`,
    clubChatId: () => (opts.chatId === undefined ? "-100500" : opts.chatId),
    sendMessage: jest.fn().mockResolvedValue({}),
    createJoinRequestLink: jest.fn().mockResolvedValue("https://t.me/+invite"),
    approveJoinRequest: jest.fn().mockResolvedValue(true),
    declineJoinRequest: jest.fn().mockResolvedValue(true),
    removeFromClub: jest.fn().mockResolvedValue(true),
    unbanFromClub: jest.fn().mockResolvedValue(undefined),
    deleteMessage: jest.fn().mockResolvedValue(true),
    sendPhoto: jest.fn().mockResolvedValue({ message_id: 77 }),
    editCaption: jest.fn().mockResolvedValue(true),
    pinMessage: jest.fn().mockResolvedValue(true),
    sendVideoNote: jest.fn().mockResolvedValue(true),
    appStartLink: () => "https://t.me/BuroDeKlubBot?startapp",
    verifyWebApp: jest.fn((data: string) =>
      data === "good" ? { id: 42, first_name: "Оля" } : null,
    ),
  };
  const mailer = {
    getSiteUrl: () => "https://www.buro-de.com",
    send: jest.fn().mockResolvedValue(undefined),
  };
  const brevo = {
    upsertContact: jest.fn().mockResolvedValue(true),
    trackEvent: jest.fn().mockResolvedValue(true),
  };

  const cabinet = {
    onGroupVoice: jest.fn().mockResolvedValue(undefined),
    handleAdminCommand: jest.fn().mockResolvedValue(null),
    rememberReferral: jest.fn().mockResolvedValue(true),
    settleReferral: jest.fn().mockResolvedValue(undefined),
    paidMonths: jest.fn().mockResolvedValue(1),
    adminIds: jest.fn(() => (opts.env?.TELEGRAM_ADMIN_IDS ? [opts.env.TELEGRAM_ADMIN_IDS] : [])),
    isAdmin: jest.fn((id: bigint) => String(id) === opts.env?.TELEGRAM_ADMIN_IDS),
    findMember: jest.fn(async (who: string) =>
      members.find(
        (m: any) =>
          m.email === who.toLowerCase() ||
          (m.telegramUsername && `@${m.telegramUsername}`.toLowerCase() === who.toLowerCase()),
      ) ?? null,
    ),
  };
  const chains = {
    run: jest.fn().mockResolvedValue({ rehearsal: 0, broadcast: 0, onboard: 0, renew: 0, season: 0 }),
    handleCallback: jest.fn().mockResolvedValue(undefined),
    handleAdminCommand: jest.fn().mockResolvedValue(null),
    signUpForRehearsal: jest.fn().mockResolvedValue(undefined),
    startOnboarding: jest.fn().mockResolvedValue(undefined),
    handlePause: jest.fn().mockResolvedValue(false),
    forwardToAdmins: jest.fn().mockResolvedValue(undefined),
    referralReply: jest.fn().mockResolvedValue("ref"),
  };

  const service = new ClubService(
    prisma,
    config as any,
    wayForPay as any,
    telegram as any,
    mailer as any,
    brevo as any,
    cabinet as any,
    chains as any,
  );
  return { service, prisma, telegram, mailer, brevo, wayForPay, members, payments, cabinet, chains };
}

describe("ClubService", () => {
  const opening = new Date("2027-01-05T10:00:00Z");

  it("hides join, leave and rename notices in the club group", async () => {
    const { service, telegram } = build();
    const chat = { id: -100500, type: "supergroup" };
    await service.handleTelegramUpdate({
      message: { message_id: 7, chat, new_chat_members: [{ id: 5, first_name: "Оля" }] },
    });
    await service.handleTelegramUpdate({
      message: { message_id: 8, chat, left_chat_member: { id: 5 } },
    });
    await service.handleTelegramUpdate({
      message: { message_id: 9, chat, new_chat_title: "Büro.de Klub учасники" },
    });
    expect(telegram.deleteMessage.mock.calls).toEqual([
      ["-100500", 7],
      ["-100500", 8],
      ["-100500", 9],
    ]);
  });

  it("posts the navigation with the cabinet button and pins it quietly", async () => {
    const { service, telegram } = build();
    await expect(service.publishNavigation()).resolves.toEqual({ message_id: 77 });
    const [chatId, photo, caption, buttons] = telegram.sendPhoto.mock.calls[0];
    expect(chatId).toBe("-100500");
    expect(photo).toBe("https://www.buro-de.com/images/club/navigation.jpg");
    expect(caption).toContain("Навігація по клубу");
    expect(caption).not.toMatch(/[—·]/);
    expect(buttons).toEqual([{ text: "Мій кабінет", url: "https://t.me/BuroDeKlubBot?startapp" }]);
    expect(telegram.pinMessage).toHaveBeenCalledWith("-100500", 77);
  });

  it("updates an existing navigation post instead of sending a new one", async () => {
    const { service, telegram } = build();
    await service.publishNavigation(12);
    expect(telegram.editCaption).toHaveBeenCalledWith(
      "-100500",
      12,
      expect.stringContaining("Мій кабінет"),
      [{ text: "Мій кабінет", url: "https://t.me/BuroDeKlubBot?startapp" }],
    );
    expect(telegram.sendPhoto).not.toHaveBeenCalled();
  });

  it("keeps ordinary messages and other chats untouched", async () => {
    const { service, telegram } = build();
    await service.handleTelegramUpdate({
      message: { message_id: 3, chat: { id: -100500, type: "supergroup" }, text: "Hallo!" },
    });
    await service.handleTelegramUpdate({
      message: {
        message_id: 4,
        chat: { id: -999, type: "supergroup" },
        new_chat_members: [{ id: 5 }],
      },
    });
    expect(telegram.deleteMessage).not.toHaveBeenCalled();
  });

  it("does not sell before the opening", async () => {
    const { service } = build();
    await expect(
      service.createCheckout({
        email: "a@b.c",
        plan: "quarter",
        now: new Date("2027-01-04T10:00:00Z"),
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("charges the founder price for three months before the deadline", async () => {
    const { service, payments, wayForPay } = build();
    const result = await service.createCheckout({
      email: " Anna@Example.com ",
      plan: "quarter",
      now: opening,
    });
    expect(result.order_reference).toBe("club-bd-1-abc");
    expect(payments[0]).toMatchObject({ amount: 29, founderPrice: true, plan: "quarter" });
    expect(wayForPay.createPaymentPageUrl).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 29, clientEmail: "anna@example.com" }),
    );
    expect(wayForPay.createPaymentPageUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        returnUrl: "https://api/webhook/return?orderReference=club-bd-1-abc",
      }),
    );
  });

  it("charges the test price when CLUB_TEST_PRICE_EUR is set", async () => {
    const { service, payments } = build({ env: { CLUB_TEST_PRICE_EUR: "1" } });
    await service.createCheckout({ email: "a@b.c", plan: "quarter", now: opening });
    expect(payments[0]).toMatchObject({ amount: 1 });
    const offer = await service.getOffer(opening);
    expect(offer.prices).toEqual({ month: 1, quarter: 1, half: 1 });
  });

  it("charges the regular price after 31 January", async () => {
    const { service, payments } = build({ env: { CLUB_SALES_CLOSE_AT: "2027-03-01T00:00:00Z" } });
    await service.createCheckout({
      email: "a@b.c",
      plan: "month",
      now: new Date("2027-02-01T10:00:00Z"),
    });
    expect(payments[0]).toMatchObject({ amount: 19, founderPrice: false });
  });

  it("closes the first window on 31 January but still lets members renew", async () => {
    const after = new Date("2027-02-01T10:00:00Z");
    const old = member({ email: "old@x", paidUntil: new Date("2027-02-05T10:00:00Z"), founder: true });
    const { service, payments } = build({ members: [old] });

    const offer = await service.getOffer(after);
    expect(offer).toMatchObject({ sales_open: false, sales_closed: true });
    expect(offer.sales_close_at).toBe("2027-01-31T22:59:59.000Z");

    await expect(
      service.createCheckout({ email: "new@x", plan: "month", now: after }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await service.createCheckout({ email: "old@x", plan: "quarter", now: after });
    expect(payments[0]).toMatchObject({ amount: 29, founderPrice: true });
  });

  it("keeps a later window open when only the opening date is set", async () => {
    const { service } = build({ env: { CLUB_SALES_OPEN_AT: "2027-03-15T09:00:00Z" } });
    const offer = await service.getOffer(new Date("2027-03-20T10:00:00Z"));
    expect(offer).toMatchObject({ sales_open: true, sales_closed: false, sales_close_at: null });
  });

  it("sells six months for 54 € to founders and promises the lesson gift", async () => {
    const m = member();
    const { service, payments, mailer } = build({ members: [m] });
    await service.createCheckout({ email: m.email, plan: "half", now: opening });
    expect(payments[0]).toMatchObject({ amount: 54, plan: "half" });

    payments[0].orderReference = "club-h";
    await service.markPaid("club-h", opening);
    const letter = mailer.send.mock.calls[0][0];
    expect(letter.text).toContain("індивідуальний урок на 30 хвилин");
    expect(letter.text).toContain("перших 30 засновників");
  });

  it("does not promise the Zoom gift after the first 30 founders", async () => {
    const others = Array.from({ length: 30 }, (_, i) =>
      member({ id: `f${i}`, email: `f${i}@x`, joinCode: `f${i}`, founder: true }),
    );
    const m = member();
    const { service, mailer } = build({
      members: [...others, m],
      payments: [
        { id: "p1", memberId: "m1", orderReference: "club-z", plan: "month", amount: 12, status: "pending", founderPrice: true },
      ],
    });
    await service.markPaid("club-z", opening);
    expect(mailer.send.mock.calls[0][0].text).not.toContain("перших 30");
  });

  it("sends the founder Zoom booking links in private once, when the founder enters the channel", async () => {
    const m = member({ telegramUserId: BigInt(42) });
    const { service, telegram, mailer } = build({
      members: [m],
      payments: [
        { id: "p1", memberId: "m1", orderReference: "club-g", plan: "quarter", amount: 29, status: "pending", founderPrice: true },
      ],
      env: {
        CLUB_GIFT_BOOKING_ANNA: "https://cal.example/anna",
        CLUB_GIFT_BOOKING_MISHA: "https://cal.example/misha",
        TELEGRAM_GIFT_VIDEO_NOTE: "gift-note-id",
      },
    });
    await service.markPaid("club-g", opening);
    expect(mailer.send.mock.calls[0][0].text).toContain("бот надішле тобі в Telegram");

    const join = { chat_join_request: { chat: { id: -100500 }, from: { id: 42 } } };
    await service.handleTelegramUpdate(join, opening);
    await service.handleTelegramUpdate(join, opening);

    const gifts = telegram.sendMessage.mock.calls.filter(([, text]: any) => String(text).includes("подарунок засновника"));
    expect(gifts).toHaveLength(1);
    expect(gifts[0][2]).toEqual([
      { text: "Записатись до Ані", url: "https://cal.example/anna" },
      { text: "Записатись до Міші", url: "https://cal.example/misha" },
    ]);
    const giftNotes = telegram.sendVideoNote.mock.calls.filter(([, id]: any) => id === "gift-note-id");
    expect(giftNotes).toHaveLength(1);
  });

  it("asks to write by email when no booking link is set and skips people past the first 30", async () => {
    const lucky = member({ telegramUserId: BigInt(42), founderGiftAt: new Date() } as any);
    const late = member({ id: "m2", email: "late@x", joinCode: "late", telegramUserId: BigInt(43), founder: true, paidUntil: new Date("2027-04-05T10:00:00Z") });
    lucky.paidUntil = new Date("2027-04-05T10:00:00Z");
    const { service, telegram } = build({ members: [lucky, late] });
    await service.handleTelegramUpdate({ chat_join_request: { chat: { id: -100500 }, from: { id: 42 } } }, opening);
    await service.handleTelegramUpdate({ chat_join_request: { chat: { id: -100500 }, from: { id: 43 } } }, opening);

    const gifts = telegram.sendMessage.mock.calls.filter(([, text]: any) => String(text).includes("подарунок засновника"));
    expect(gifts).toHaveLength(1);
    expect(gifts[0][0]).toBe(BigInt(42));
    expect(gifts[0][1]).toContain("burode452@gmail.com");
    expect(gifts[0][2]).toBeUndefined();
  });

  it("adds the paid period exactly once, however many times payment is confirmed", async () => {
    const m = member();
    const { service, members, mailer, brevo } = build({
      members: [m],
      payments: [
        { id: "p1", memberId: "m1", orderReference: "club-x", plan: "quarter", amount: 29, status: "pending", founderPrice: true },
      ],
    });

    await service.markPaid("club-x", opening);
    await service.markPaid("club-x", opening);

    expect(members[0].paidUntil?.toISOString()).toBe("2027-04-05T10:00:00.000Z");
    expect(members[0].founder).toBe(true);
    expect(mailer.send).toHaveBeenCalledTimes(1);
    expect(brevo.upsertContact).toHaveBeenCalledWith(
      expect.objectContaining({
        attributes: expect.objectContaining({ CLUB_ACTIVE: true, CLUB_UNTIL: "2027-04-05" }),
      }),
    );
  });

  it("treats a purchase after a refund as a new one and lets the person back in", async () => {
    const refundedAt = new Date("2027-01-06T10:00:00Z");
    const m = member({ telegramUserId: BigInt(42), paidUntil: refundedAt, removedAt: refundedAt });
    const { service, members, mailer, telegram } = build({
      members: [m],
      payments: [
        { id: "p2", memberId: "m1", orderReference: "club-again", plan: "month", amount: 12, status: "pending", founderPrice: true },
      ],
    });
    const later = new Date("2027-01-07T10:00:00Z");

    await service.markPaid("club-again", later);

    expect(members[0].paidUntil?.toISOString()).toBe("2027-02-07T10:00:00.000Z");
    expect(mailer.send.mock.calls[0][0].subject).not.toMatch(/продовж/i);
    const texts = telegram.sendMessage.mock.calls.map((c: any[]) => c[1]).join("\n");
    expect(texts).not.toContain("продовжено");
    expect(telegram.unbanFromClub).toHaveBeenCalledWith(BigInt(42));
    expect(telegram.createJoinRequestLink).toHaveBeenCalled();
  });

  it("only says renewed when access is still running", async () => {
    const m = member({ telegramUserId: BigInt(42), paidUntil: new Date("2027-01-20T10:00:00Z") });
    const { service, mailer, telegram } = build({
      members: [m],
      payments: [
        { id: "p3", memberId: "m1", orderReference: "club-more", plan: "month", amount: 12, status: "pending", founderPrice: true },
      ],
    });
    await service.markPaid("club-more", opening);
    expect(mailer.send.mock.calls[0][0].subject).toMatch(/продовж/i);
    expect(telegram.sendMessage.mock.calls[0][1]).toContain("продовжено");
    expect(telegram.createJoinRequestLink).not.toHaveBeenCalled();
  });

  it("moves a paid access to the Telegram that opened the email link and frees the old record", async () => {
    const paid = member({ id: "new", email: "new@x", joinCode: "fresh", telegramUserId: BigInt(7), paidUntil: new Date("2027-02-05T10:00:00Z") });
    const refunded = member({ id: "old", email: "old@x", joinCode: "old", telegramUserId: BigInt(42), paidUntil: new Date("2027-01-04T10:00:00Z"), removedAt: new Date("2027-01-04T10:00:00Z") });
    const { service, members, telegram } = build({ members: [paid, refunded] });

    await service.handleTelegramUpdate(
      { message: { chat: { id: 42, type: "private" }, from: { id: 42 }, text: "/start fresh" } },
      opening,
    );

    expect(members.find((m) => m.id === "new")?.telegramUserId).toBe(BigInt(42));
    expect(members.find((m) => m.id === "old")?.telegramUserId).toBeNull();
    expect(telegram.removeFromClub).toHaveBeenCalledWith(BigInt(7));
    expect(telegram.createJoinRequestLink).toHaveBeenCalled();

    await service.handleTelegramUpdate(
      { chat_join_request: { chat: { id: -100500 }, from: { id: 42 } } } as any,
      opening,
    );
    expect(telegram.approveJoinRequest).toHaveBeenCalledWith(BigInt(42));
  });

  it("does not merge two active accesses on one Telegram", async () => {
    const a = member({ id: "a", email: "a@x", joinCode: "ca", telegramUserId: BigInt(7), paidUntil: new Date("2027-02-05T10:00:00Z") });
    const b = member({ id: "b", email: "b@x", joinCode: "cb", telegramUserId: BigInt(42), paidUntil: new Date("2027-02-05T10:00:00Z") });
    const { service, members, telegram } = build({ members: [a, b] });
    await service.handleTelegramUpdate(
      { message: { chat: { id: 42, type: "private" }, from: { id: 42 }, text: "/start ca" } },
      opening,
    );
    expect(members[0].telegramUserId).toBe(BigInt(7));
    expect(telegram.sendMessage.mock.calls[0][1]).toContain("іншого Telegram");
  });

  it("frees the founder seat when everything is refunded", async () => {
    const m = member({ telegramUserId: BigInt(42), founder: true, paidUntil: new Date("2027-02-05T10:00:00Z") });
    const { service, members } = build({
      members: [m],
      payments: [
        { id: "p1", memberId: "m1", orderReference: "club-r", plan: "month", amount: 12, status: "paid", founderPrice: true, periodStart: opening, periodEnd: new Date("2027-02-05T10:00:00Z") },
      ],
    });
    await service.markRefunded("club-r", opening);
    expect(members[0].founder).toBe(false);
    expect((await service.getOffer(opening)).founder_gift_left).toBe(30);
  });

  it("gives voices in channel comments to the cabinet and remembers invitations", async () => {
    const { service, cabinet, telegram } = build();
    await service.handleTelegramUpdate(
      { message: { chat: { id: -100777, type: "supergroup" }, from: { id: 42 }, voice: { file_id: "v" } } },
      opening,
    );
    expect(cabinet.onGroupVoice).toHaveBeenCalledWith(BigInt(42), opening);

    await service.handleTelegramUpdate(
      { message: { chat: { id: 9, type: "private" }, from: { id: 9 }, text: "/start ref_m1" } },
      opening,
    );
    expect(cabinet.rememberReferral).toHaveBeenCalledWith(BigInt(9), "m1");
    expect(telegram.sendMessage.mock.calls[0][1]).toContain("запросили");
  });

  it("answers admin commands through the cabinet", async () => {
    const { service, cabinet, telegram } = build();
    cabinet.handleAdminCommand.mockResolvedValueOnce("Нараховано");
    await service.handleTelegramUpdate(
      { message: { chat: { id: 5, type: "private" }, from: { id: 5 }, text: "/zoom @olya" } },
      opening,
    );
    expect(telegram.sendMessage).toHaveBeenCalledWith(5, "Нараховано");
  });

  it("binds Telegram on /start and sends a join link", async () => {
    const m = member({ paidUntil: new Date("2027-04-05T10:00:00Z") });
    const { service, members, telegram } = build({ members: [m] });

    await service.handleTelegramUpdate(
      { message: { chat: { id: 42, type: "private" }, from: { id: 42 }, text: "/start code123" } },
      opening,
    );

    expect(members[0].telegramUserId).toBe(BigInt(42));
    expect(telegram.sendMessage).toHaveBeenCalledWith(
      BigInt(42),
      expect.stringContaining("Оплату бачу"),
      [{ text: "Увійти в клуб", url: "https://t.me/+invite" }],
    );
  });

  it("lets only one Telegram use a payment: the newest one takes it, the old one leaves the channel", async () => {
    const m = member({ telegramUserId: BigInt(7), paidUntil: new Date("2027-04-05T10:00:00Z") });
    const { service, members, telegram } = build({ members: [m] });

    await service.handleTelegramUpdate(
      { message: { chat: { id: 9, type: "private" }, from: { id: 9 }, text: "/start code123" } },
      opening,
    );

    expect(members[0].telegramUserId).toBe(BigInt(9));
    expect(telegram.removeFromClub).toHaveBeenCalledWith(BigInt(7));
  });

  it("approves a join request only from a paid member", async () => {
    const paid = member({ telegramUserId: BigInt(42), paidUntil: new Date("2027-04-05T10:00:00Z") });
    const { service, telegram } = build({ members: [paid] });

    await service.handleTelegramUpdate(
      { chat_join_request: { chat: { id: -100500 }, from: { id: 42 } } },
      opening,
    );
    await service.handleTelegramUpdate(
      { chat_join_request: { chat: { id: -100500 }, from: { id: 99 } } },
      opening,
    );

    expect(telegram.approveJoinRequest).toHaveBeenCalledWith(BigInt(42));
    expect(telegram.declineJoinRequest).toHaveBeenCalledWith(BigInt(99));
  });

  it("sends Anna's video note to a member right after letting them in", async () => {
    const paid = member({ telegramUserId: BigInt(42), paidUntil: new Date("2027-04-05T10:00:00Z") });
    const { service, telegram } = build({
      members: [paid],
      env: { TELEGRAM_WELCOME_VIDEO_NOTE: "note-file-id" },
    });
    await service.handleTelegramUpdate(
      { chat_join_request: { chat: { id: -100500 }, from: { id: 42 } } },
      opening,
    );
    expect(telegram.sendVideoNote).toHaveBeenCalledWith(BigInt(42), "note-file-id");
  });

  it("answers a forwarded video note with its id", async () => {
    const { service, telegram } = build();
    await service.handleTelegramUpdate({
      message: {
        chat: { id: 5, type: "private" },
        from: { id: 5 },
        video_note: { file_id: "abc123" },
      },
    });
    expect(telegram.sendMessage).toHaveBeenCalledWith(5, expect.stringContaining("abc123"));
    expect(telegram.sendVideoNote).not.toHaveBeenCalled();
  });

  it("reminds, removes and invites back, each step once", async () => {
    const now = new Date("2027-04-03T12:00:00Z");
    const soon = member({ id: "a", email: "a@x", joinCode: "a", telegramUserId: BigInt(1), paidUntil: new Date("2027-04-05T10:00:00Z") });
    const tomorrow = member({ id: "b", email: "b@x", joinCode: "b", telegramUserId: BigInt(2), paidUntil: new Date("2027-04-04T10:00:00Z") });
    const over = member({ id: "c", email: "c@x", joinCode: "c", telegramUserId: BigInt(3), paidUntil: new Date("2027-04-02T10:00:00Z") });
    const longGone = member({ id: "d", email: "d@x", joinCode: "d", telegramUserId: BigInt(4), paidUntil: new Date("2027-03-20T10:00:00Z"), removedAt: new Date("2027-03-20T11:00:00Z") });
    const { service, telegram } = build({ members: [soon, tomorrow, over, longGone] });

    const first = await service.runDaily(now);
    const second = await service.runDaily(now);

    expect(first).toMatchObject({ reminded3: 1, reminded1: 1, removed: 1, winback: 1 });
    expect(second).toMatchObject({ reminded3: 0, reminded1: 0, removed: 0, winback: 0 });
    expect(telegram.removeFromClub).toHaveBeenCalledTimes(1);
    expect(telegram.removeFromClub).toHaveBeenCalledWith(BigInt(3));
  });

  it("shows the cabinet only to a Telegram the bot can verify", async () => {
    const m = member({
      telegramUserId: BigInt(42),
      paidUntil: new Date("2027-07-05T10:00:00Z"),
      founder: true,
    });
    const { service } = build({
      members: [m],
      payments: [
        { id: "p2", memberId: "m1", plan: "half", status: "paid", periodStart: new Date("2027-02-05T10:00:00Z") },
        { id: "p1", memberId: "m1", plan: "month", status: "paid", periodStart: new Date("2027-01-05T10:00:00Z") },
      ],
    });

    await expect(service.getAppProfile("forged", opening)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    const profile = await service.getAppProfile("good", opening);
    expect(profile).toMatchObject({
      status: "member",
      first_name: "Оля",
      founder: true,
      member_since: "2027-01-05T10:00:00.000Z",
      half_lesson_gift: true,
      period_start: "2027-01-05T10:00:00.000Z",
      renew_url: "https://www.buro-de.com/club?renew=1",
    });
  });

  it("tells a stranger in the cabinet that there is no membership", async () => {
    const { service } = build();
    const profile = await service.getAppProfile("good", opening);
    expect(profile.status).toBe("unknown");
  });

  it("guards the scheduler with a secret", () => {
    const { service } = build();
    expect(() => service.assertCronSecret("wrong")).toThrow(UnauthorizedException);
    expect(() => service.assertCronSecret(undefined)).toThrow(UnauthorizedException);
    expect(() => service.assertCronSecret("s3cret")).not.toThrow();
  });

  describe("access by hand", () => {
    const now = new Date("2027-01-10T10:00:00Z");
    const admin = { env: { TELEGRAM_ADMIN_IDS: "900" } };

    it("opens the club for a new email and gives a link to forward", async () => {
      const { service, members } = build(admin);
      const reply = await service.handleAccessCommand(BigInt(900), "/dostup Olya@Mail.com 30", now);
      expect(members[0].email).toBe("olya@mail.com");
      expect(members[0].paidUntil).toEqual(new Date(now.getTime() + 30 * 24 * 3600 * 1000));
      expect(reply).toContain(`start=${members[0].joinCode}`);
    });

    it("extends an active member by months and tells them", async () => {
      const until = new Date("2027-02-01T00:00:00Z");
      const { service, members, telegram } = build({
        ...admin,
        members: [member({ telegramUserId: BigInt(5), telegramUsername: "olya", paidUntil: until })],
      });
      await service.handleAccessCommand(BigInt(900), "/dostup @olya 3m", now);
      expect(members[0].paidUntil).toEqual(new Date(until.getTime() + 90 * 24 * 3600 * 1000));
      expect(telegram.sendMessage).toHaveBeenCalledWith(BigInt(5), expect.stringContaining("продовжила"));
    });

    it("takes access away and removes from the channel", async () => {
      const { service, members, telegram } = build({
        ...admin,
        members: [member({ telegramUserId: BigInt(5), telegramUsername: "olya", paidUntil: new Date("2027-02-01T00:00:00Z") })],
      });
      await service.handleAccessCommand(BigInt(900), "/zabraty @olya", now);
      expect(members[0].paidUntil).toEqual(now);
      expect(telegram.removeFromClub).toHaveBeenCalledWith(BigInt(5));
    });

    it("ignores non-admins", async () => {
      const { service } = build(admin);
      expect(await service.handleAccessCommand(BigInt(1), "/dostup a@b.com 30", now)).toBeNull();
    });
  });
});
