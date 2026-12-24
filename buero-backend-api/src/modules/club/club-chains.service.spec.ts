/* eslint-disable @typescript-eslint/no-explicit-any */
import { ClubChainsService, berlinHour } from "./club-chains.service";

/**
 * Ланцюжки бота: кожен крок рівно один раз, у потрібний момент і лише тим, кому він потрібен.
 */
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

const match = (row: any, where: any = {}): boolean =>
  Object.entries(where).every(([key, cond]: [string, any]) => {
    if (key === "telegramUserId_chain_key") {
      return (
        row.telegramUserId === cond.telegramUserId && row.chain === cond.chain && row.key === cond.key
      );
    }
    const value = row[key];
    if (cond && typeof cond === "object" && !(cond instanceof Date) && typeof cond !== "bigint") {
      if ("not" in cond && value === cond.not) return false;
      if ("in" in cond && !cond.in.includes(value)) return false;
      if ("gte" in cond && !(value != null && value >= cond.gte)) return false;
      if ("gt" in cond && !(value != null && value > cond.gt)) return false;
      if ("lt" in cond && !(value != null && value < cond.lt)) return false;
      if ("lte" in cond && !(value != null && value <= cond.lte)) return false;
      if ("equals" in cond && String(value ?? "").toLowerCase() !== String(cond.equals).toLowerCase()) {
        return false;
      }
      return true;
    }
    return value === cond;
  });

function build(opts: { members?: any[]; leads?: any[]; logs?: any[]; env?: Record<string, string> } = {}) {
  const members: any[] = (opts.members ?? []).map((m) => ({
    pretzels: 0,
    telegramUsername: null,
    email: `${m.id}@mail.com`,
    removedAt: null,
    onboardStartedAt: null,
    profileFilledAt: null,
    churnReason: null,
    progressResetAt: null,
    ...m,
  }));
  const leads: any[] = (opts.leads ?? []).map((l) => ({
    username: null,
    firstName: null,
    source: "rep",
    attendedAt: null,
    createdAt: new Date("2026-12-28T10:00:00Z"),
    ...l,
  }));
  const steps: any[] = [];
  const logs: any[] = opts.logs ?? [];
  const settings = new Map<string, string>();

  const prisma: any = {
    clubMember: {
      findUnique: jest.fn(async ({ where }: any) => members.find((m) => match(m, where)) ?? null),
      findMany: jest.fn(async ({ where }: any) => members.filter((m) => match(m, where))),
      update: jest.fn(async ({ where, data }: any) => {
        const m = members.find((x) => match(x, where));
        Object.assign(m, data);
        return { ...m };
      }),
    },
    clubLead: {
      upsert: jest.fn(async ({ where, create, update }: any) => {
        const found = leads.find((l) => match(l, where));
        if (found) return Object.assign(found, update);
        const row = { attendedAt: null, createdAt: new Date(), ...create };
        leads.push(row);
        return row;
      }),
      findMany: jest.fn(async ({ where }: any) => leads.filter((l) => match(l, where))),
      findUnique: jest.fn(async ({ where }: any) => leads.find((l) => match(l, where)) ?? null),
      findFirst: jest.fn(async ({ where }: any) => leads.find((l) => match(l, where)) ?? null),
      update: jest.fn(async ({ where, data }: any) => Object.assign(leads.find((l) => match(l, where)), data)),
      count: jest.fn(async ({ where }: any) => leads.filter((l) => match(l, where)).length),
    },
    clubBotStep: {
      create: jest.fn(async ({ data }: any) => {
        if (steps.some((s) => s.telegramUserId === data.telegramUserId && s.chain === data.chain && s.key === data.key)) {
          throw Object.assign(new Error("unique"), { code: "P2002" });
        }
        steps.push(data);
        return data;
      }),
      findUnique: jest.fn(async ({ where }: any) => steps.find((s) => match(s, where)) ?? null),
    },
    clubPretzelLog: {
      groupBy: jest.fn(async ({ where }: any) => {
        const groups = new Map<string, any>();
        for (const log of logs.filter((l) => match(l, where))) {
          const key = `${log.memberId}|${log.kind}`;
          const g = groups.get(key) ?? { memberId: log.memberId, kind: log.kind, _count: { _all: 0 } };
          g._count._all++;
          groups.set(key, g);
        }
        return [...groups.values()];
      }),
    },
  };

  const telegram = {
    sendMessage: jest.fn().mockResolvedValue({}),
    sendDocument: jest.fn().mockResolvedValue({}),
    copyMessage: jest.fn().mockResolvedValue({}),
    answerCallback: jest.fn().mockResolvedValue({}),
    clearButtons: jest.fn().mockResolvedValue({}),
    appStartLink: (tab?: string) => `https://t.me/BuroDeKlubBot?startapp${tab ? `=${tab}` : ""}`,
    startLink: (code: string) => `https://t.me/BuroDeKlubBot?start=${code}`,
  };
  const mailer = { getSiteUrl: () => "https://www.buro-de.com" };
  const cabinet = {
    getSetting: jest.fn(async (key: string) => settings.get(key) ?? null),
    setSetting: jest.fn(async (key: string, value: string) => settings.set(key, value)),
    notifyAdmins: jest.fn().mockResolvedValue(undefined),
    paidMonths: jest.fn().mockResolvedValue(2),
    adminIds: () => ["900"],
    isAdmin: (id: bigint) => String(id) === "900",
    award: jest.fn(async (memberId: string, amount: number) => {
      const m = members.find((x) => x.id === memberId);
      m.pretzels += amount;
      return m;
    }),
  };

  const env: Record<string, string> = {
    CLUB_SALES_OPEN_AT: "2027-01-05T10:00:00+01:00",
    CLUB_REHEARSALS: "2027-01-03T10:00:00+01:00,2027-01-23T10:00:00+01:00",
    ...(opts.env ?? {}),
  };
  const config = { get: (key: string) => env[key] };
  const service = new ClubChainsService(prisma, telegram as any, mailer as any, cabinet as any, config as any);
  const textsTo = (id: number | bigint) =>
    telegram.sendMessage.mock.calls.filter((c) => String(c[0]) === String(id)).map((c) => c[1] as string);
  return { service, members, leads, steps, telegram, cabinet, settings, textsTo };
}

