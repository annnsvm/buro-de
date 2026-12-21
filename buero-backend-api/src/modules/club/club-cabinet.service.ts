import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma, type ClubMember } from "../../generated/prisma/client";
import { PrismaService } from "src/prisma/prisma.service";
import { PLAN_MONTHS, type ClubPlan } from "./club-pricing";
import {
  LADDER_REWARDS,
  LADDER_TOP,
  LEVELS,
  PRETZELS,
  REFERRAL_FRIEND_DAYS,
  SEASON_PASS,
  SETTING_KEYS,
  SHOP_EXPENSIVE_FROM,
  SHOP_ITEMS,
  currentSeason,
  levelForMonths,
} from "./club-rewards";
import { ADMIN_HELP } from "./club-help";
import { TelegramService, type InlineButton } from "./telegram.service";

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

/** Дата за Берліном у вигляді 2027-01-11: межа доби для голосових і тижня для місії. */
const berlinDay = (date: Date): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(date);

/** Понеділок поточного тижня за Берліном: місія тижня одна на тиждень. */
/** Стан місії тижня за заявками цього тижня: жива заявка важливіша за відхилену. */
export const missionStatus = (
  rows: { status: string }[],
): "none" | "pending" | "done" | "rejected" => {
  if (rows.some((r) => r.status === "done")) return "done";
  if (rows.some((r) => r.status === "pending")) return "pending";
  if (rows.some((r) => r.status === "rejected")) return "rejected";
  return "none";
};

export const missionWeekKey = (now: Date): string => {
  const day = new Date(`${berlinDay(now)}T12:00:00Z`);
  const shift = (day.getUTCDay() + 6) % 7;
  return `mission-${berlinDay(new Date(day.getTime() - shift * DAY_MS))}`;
};

const ROUTE_QUESTIONS = ["time_in_de", "can_do", "need", "minutes", "hardest"] as const;
const LOOKING_FOR = ["tandem", "job", "friends"] as const;
const GERMAN_LEVELS = ["A0", "A1", "A2", "B1", "B2+"] as const;

const clean = (value: unknown, max: number): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.replace(/\s+/g, " ").trim().slice(0, max);
  return trimmed || null;
};

export type CabinetProfileInput = {
  display_name?: unknown;
  city?: unknown;
  profession?: unknown;
  german_level?: unknown;
  looking_for?: unknown;
  about?: unknown;
  show_in_directory?: unknown;
};

/**
 * Кабінет v3: брецелі, драбина, рівні, магазин, місія тижня, тест-маршрут, «Хто є хто».
 *
 * Усе, що людина робить у кабінеті, підписане Telegram (initData), тож логіна немає.
 * Усе, що дає реальні речі (брецелі за місію, обмін у магазині, подарунок рівня), йде
 * заявкою: Аня або Міша підтверджують її в боті командою /ok номер.
 */
@Injectable()
export class ClubCabinetService {
  private readonly logger = new Logger(ClubCabinetService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly telegram: TelegramService,
  ) {}

  // ---------------------------------------------------------------- хто це

  private async memberFromInitData(initData: string): Promise<ClubMember> {
    const user = this.telegram.verifyWebApp(initData);
    if (!user) throw new UnauthorizedException("Invalid Telegram data");
    const member = await this.prisma.clubMember.findUnique({
      where: { telegramUserId: BigInt(user.id) },
    });
    if (!member) throw new NotFoundException("Not a club member");
    return member;
  }

  private isActive(member: { paidUntil: Date | null }, now: Date): boolean {
    return Boolean(member.paidUntil && member.paidUntil.getTime() > now.getTime());
  }

  /** Скільки місяців людина оплатила за весь час: від цього залежить рівень. */
  /** Оплачені місяці. Якщо прогрес згорів (30 днів без продовження), рахуємо лише нові оплати. */
  async paidMonths(memberId: string): Promise<number> {
    const member = await this.prisma.clubMember.findUnique({
      where: { id: memberId },
      select: { progressResetAt: true },
    });
    const payments = await this.prisma.clubPayment.findMany({
      where: {
        memberId,
        status: "paid",
        ...(member?.progressResetAt ? { periodStart: { gte: member.progressResetAt } } : {}),
      },
      select: { plan: true },
    });
    return payments.reduce((sum, p) => sum + (PLAN_MONTHS[p.plan as ClubPlan] ?? 1), 0);
  }

