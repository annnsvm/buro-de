/* eslint-disable @typescript-eslint/no-explicit-any */
import { BadRequestException, ConflictException } from "@nestjs/common";
import { ClubCabinetService, berlinToUtc, ladderReward, missionStatus, missionWeekKey } from "./club-cabinet.service";

/**
 * Кабінет v3: брецелі мають нараховуватись рівно стільки, скільки обіцяно, а реальні речі
 * (місія, магазин) - лише після підтвердження Ані.
 */
const now = new Date("2027-01-13T10:00:00Z");

function build(opts: { members?: any[]; payments?: any[]; admins?: string } = {}) {
  const members: any[] = (opts.members ?? []).map((m) => ({
    pretzels: 0,
    ladderStep: -1,
    displayName: null,
    telegramUsername: null,
    showInDirectory: false,
    profileFilledAt: null,
    referredById: null,
    paidUntil: new Date("2027-02-10T00:00:00Z"),
    ...m,
  }));
  const payments: any[] = opts.payments ?? [];
  const logs: any[] = [];
  const requests: any[] = [];
  const referrals: any[] = [];
  const settings = new Map<string, string>();

  const match = (row: any, where: any = {}) =>
    Object.entries(where).every(([key, cond]: [string, any]) => {
      const value = row[key];
      if (cond && typeof cond === "object" && !(cond instanceof Date) && typeof cond !== "bigint") {
        if ("not" in cond) return value !== cond.not;
        if ("in" in cond) return cond.in.includes(value);
        if ("gte" in cond && !(value >= cond.gte)) return false;
        if ("gt" in cond && !(value > cond.gt)) return false;
        if ("lt" in cond && !(value < cond.lt)) return false;
        if ("equals" in cond) return String(value ?? "").toLowerCase() === String(cond.equals).toLowerCase();
        return true;
      }
      return value === cond;
    });

  const prisma: any = {
    clubMember: {
      findUnique: jest.fn(async ({ where }: any) => members.find((m) => match(m, where)) ?? null),
      findFirst: jest.fn(async ({ where }: any) => members.find((m) => match(m, where)) ?? null),
      findMany: jest.fn(async ({ where }: any) => members.filter((m) => match(m, where))),
      update: jest.fn(async ({ where, data }: any) => {
        const m = members.find((x) => match(x, where));
        for (const [key, value] of Object.entries(data)) {
          m[key] = value && typeof value === "object" && "increment" in (value as any)
            ? m[key] + (value as any).increment
            : value;
        }
        return { ...m };
      }),
    },
    clubPayment: {
      findMany: jest.fn(async ({ where }: any) => payments.filter((p) => match(p, where))),
    },
    clubPretzelLog: {
      create: jest.fn(async ({ data }: any) => {
        const row = { createdAt: now, ...data };
        logs.push(row);
        return row;
      }),
      findMany: jest.fn(async ({ where }: any) => logs.filter((l) => match(l, where))),
    },
    clubRequest: {
      create: jest.fn(async ({ data }: any) => {
        const row = { id: `r${requests.length + 1}`, number: requests.length + 1, status: "pending", createdAt: now, ...data };
        requests.push(row);
        return row;
      }),
      findFirst: jest.fn(async ({ where }: any) => requests.find((r) => match(r, where)) ?? null),
      findMany: jest.fn(async ({ where, take }: any) => requests.filter((r) => match(r, where)).slice(0, take ?? 100)),
      findUnique: jest.fn(async ({ where }: any) => {
        const r = requests.find((x) => x.number === where.number);
        return r ? { ...r, member: members.find((m) => m.id === r.memberId) } : null;
      }),
      update: jest.fn(async ({ where, data }: any) => Object.assign(requests.find((r) => r.id === where.id), data)),
      aggregate: jest.fn(async ({ where }: any) => ({
        _sum: { cost: requests.filter((r) => match(r, where)).reduce((s, r) => s + r.cost, 0) },
      })),
    },
    clubSetting: {
      findUnique: jest.fn(async ({ where }: any) =>
        settings.has(where.key) ? { key: where.key, value: settings.get(where.key) } : null,
      ),
      upsert: jest.fn(async ({ where, create }: any) => settings.set(where.key, create.value)),
    },
    clubReferral: {
      upsert: jest.fn(async ({ create }: any) => referrals.push(create)),
      findUnique: jest.fn(async ({ where }: any) =>
        referrals.find((r) => r.telegramUserId === where.telegramUserId) ?? null,
      ),
      delete: jest.fn(async ({ where }: any) =>
        referrals.splice(referrals.findIndex((r) => r.telegramUserId === where.telegramUserId), 1),
      ),
    },
  };
  prisma.$transaction = jest.fn(async (ops: any[]) => Promise.all(ops));

  const telegram = {
    verifyWebApp: jest.fn((data: string) => (data.startsWith("tg:") ? { id: Number(data.slice(3)) } : null)),
    sendMessage: jest.fn().mockResolvedValue({}),
    sendDocument: jest.fn().mockResolvedValue({}),
    startLink: (code: string) => `https://t.me/BuroDeKlubBot?start=${code}`,
  };
  const config = { get: jest.fn((key: string) => (key === "TELEGRAM_ADMIN_IDS" ? (opts.admins ?? "1") : undefined)) };
  const service = new ClubCabinetService(prisma, config as any, telegram as any);
  return { service, members, logs, requests, settings, telegram, referrals };
}