describe("berlinHour", () => {
  it("is Berlin time, winter and summer", () => {
    expect(berlinHour(new Date("2027-01-03T09:00:00Z"))).toBe(10);
    expect(berlinHour(new Date("2027-07-03T09:00:00Z"))).toBe(11);
  });
});

describe("ClubChainsService: відкрита репетиція", () => {
  const rep1 = new Date("2027-01-03T09:00:00Z");

  it("signs up for the next rehearsal and sends the gift PDF", async () => {
    const { service, leads, telegram, textsTo } = build();
    await service.signUpForRehearsal({ id: 5, username: "olya" }, new Date("2026-12-28T10:00:00Z"));
    expect(leads[0]).toMatchObject({ telegramUserId: BigInt(5), rehearsal: "rep1", source: "rep" });
    expect(textsTo(5)[0]).toContain("неділю 3 січня");
    expect(telegram.sendDocument.mock.calls[0][1]).toContain("/downloads/club/dzvinok-u-praxis.pdf");
  });

  it("after the first one, signs up for the second", async () => {
    const { service, leads } = build();
    await service.signUpForRehearsal({ id: 5 }, new Date("2027-01-04T10:00:00Z"));
    expect(leads[0].rehearsal).toBe("rep2");
  });

  it("day before, hour before (only with Zoom link), each once", async () => {
    const { service, settings, textsTo, cabinet } = build({
      leads: [{ telegramUserId: BigInt(5), rehearsal: "rep1" }],
    });
    await service.run(new Date(rep1.getTime() - 20 * HOUR));
    await service.run(new Date(rep1.getTime() - 19 * HOUR));
    expect(textsTo(5)).toHaveLength(1);
    expect(textsTo(5)[0]).toContain("Завтра о 10:00");

    await service.run(new Date(rep1.getTime() - 2 * HOUR));
    expect(cabinet.notifyAdmins).toHaveBeenCalledTimes(1);
    await service.run(new Date(rep1.getTime() - 50 * 60 * 1000));
    expect(textsTo(5)).toHaveLength(1);

    settings.set("rep_zoom_url", "https://zoom.us/j/1");
    await service.run(new Date(rep1.getTime() - 40 * 60 * 1000));
    await service.run(new Date(rep1.getTime() - 30 * 60 * 1000));
    expect(textsTo(5)).toHaveLength(2);
    expect(textsTo(5)[1]).toContain("https://zoom.us/j/1");
  });

  it("after: thanks to those who came, «не вийшло» to the rest", async () => {
    const { service, textsTo } = build({
      leads: [
        { telegramUserId: BigInt(5), rehearsal: "rep1", username: "olya" },
        { telegramUserId: BigInt(6), rehearsal: "rep1" },
      ],
    });
    expect(await service.markRehearsalAttended(["@Olya"], new Date(rep1.getTime() + HOUR))).toContain("@Olya");
    await service.run(new Date(rep1.getTime() + 3 * HOUR));
    await service.run(new Date(rep1.getTime() + 4 * HOUR));
    expect(textsTo(5)).toEqual([expect.stringContaining("Дякую, що прийшов(ла)")]);
    expect(textsTo(6)).toEqual([expect.stringContaining("Не вийшло сьогодні")]);
  });

  it("after: one neutral message when nobody was marked, nothing for members", async () => {
    const { service, textsTo } = build({
      leads: [
        { telegramUserId: BigInt(5), rehearsal: "rep1" },
        { telegramUserId: BigInt(7), rehearsal: "rep1" },
      ],
      members: [{ id: "m7", telegramUserId: BigInt(7), paidUntil: new Date("2027-02-01T00:00:00Z") }],
    });
    await service.run(new Date(rep1.getTime() + 3 * HOUR));
    expect(textsTo(5)).toEqual([expect.stringContaining("Дякую всім, хто був")]);
    expect(textsTo(7)).toEqual([]);
  });

  it("opening broadcast goes once, only to leads not in the club", async () => {
    const { service, textsTo } = build({
      leads: [{ telegramUserId: BigInt(5), rehearsal: "rep1" }, { telegramUserId: BigInt(7), rehearsal: "rep1" }],
      members: [{ id: "m7", telegramUserId: BigInt(7), paidUntil: new Date("2027-02-01T00:00:00Z") }],
    });
    const open = new Date("2027-01-05T09:30:00Z");
    await service.run(open);
    await service.run(new Date(open.getTime() + HOUR));
    expect(textsTo(5).filter((t) => t.startsWith("Відкрито"))).toHaveLength(1);
    expect(textsTo(7)).toEqual([]);
  });
});