  adminIds(): string[] {
    return (this.config.get<string>("TELEGRAM_ADMIN_IDS") ?? "")
      .split(/[\s,]+/)
      .map((id) => id.trim())
      .filter(Boolean);
  }

  isAdmin(userId: bigint | number): boolean {
    return this.adminIds().includes(String(userId));
  }

  async notifyAdmins(text: string, buttons?: InlineButton[]): Promise<void> {
    for (const id of this.adminIds()) {
      await this.telegram.sendMessage(id, text, buttons);
    }
  }

  /**
   * Кнопки під заявкою. Посилання «/ni 1» у тексті Telegram надсилає як голе «/ni», без
   * номера, тож рішення приймаємо кнопками.
   */
  private requestButtons(number: number, okText: string, withReject = true): InlineButton[] {
    return [
      { text: okText, callback_data: `req:ok:${number}` },
      ...(withReject ? [{ text: "❌ Відхилити", callback_data: `req:ni:${number}` }] : []),
    ];
  }

  /** Натиснули кнопку під заявкою. Відповідь (текст) бот показує адміну. */
  async handleRequestCallback(
    userId: bigint,
    data: string,
    now = new Date(),
  ): Promise<string | null> {
    const [kind, action, number] = data.split(":");
    if (kind !== "req" || !["ok", "ni"].includes(action) || !/^\d+$/.test(number ?? "")) return null;
    return this.handleAdminCommand(userId, `/${action} ${number}`, now);
  }

  async getSetting(key: string): Promise<string | null> {
    const row = await this.prisma.clubSetting.findUnique({ where: { key } });
    return row?.value ?? null;
  }