const olya = { id: "olya", email: "olya@x.de", telegramUserId: BigInt(42), telegramUsername: "olya" };

describe("ClubCabinetService", () => {
  it("counts the mission week from Monday in Berlin", () => {
    expect(missionWeekKey(new Date("2027-01-13T10:00:00Z"))).toBe("mission-2027-01-11");
    expect(missionWeekKey(new Date("2027-01-17T22:30:00Z"))).toBe("mission-2027-01-11");
    expect(missionWeekKey(new Date("2027-01-17T23:30:00Z"))).toBe("mission-2027-01-18");
  });

  it("reads meeting time in Berlin time, summer and winter", () => {
    expect(berlinToUtc("2027-01-10", "18:00")?.toISOString()).toBe("2027-01-10T17:00:00.000Z");
    expect(berlinToUtc("2027-07-04", "18:00")?.toISOString()).toBe("2027-07-04T16:00:00.000Z");
    expect(berlinToUtc("10.01", "18:00")).toBeNull();
  });

  it("pays each new ladder step once", () => {
    expect(ladderReward(-1, 0)).toBe(10);
    expect(ladderReward(0, 2)).toBe(35);
    expect(ladderReward(2, 2)).toBe(0);
  });

  it("gives 5 pretzels for the first voice of the day and 50 for a 7 day streak", async () => {
    const { service, members, logs } = build({ members: [olya] });
    for (let day = 6; day >= 1; day--) {
      logs.push({ memberId: "olya", kind: "voice", amount: 5, createdAt: new Date(now.getTime() - day * 86_400_000) });
    }
    await service.onGroupVoice(BigInt(42), now);
    await service.onGroupVoice(BigInt(42), now);
    expect(logs.filter((l) => l.createdAt === now).map((l) => l.kind)).toEqual(["voice", "streak"]);
    expect(members[0].pretzels).toBe(55);
  });

  it("ignores voices from people without active access", async () => {
    const { service, logs } = build({ members: [{ ...olya, paidUntil: new Date("2027-01-01T00:00:00Z") }] });
    await service.onGroupVoice(BigInt(42), now);
    expect(logs).toHaveLength(0);
  });

  it("takes a mission once a week and pays only after Anna confirms", async () => {
    const { service, members, telegram } = build({ members: [olya] });
    await service.createRequest("tg:42", { type: "mission", text: "Записалась до лікаря сама!" }, now);
    await expect(
      service.createRequest("tg:42", { type: "mission", text: "ще раз" }, now),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(members[0].pretzels).toBe(0);
    expect(telegram.sendMessage.mock.calls[0][2]).toEqual([
      { text: "✅ Зарахувати", callback_data: "req:ok:1" },
      { text: "❌ Відхилити", callback_data: "req:ni:1" },
    ]);

    const reply = await service.handleRequestCallback(BigInt(1), "req:ok:1", now);
    expect(reply).toContain("виконано");
    expect(members[0].pretzels).toBe(50);
  });

  it("lets the member send the mission again after Anna rejects it", async () => {
    const { service, telegram } = build({ members: [olya] });
    await service.createRequest("tg:42", { type: "mission", text: "перша спроба" }, now);

    /** Голе «/ni» з посилання в Telegram: одна заявка чекає, тож беремо її. */
    expect(await service.handleAdminCommand(BigInt(1), "/ni", now)).toContain("відхилено");
    const toMember = telegram.sendMessage.mock.calls.find(([id]: any) => id === BigInt(42));
    expect(toMember[1]).toContain("надішли новий звіт");

    await expect(
      service.createRequest("tg:42", { type: "mission", text: "друга спроба" }, now),
    ).resolves.toMatchObject({ number: 2 });
    expect(missionStatus([{ status: "rejected" }])).toBe("rejected");
    expect(missionStatus([{ status: "rejected" }, { status: "pending" }])).toBe("pending");
    expect(missionStatus([{ status: "done" }])).toBe("done");
  });

  it("asks for a number when several requests wait", async () => {
    const { service } = build({ members: [{ ...olya, pretzels: 900 }] });
    await service.createRequest("tg:42", { type: "mission", text: "місія" }, now);
    await service.createRequest("tg:42", { type: "shop", item: "streakFreeze" }, now);
    expect(await service.handleAdminCommand(BigInt(1), "/ok", now)).toContain("кілька");
  });

  it("does not sell what the pretzels cannot cover and limits expensive items", async () => {
    const { service, members } = build({ members: [{ ...olya, pretzels: 900 }] });
    await expect(
      service.createRequest("tg:42", { type: "shop", item: "privateLesson" }, now),
    ).rejects.toBeInstanceOf(BadRequestException);
    await service.createRequest("tg:42", { type: "shop", item: "liveFirst" }, now);
    await expect(
      service.createRequest("tg:42", { type: "shop", item: "voiceReply" }, now),
    ).rejects.toBeInstanceOf(BadRequestException);
    await service.handleAdminCommand(BigInt(1), "/ok 1", now);
    expect(members[0].pretzels).toBe(100);
  });

  it("lets only admins run commands", async () => {
    const { service, members } = build({ members: [olya], admins: "1, 2" });
    expect(await service.handleAdminCommand(BigInt(42), "/b @olya 100", now)).toBeNull();
    expect(await service.handleAdminCommand(BigInt(2), "/b @Olya 30 голосове", now)).toContain("+30");
    expect(members[0].pretzels).toBe(30);
  });

  it("marks Zoom visitors and makes the first visit the first ladder step", async () => {
    const { service, members } = build({ members: [olya, { id: "ivan", email: "i@x.de", telegramUserId: BigInt(7) }] });
    const reply = await service.handleAdminCommand(BigInt(1), "/zoom @olya 7 @nobody", now);
    expect(reply).toContain("Не знайшла: @nobody");
    expect(members[0]).toMatchObject({ ladderStep: 0, pretzels: 20 });
    await service.handleAdminCommand(BigInt(1), "/drabyna @olya 2", now);
    expect(members[0]).toMatchObject({ ladderStep: 2, pretzels: 55 });
  });

  it("rewards the friend and the one who invited exactly once", async () => {
    const friend = { id: "friend", email: "f@x.de", telegramUserId: BigInt(9), paidUntil: new Date("2027-02-13T10:00:00Z") };
    const { service, members, referrals } = build({ members: [olya, friend] });
    referrals.push({ telegramUserId: BigInt(9), referrerId: "olya" });

    await service.settleReferral("friend", BigInt(9), now);
    await service.settleReferral("friend", BigInt(9), now);

    expect(members[0].pretzels).toBe(300);
    expect(members[1].paidUntil.toISOString()).toBe("2027-02-20T10:00:00.000Z");
    expect(members[1].referredById).toBe("olya");
  });

  it("opens level gifts only on reached levels", async () => {
    const { service } = build({
      members: [olya],
      payments: [{ memberId: "olya", status: "paid", plan: "quarter" }],
    });
    await expect(service.createRequest("tg:42", { type: "reward", item: "4" }, now)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(service.createRequest("tg:42", { type: "reward", item: "3" }, now)).resolves.toEqual({ number: 1 });
  });

  it("gives the level 1 gift right away: Büroschka stickers and emoji, no request for Anna", async () => {
    const { service, telegram } = build({
      members: [olya],
      payments: [{ memberId: "olya", status: "paid", plan: "month" }],
    });
    await service.createRequest("tg:42", { type: "reward", item: "1" }, now);
    const texts = telegram.sendMessage.mock.calls.map(([id, text]: any) => [id, text]);
    expect(texts).toHaveLength(1);
    expect(texts[0][0]).toBe(BigInt(42));
    expect(texts[0][1]).toContain("addstickers/BuroschkaStickers");
    expect(texts[0][1]).toContain("addemoji/BuroschkaEmoji");
    await expect(service.createRequest("tg:42", { type: "reward", item: "1" }, now)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});