describe("ClubChainsService: онбординг", () => {
  it("starts once, then profile prompt, then jumps to the latest due day", async () => {
    const start = new Date("2027-01-10T10:00:00Z");
    const { service, members, textsTo, telegram, settings: mission } = build({
      members: [{ id: "m1", telegramUserId: BigInt(5), paidUntil: new Date("2027-04-10T00:00:00Z") }],
    });
    const settingsReady = true;

    await service.startOnboarding(BigInt(5), start);
    await service.startOnboarding(BigInt(5), start);
    expect(textsTo(5)).toHaveLength(1);
    expect(members[0].onboardStartedAt).toEqual(start);
    expect(telegram.sendMessage.mock.calls[0][2][0].url).toContain("startapp");

    await service.run(new Date(start.getTime() + HOUR));
    expect(textsTo(5)[1]).toContain("Хто є хто");
    expect(telegram.sendMessage.mock.calls[1][2][0].url).toContain("startapp=people");

    expect(settingsReady).toBe(true);
    await service.run(new Date(start.getTime() + 3 * DAY + HOUR));
    expect(textsTo(5)).toHaveLength(2);
    mission.set("mission_text", "Подзвони в Praxis");
    await service.run(new Date(start.getTime() + 4 * DAY + HOUR));
    await service.run(new Date(start.getTime() + 4 * DAY + 2 * HOUR));
    expect(textsTo(5)).toHaveLength(3);
    expect(textsTo(5)[2]).toContain("в парі");

    await service.run(new Date(start.getTime() + 6 * DAY + HOUR));
    expect(textsTo(5)[3]).toContain("start=ref_m1");
  });

  it("is quiet at night", async () => {
    const start = new Date("2027-01-10T10:00:00Z");
    const { service, textsTo } = build({
      members: [{ id: "m1", telegramUserId: BigInt(5), paidUntil: new Date("2027-04-10T00:00:00Z"), onboardStartedAt: start, profileFilledAt: start }],
    });
    await service.run(new Date("2027-01-11T23:30:00Z"));
    expect(textsTo(5)).toEqual([]);
  });
});