  setSetting(key: string, value: string) {
    return this.prisma.clubSetting.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    });
  }

  /** Нарахувати або списати брецелі одним рухом: баланс і рядок історії разом. */
  async award(memberId: string, amount: number, kind: string, reason: string) {
    const [member] = await this.prisma.$transaction([
      this.prisma.clubMember.update({
        where: { id: memberId },
        data: { pretzels: { increment: amount } },
      }),
      this.prisma.clubPretzelLog.create({ data: { memberId, amount, kind, reason } }),
    ]);
    return member;
  }

  // ---------------------------------------------------------------- кабінет

  async getCabinet(initData: string, now = new Date()) {
    const member = await this.memberFromInitData(initData);
    const season = currentSeason(now);
    const seasonStart = new Date(season.start);
    const weekKey = missionWeekKey(now);

    const [months, history, requests, missionText, nextMeeting, recordings, seasonLogs, rating] =
      await Promise.all([
        this.paidMonths(member.id),
        this.prisma.clubPretzelLog.findMany({
          where: { memberId: member.id },
          orderBy: { createdAt: "desc" },
          take: 20,
        }),
        this.prisma.clubRequest.findMany({
          where: { memberId: member.id },
          orderBy: { createdAt: "desc" },
          take: 30,
        }),
        this.getSetting(SETTING_KEYS.mission),
        this.getSetting(SETTING_KEYS.nextMeeting),
        Promise.all([1, 2, 3, 4].map((week) => this.getSetting(SETTING_KEYS.recording(week)))),
        this.prisma.clubPretzelLog.groupBy({
          by: ["kind"],
          where: {
            memberId: member.id,
            createdAt: { gte: seasonStart, lt: new Date(season.end) },
            kind: { in: ["zoom", "mission", "voice"] },
          },
          _count: { _all: true },
        }),
        this.weeklyRating(member.id, now),
      ]);

    const seasonCount = (kind: string) =>
      seasonLogs.find((row) => row.kind === kind)?._count._all ?? 0;
    const seasonWeek =
      now.getTime() < seasonStart.getTime()
        ? 0
        : Math.min(5, Math.floor((now.getTime() - seasonStart.getTime()) / WEEK_MS) + 1);
    const level = levelForMonths(months);

    return {
      pretzels: member.pretzels,
      ladder_step: member.ladderStep,
      ladder_rewards: LADDER_REWARDS,
      level,
      level_key: LEVELS[level - 1].key,
      paid_months: months,
      levels: LEVELS.map((item) => ({
        level: item.level,
        key: item.key,
        secret: item.secret,
        open: item.level <= level,
        claimed: requests.some(
          (r) => r.type === "reward" && r.item === String(item.level) && r.status !== "rejected",
        ),
        /** Аня вже видала (або бот сам, рівень 1): у кабінеті «Отримано». */
        received: requests.some(
          (r) => r.type === "reward" && r.item === String(item.level) && r.status === "done",
        ),
      })),
      route_answers: (member.routeAnswers as Record<string, string> | null) ?? null,
      profile: {
        display_name: member.displayName,
        city: member.city,
        profession: member.profession,
        german_level: member.germanLevel,
        looking_for: member.lookingFor ? member.lookingFor.split(",") : [],
        about: member.about,
        show_in_directory: member.showInDirectory,
        filled: Boolean(member.profileFilledAt),
      },
      history: history.map((row) => ({
        amount: row.amount,
        kind: row.kind,
        reason: row.reason,
        at: row.createdAt.toISOString(),
      })),
      requests: requests.map((row) => ({
        number: row.number,
        type: row.type,
        item: row.item,
        cost: row.cost,
        status: row.status,
        at: row.createdAt.toISOString(),
      })),
      mission: {
        text: missionText,
        week_key: weekKey,
        sent: requests.some(
          (r) => r.type === "mission" && r.item === weekKey && r.status !== "rejected",
        ),
        /** Що з місією цього тижня: none, pending, done або rejected (тоді можна надіслати знову). */
        status: missionStatus(requests.filter((r) => r.type === "mission" && r.item === weekKey)),
        reward: PRETZELS.mission,
      },
      next_meeting_at: nextMeeting,
      recordings,
      season: {
        number: season.number,
        key: season.key,
        start: season.start,
        end: season.end,
        week: seasonWeek,
        pass: {
          zoom: { done: seasonCount("zoom"), need: SEASON_PASS.zoom },
          mission: { done: seasonCount("mission"), need: SEASON_PASS.mission },
          voice: { done: seasonCount("voice"), need: SEASON_PASS.voice },
        },
      },
      shop: SHOP_ITEMS.map((item) => ({ key: item.key, cost: item.cost })),
      referral_link: this.telegram.startLink(`ref_${member.id}`),
      rating,
    };
  }

  /** Топ-10 за брецелями за 7 днів. Хто не в каталозі, той «анонімно». */
  private async weeklyRating(meId: string, now: Date) {
    const since = new Date(now.getTime() - WEEK_MS);
    const rows = await this.prisma.clubPretzelLog.groupBy({
      by: ["memberId"],
      where: { createdAt: { gte: since }, amount: { gt: 0 } },
      _sum: { amount: true },
      orderBy: { _sum: { amount: "desc" } },
      take: 10,
    });
    if (!rows.length) return [];
    const members = await this.prisma.clubMember.findMany({
      where: { id: { in: rows.map((row) => row.memberId) } },
      select: { id: true, displayName: true, showInDirectory: true },
    });
    return rows.map((row, index) => {
      const m = members.find((item) => item.id === row.memberId);
      return {
        place: index + 1,
        name: m?.showInDirectory && m.displayName ? m.displayName : null,
        pretzels: row._sum.amount ?? 0,
        me: row.memberId === meId,
      };
    });
  }

  // ---------------------------------------------------------------- тест і анкета

  async saveRoute(initData: string, answers: unknown) {
    const member = await this.memberFromInitData(initData);
    if (!answers || typeof answers !== "object") throw new BadRequestException("answers");
    const source = answers as Record<string, unknown>;
    const saved: Record<string, string> = {};
    for (const key of ROUTE_QUESTIONS) {
      const value = clean(source[key], 40);
      if (!value) throw new BadRequestException(`Missing answer: ${key}`);
      saved[key] = value;
    }
    await this.prisma.clubMember.update({
      where: { id: member.id },
      data: { routeAnswers: saved as Prisma.InputJsonValue },
    });
    return { route_answers: saved };
  }

  async saveProfile(initData: string, input: CabinetProfileInput, now = new Date()) {
    const member = await this.memberFromInitData(initData);
    const looking = Array.isArray(input.looking_for)
      ? input.looking_for.filter((item): item is (typeof LOOKING_FOR)[number] =>
          (LOOKING_FOR as readonly string[]).includes(String(item)),
        )
      : [];
    const level = clean(input.german_level, 5);
    await this.prisma.clubMember.update({
      where: { id: member.id },
      data: {
        displayName: clean(input.display_name, 40),
        city: clean(input.city, 40),
        profession: clean(input.profession, 60),
        germanLevel: level && (GERMAN_LEVELS as readonly string[]).includes(level) ? level : null,
        lookingFor: looking.length ? looking.join(",") : null,
        about: clean(input.about, 160),
        showInDirectory: input.show_in_directory === true,
        profileFilledAt: member.profileFilledAt ?? now,
      },
    });
    return { ok: true };
  }

  /** «Хто є хто»: лише ті, хто сам увімкнув показ, і з активним доступом. */
  async directory(initData: string, now = new Date()) {
    await this.memberFromInitData(initData);
    const members = await this.prisma.clubMember.findMany({
      where: { showInDirectory: true, paidUntil: { gt: now } },
      orderBy: { profileFilledAt: "desc" },
      take: 300,
    });
    const months = await Promise.all(members.map((m) => this.paidMonths(m.id)));
    return members.map((m, index) => ({
      id: m.id,
      name: m.displayName ?? "Учасник клубу",
      city: m.city,
      profession: m.profession,
      german_level: m.germanLevel,
      looking_for: m.lookingFor ? m.lookingFor.split(",") : [],
      about: m.about,
      level_key: LEVELS[levelForMonths(months[index]) - 1].key,
      username: m.telegramUsername,
    }));
  }

  // ---------------------------------------------------------------- заявки

  async createRequest(
    initData: string,
    input: { type?: unknown; item?: unknown; text?: unknown },
    now = new Date(),
  ) {
    const member = await this.memberFromInitData(initData);
    if (!this.isActive(member, now)) throw new BadRequestException("Access is not active");
    const type = String(input.type ?? "");
    const text = clean(input.text, 600);
    const who = member.displayName ?? (member.telegramUsername ? `@${member.telegramUsername}` : member.email);

    if (type === "mission") {
      const item = missionWeekKey(now);
      const existing = await this.prisma.clubRequest.findFirst({
        where: { memberId: member.id, type, item, status: { not: "rejected" } },
      });
      if (existing) throw new ConflictException("Mission already sent this week");
      if (!text) throw new BadRequestException("Tell how it went");
      const request = await this.prisma.clubRequest.create({
        data: { memberId: member.id, type, item, cost: PRETZELS.mission, text },
      });
      await this.notifyAdmins(
        `⭐ Місія від ${who} (заявка ${request.number})\n\n«${text}»\n\nВідхилити з причиною: /ni ${request.number} і текст причини`,
        this.requestButtons(request.number, "✅ Зарахувати"),
      );
      return { number: request.number };
    }

    if (type === "shop") {
      const item = SHOP_ITEMS.find((entry) => entry.key === input.item);
      if (!item) throw new BadRequestException("Unknown item");
      const reserved = await this.reservedPretzels(member.id);
      if (member.pretzels - reserved < item.cost) {
        throw new BadRequestException("Not enough pretzels");
      }
      if (item.cost >= SHOP_EXPENSIVE_FROM) {
        const recent = await this.prisma.clubRequest.findFirst({
          where: {
            memberId: member.id,
            type: "shop",
            cost: { gte: SHOP_EXPENSIVE_FROM },
            status: { not: "rejected" },
            createdAt: { gte: new Date(now.getTime() - 30 * DAY_MS) },
          },
        });
        if (recent) throw new ConflictException("One expensive item a month");
      }
      const request = await this.prisma.clubRequest.create({
        data: { memberId: member.id, type, item: item.key, cost: item.cost, text },
      });
      await this.notifyAdmins(
        `🥨 Обмін від ${who}: ${item.key} за ${item.cost} брецелів (заявка ${request.number})${text ? `\n\n«${text}»` : ""}`,
        this.requestButtons(request.number, "✅ Видала"),
      );
      return { number: request.number };
    }

    if (type === "reward") {
      const level = Number(input.item);
      const months = await this.paidMonths(member.id);
      const target = LEVELS.find((entry) => entry.level === level);
      if (!target || target.secret || level > levelForMonths(months)) {
        throw new BadRequestException("Level is not open");
      }
      const existing = await this.prisma.clubRequest.findFirst({
        where: { memberId: member.id, type, item: String(level), status: { not: "rejected" } },
      });
      if (existing) throw new ConflictException("Already claimed");

      /** Подарунок рівня 1 бот видає сам, одразу: стікери та емодзі Бюрошки. */
      if (level === 1) {
        const request = await this.prisma.clubRequest.create({
          data: { memberId: member.id, type, item: "1", text, status: "done", doneAt: now },
        });
        await this.sendLevelOneGift(member);
        return { number: request.number };
      }

      const request = await this.prisma.clubRequest.create({
        data: { memberId: member.id, type, item: String(level), text },
      });
      await this.notifyAdmins(
        `🎁 ${who} забирає подарунок рівня ${level} ${target.key} (заявка ${request.number})`,
        this.requestButtons(request.number, "✅ Видала", false),
      );
      return { number: request.number };
    }

    throw new BadRequestException("Unknown request type");
  }

  /** Рівень 1: стікери та емодзі Бюрошки. Шпаргалки й так лежать у бібліотеці, їх тут не даємо. */
  private async sendLevelOneGift(member: ClubMember): Promise<void> {
    if (!member.telegramUserId) return;
    await this.telegram.sendMessage(
      member.telegramUserId,
      "🎁 Подарунок рівня Neuling твій: Бюрошка тепер живе і в твоєму Telegram)\n\nСтікери: https://t.me/addstickers/BuroschkaStickers\nЕмодзі: https://t.me/addemoji/BuroschkaEmoji\n\nНатисни посилання і «Додати». Кидай Бюрошку в коментарі клубу, він це любить",
    );
  }

  /** Брецелі, вже «заброньовані» заявками в магазині, які ще чекають Аню. */
  private async reservedPretzels(memberId: string): Promise<number> {
    const pending = await this.prisma.clubRequest.aggregate({
      where: { memberId, type: "shop", status: "pending" },
      _sum: { cost: true },
    });
    return pending._sum.cost ?? 0;
  }

  // ---------------------------------------------------------------- бот: голосові й запрошення

  /** Голосове чи кружочок у коментарях каналу: 🥨 5 раз на добу, 7 днів поспіль ще 🥨 50. */
  async onGroupVoice(userId: bigint, now = new Date()): Promise<void> {
    const member = await this.prisma.clubMember.findUnique({ where: { telegramUserId: userId } });
    if (!member || !this.isActive(member, now)) return;

    const today = berlinDay(now);
    const recent = await this.prisma.clubPretzelLog.findMany({
      where: {
        memberId: member.id,
        kind: { in: ["voice", "streak"] },
        createdAt: { gte: new Date(now.getTime() - 8 * DAY_MS) },
      },
      select: { kind: true, createdAt: true },
    });
    const voiceDays = new Set(
      recent.filter((row) => row.kind === "voice").map((row) => berlinDay(row.createdAt)),
    );
    if (voiceDays.has(today)) return;

    await this.award(member.id, PRETZELS.voice, "voice", "Голосове в коментарях");
    voiceDays.add(today);

    const streak = Array.from({ length: 7 }, (_, i) => berlinDay(new Date(now.getTime() - i * DAY_MS)));
    const hadStreak = recent.some(
      (row) => row.kind === "streak" && row.createdAt.getTime() > now.getTime() - 7 * DAY_MS,
    );
    if (!hadStreak && streak.every((day) => voiceDays.has(day))) {
      await this.award(member.id, PRETZELS.streak7, "streak", "7 днів голосових поспіль");
      await this.telegram.sendMessage(
        userId,
        `7 днів поспіль голосові, це сильно🔥 Тримай ще ${PRETZELS.streak7} 🥨`,
      );
    }
  }

  /** Друг відкрив бота за посиланням ref_<id учасника>. Запам'ятовуємо до його оплати. */
  async rememberReferral(userId: bigint, referrerId: string): Promise<boolean> {
    const referrer = await this.prisma.clubMember.findUnique({ where: { id: referrerId } });
    if (!referrer || referrer.telegramUserId === userId) return false;
    const already = await this.prisma.clubMember.findUnique({ where: { telegramUserId: userId } });
    if (already) return false;
    await this.prisma.clubReferral.upsert({
      where: { telegramUserId: userId },
      create: { telegramUserId: userId, referrerId },
      update: { referrerId },
    });
    return true;
  }

  /**
   * Людина з оплатою прив'язала Telegram. Якщо її запросили: другу +7 днів,
   * тому, хто запросив, 🥨 300. Рівно один раз на людину.
   */
  async settleReferral(memberId: string, userId: bigint, now = new Date()): Promise<void> {
    const referral = await this.prisma.clubReferral.findUnique({ where: { telegramUserId: userId } });
    if (!referral) return;
    const member = await this.prisma.clubMember.findUnique({ where: { id: memberId } });
    if (!member || member.referredById || referral.referrerId === member.id) return;
    if (!this.isActive(member, now)) return;

    await this.prisma.clubMember.update({
      where: { id: member.id },
      data: {
        referredById: referral.referrerId,
        paidUntil: new Date(member.paidUntil!.getTime() + REFERRAL_FRIEND_DAYS * DAY_MS),
      },
    });
    await this.prisma.clubReferral.delete({ where: { telegramUserId: userId } });
    const referrer = await this.award(
      referral.referrerId,
      PRETZELS.referral,
      "referral",
      "Друг прийшов у клуб",
    );
    await this.telegram.sendMessage(
      userId,
      `Тебе запросили друзі, тому тримай +${REFERRAL_FRIEND_DAYS} днів клубу в подарунок)`,
    );
    if (referrer.telegramUserId) {
      await this.telegram.sendMessage(
        referrer.telegramUserId,
        `Твій друг щойно прийшов у клуб! Тримай ${PRETZELS.referral} 🥨, дякуємо)`,
      );
    }
  }

  // ---------------------------------------------------------------- бот: команди Ані й Міші

  /** Знайти учасника за @username, Telegram id або поштою. */
  async findMember(who: string): Promise<ClubMember | null> {
    const value = who.trim();
    if (/^\d+$/.test(value)) {
      return this.prisma.clubMember.findUnique({ where: { telegramUserId: BigInt(value) } });
    }
    if (value.includes("@") && value.includes(".") && !value.startsWith("@")) {
      return this.prisma.clubMember.findUnique({ where: { email: value.toLowerCase() } });
    }
    return this.prisma.clubMember.findFirst({
      where: { telegramUsername: { equals: value.replace(/^@/, ""), mode: "insensitive" } },
    });
  }

  private async notifyMember(member: ClubMember, text: string) {
    if (member.telegramUserId) await this.telegram.sendMessage(member.telegramUserId, text);
  }

  /** Повертає текст відповіді адміну або null, якщо це не команда адміна. */
  async handleAdminCommand(userId: bigint, text: string, now = new Date()): Promise<string | null> {
    if (!this.isAdmin(userId)) return null;
    const [rawCommand, ...rest] = text.trim().split(/\s+/);
    const command = rawCommand.toLowerCase().replace(/@.*$/, "");
    const args = rest;

    switch (command) {
      case "/help":
      case "/admin":
        return ADMIN_HELP;

      case "/b": {
        const [who, amountRaw, ...reason] = args;
        const amount = Number(amountRaw);
        if (!who || !Number.isInteger(amount) || amount === 0) return "Формат: /b @username 20 за що";
        const member = await this.findMember(who);
        if (!member) return `Не знайшла ${who}`;
        const why = reason.join(" ") || (amount > 0 ? "Від Ані" : "Списання");
        const updated = await this.award(member.id, amount, amount > 0 ? "manual" : "spend", why);
        if (amount > 0) await this.notifyMember(member, `+${amount} 🥨 ${why}`);
        return `${who}: ${amount > 0 ? "+" : ""}${amount} 🥨, тепер ${updated.pretzels}`;
      }

      case "/zoom":
      case "/rol": {
        if (!args.length) {
          return command === "/zoom"
            ? "Формат: /zoom @olya @misha 12345 (хто був на зустрічі)"
            : "Формат: /rol @olya Помилка тижня";
        }
        const people = command === "/zoom" ? args : [args[0]];
        const why = command === "/zoom" ? "Був(ла) на Zoom" : args.slice(1).join(" ") || "Роль на зустрічі";
        const amount = command === "/zoom" ? PRETZELS.zoom : PRETZELS.role;
        const kind = command === "/zoom" ? "zoom" : "role";
        const done: string[] = [];
        const missed: string[] = [];
        for (const who of people) {
          const member = await this.findMember(who);
          if (!member) {
            missed.push(who);
            continue;
          }
          await this.award(member.id, amount, kind, why);
          let extra = 0;
          /** Перша зустріч = перша ступінь драбини «Слухач». */
          if (kind === "zoom" && member.ladderStep < 0) {
            extra = ladderReward(-1, 0);
            await this.prisma.clubMember.update({ where: { id: member.id }, data: { ladderStep: 0 } });
            await this.award(member.id, extra, "ladder", "Драбина: Слухач");
          }
          await this.notifyMember(member, `+${amount + extra} 🥨 ${why}`);
          done.push(who);
        }
        return `Нараховано ${amount} 🥨: ${done.join(", ") || "нікому"}${missed.length ? `\nНе знайшла: ${missed.join(", ")}` : ""}`;
      }

      case "/drabyna": {
        const [who, stepRaw] = args;
        const step = Number(stepRaw);
        if (!who || !Number.isInteger(step) || step < 0 || step > LADDER_TOP) {
          return `Формат: /drabyna @olya 3 (ступінь 0…${LADDER_TOP})`;
        }
        const member = await this.findMember(who);
        if (!member) return `Не знайшла ${who}`;
        if (step <= member.ladderStep) return `${who} уже на ступені ${member.ladderStep}`;
        const reward = ladderReward(member.ladderStep, step);
        await this.prisma.clubMember.update({ where: { id: member.id }, data: { ladderStep: step } });
        if (reward > 0) await this.award(member.id, reward, "ladder", `Драбина: ступінь ${step}`);
        await this.notifyMember(member, `Нова ступінь драбини сміливості: ${step}! +${reward} 🥨`);
        return `${who}: ступінь ${step}, +${reward} 🥨`;
      }

      case "/ok":
      case "/ni": {
        let number = Number(args[0]);
        if (!args[0] || !Number.isInteger(number)) {
          /** Без номера: якщо заявка чекає одна, беремо її; інакше показуємо список. */
          const pending = await this.prisma.clubRequest.findMany({
            where: { status: "pending" },
            orderBy: { number: "asc" },
            take: 2,
          });
          if (pending.length !== 1) {
            return pending.length
              ? `Заявок кілька, напиши з номером: ${command} 12. Усі заявки: /zayavky`
              : "Нових заявок немає)";
          }
          number = pending[0].number;
        }
        const request = await this.prisma.clubRequest.findUnique({
          where: { number },
          include: { member: true },
        });
        if (!request) return `Немає заявки ${number}`;
        if (request.status !== "pending") return `Заявка ${number} уже ${request.status}`;
        if (command === "/ni") {
          await this.prisma.clubRequest.update({
            where: { id: request.id },
            data: { status: "rejected", doneAt: now },
          });
          const why = args.slice(1).join(" ");
          await this.notifyMember(
            request.member,
            request.type === "mission"
              ? `Місію поки не зарахували${why ? `: ${why}` : ""}. Спробуй ще раз і надішли новий звіт у кабінеті, кнопка вже знову там)`
              : `Заявку ${number} поки не прийняли${why ? `: ${why}` : ""}. Якщо є питання, напиши Ані)`,
          );
          return `Заявку ${number} відхилено`;
        }
        if (request.type === "shop" && request.member.pretzels < request.cost) {
          return `У ${request.member.displayName ?? request.member.email} вже не вистачає брецелів`;
        }
        await this.prisma.clubRequest.update({
          where: { id: request.id },
          data: { status: "done", doneAt: now },
        });
        if (request.type === "mission") {
          await this.award(request.memberId, request.cost, "mission", "Місія тижня");
          await this.notifyMember(request.member, `Місію зараховано, ти молодець! +${request.cost} 🥨`);
        } else if (request.type === "shop") {
          await this.award(request.memberId, -request.cost, "shop", `Магазин: ${request.item}`);
          await this.notifyMember(request.member, `Обмін ${number} готовий, Аня скоро напише)`);
        } else {
          await this.notifyMember(
            request.member,
            `🎁 Подарунок рівня ${request.item} твій! Аня надішле його тобі сюди особисто, якщо ще не надіслала)`,
          );
        }
        return `Заявку ${number} виконано`;
      }

      case "/zayavky": {
        const pending = await this.prisma.clubRequest.findMany({
          where: { status: "pending" },
          include: { member: true },
          orderBy: { number: "asc" },
          take: 30,
        });
        if (!pending.length) return "Нових заявок немає)";
        return pending
          .map(
            (r) =>
              `${r.number}. ${r.type} ${r.item}${r.cost ? ` (${r.cost} 🥨)` : ""}: ${r.member.displayName ?? r.member.email}`,
          )
          .join("\n");
      }

      case "/misiya": {
        const value = text.trim().slice(rawCommand.length).trim();
        if (!value) return "Формат: /misiya текст місії тижня (з нового рядка можна)";
        await this.setSetting(SETTING_KEYS.mission, value.slice(0, 1200));
        return "Місію тижня оновлено в кабінеті";
      }

      case "/zustrich": {
        const [date, time] = args;
        const parsed = date && time ? berlinToUtc(date, time) : null;
        if (!parsed) return "Формат: /zustrich 2027-01-10 18:00 (час за Берліном)";
        await this.setSetting(SETTING_KEYS.nextMeeting, parsed.toISOString());
        return `Найближча зустріч: ${date} ${time} за Берліном`;
      }

      case "/zapys": {
        const [weekRaw, url] = args;
        const week = Number(weekRaw);
        if (!Number.isInteger(week) || week < 1 || week > 5 || !url?.startsWith("https://")) {
          return "Формат: /zapys 2 https://… (тиждень 1…5 і посилання на запис)";
        }
        await this.setSetting(SETTING_KEYS.recording(week), url);
        return `Запис тижня ${week} додано в кабінет`;
      }

      default:
        return null;
    }
  }
}

/** Брецелі за нові ступені драбини: від тієї, що була (не включно), до нової. */
export const ladderReward = (from: number, to: number): number =>
  LADDER_REWARDS.slice(from + 1, to + 1).reduce((sum, value) => sum + value, 0);

/** «2027-01-10» + «18:00» за Берліном у UTC (з урахуванням літнього часу). */
export function berlinToUtc(date: string, time: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{1,2}:\d{2}$/.test(time)) return null;
  const guess = new Date(`${date}T${time.padStart(5, "0")}:00Z`);
  if (Number.isNaN(guess.getTime())) return null;
  const berlin = new Date(guess.toLocaleString("en-US", { timeZone: "Europe/Berlin" }));
  const utc = new Date(guess.toLocaleString("en-US", { timeZone: "UTC" }));
  return new Date(guess.getTime() - (berlin.getTime() - utc.getTime()));
}

export { ADMIN_HELP } from "./club-help";