describe("ClubChainsService: після кінця доступу", () => {
  const ended = new Date("2027-02-10T10:00:00Z");
  const expired = () => ({
    id: "m1",
    telegramUserId: BigInt(5),
    paidUntil: ended,
    removedAt: ended,
    pretzels: 120,
  });

  it("asks why once, saves the answer and tells Anna", async () => {
    const { service, members, telegram, cabinet, textsTo } = build({ members: [expired()] });
    await service.run(new Date(ended.getTime() + DAY + HOUR));
    await service.run(new Date(ended.getTime() + DAY + 2 * HOUR));
    expect(textsTo(5)).toHaveLength(1);
    const buttons = telegram.sendMessage.mock.calls[0][2];
    expect(buttons.map((b: any) => b.callback_data)).toContain("why:price");

    await service.handleCallback({ id: "q1", from: { id: 5 }, data: "why:price", message: { message_id: 9, chat: { id: 5 } } });
    expect(members[0].churnReason).toBe("price");
    expect(telegram.clearButtons).toHaveBeenCalledWith(5, 9);
    expect(cabinet.notifyAdmins.mock.calls[0][0]).toContain("Дорого");
  });

  it("warns on day 25 and burns pretzels and level on day 30, once", async () => {
    const { service, members, cabinet, textsTo } = build({ members: [expired()] });
    await service.run(new Date(ended.getTime() + 25 * DAY + HOUR));
    expect(textsTo(5).at(-1)).toContain("Через 5 днів");
    await service.run(new Date(ended.getTime() + 30 * DAY + HOUR));
    await service.run(new Date(ended.getTime() + 31 * DAY));
    expect(cabinet.award).toHaveBeenCalledTimes(1);
    expect(members[0].pretzels).toBe(0);
    expect(members[0].progressResetAt).toBeTruthy();
  });

  it("«пауза» keeps level and pretzels for 30 days", async () => {
    const { service, textsTo } = build({
      members: [{ id: "m1", telegramUserId: BigInt(5), paidUntil: new Date("2027-02-11T00:00:00Z") }],
    });
    expect(await service.handlePause(BigInt(5), "Пауза", new Date("2027-02-10T10:00:00Z"))).toBe(true);
    expect(textsTo(5)[0]).toContain("13 березня");
    expect(await service.handlePause(BigInt(5), "привіт", new Date())).toBe(false);
  });
});

describe("ClubChainsService: сезонний пропуск", () => {
  it("gives a free month once to those who did everything", async () => {
    const inSeason = new Date("2027-01-20T10:00:00Z");
    const logs = [
      ...Array.from({ length: 4 }, () => ({ memberId: "m1", kind: "zoom", createdAt: inSeason })),
      ...Array.from({ length: 3 }, () => ({ memberId: "m1", kind: "mission", createdAt: inSeason })),
      ...Array.from({ length: 15 }, () => ({ memberId: "m1", kind: "voice", createdAt: inSeason })),
      ...Array.from({ length: 2 }, () => ({ memberId: "m2", kind: "zoom", createdAt: inSeason })),
    ];
    const paidUntil = new Date("2027-02-20T00:00:00Z");
    const { service, members, textsTo } = build({
      logs,
      members: [
        { id: "m1", telegramUserId: BigInt(5), paidUntil },
        { id: "m2", telegramUserId: BigInt(6), paidUntil },
      ],
    });
    const after = new Date("2027-02-08T10:00:00Z");
    await service.run(after);
    await service.run(new Date(after.getTime() + HOUR));
    expect(members[0].paidUntil).toEqual(new Date(paidUntil.getTime() + 30 * DAY));
    expect(members[1].paidUntil).toEqual(paidUntil);
    expect(textsTo(5).filter((t) => t.includes("сезон"))).toHaveLength(1);
    expect(textsTo(6)).toEqual([]);
  });
});

describe("ClubChainsService: адмін і листи", () => {
  it("rehearsal commands are admin-only", async () => {
    const { service, settings } = build();
    expect(await service.handleAdminCommand(BigInt(1), "/repzoom https://zoom.us/j/2", new Date())).toBeNull();
    expect(await service.handleAdminCommand(BigInt(900), "/repzoom https://zoom.us/j/2", new Date())).toContain("збережено");
    expect(settings.get("rep_zoom_url")).toBe("https://zoom.us/j/2");
  });

  it("copies people's replies to Anna and Misha, not admins' own", async () => {
    const { service, telegram } = build();
    await service.forwardToAdmins({ id: 5, username: "olya" }, 5, 33);
    expect(telegram.copyMessage).toHaveBeenCalledWith("900", 5, 33);
    await service.forwardToAdmins({ id: 900 }, 900, 34);
    expect(telegram.copyMessage).toHaveBeenCalledTimes(1);
  });

  it("/druh gives the referral link only to members", async () => {
    const now = new Date("2027-01-15T10:00:00Z");
    const { service } = build({
      members: [{ id: "m1", telegramUserId: BigInt(5), paidUntil: new Date("2027-02-01T00:00:00Z") }],
    });
    expect(await service.referralReply(BigInt(5), now)).toContain("start=ref_m1");
    expect(await service.referralReply(BigInt(6), now)).toContain("/club");
  });
});
