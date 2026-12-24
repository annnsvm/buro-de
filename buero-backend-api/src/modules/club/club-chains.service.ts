import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { type ClubMember } from "../../generated/prisma/client";
import { PrismaService } from "src/prisma/prisma.service";
import { MailerService } from "../mail/mailer.service";
import { ClubCabinetService } from "./club-cabinet.service";
import {
  CHAIN_MESSAGES,
  type Rehearsal,
} from "./club-chains.messages";
import { broadcastsFrom, rehearsalsFrom } from "./club-dates";
import { FOUNDER_DEADLINE } from "./club-pricing";
import { SEASONS, SEASON_PASS, SETTING_KEYS } from "./club-rewards";
import { TelegramService } from "./telegram.service";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Через скільки днів без продовження згорають рівень і брецелі. */
export const PROGRESS_KEEP_DAYS = 30;

/** Ключ налаштування з посиланням Zoom на репетицію. */
const REP_ZOOM_KEY = "rep_zoom_url";

/** Година за Берліном (0-23). Особисті повідомлення шлемо лише вдень. */
export const berlinHour = (date: Date): number =>
  Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Berlin",
      hour: "2-digit",
      hour12: false,
    }).format(date),
  ) % 24;

const isDaytime = (now: Date) => {
  const hour = berlinHour(now);
  return hour >= 9 && hour < 21;
};

const berlinDate = (date: Date): string =>
  new Intl.DateTimeFormat("uk-UA", {
    timeZone: "Europe/Berlin",
    day: "numeric",
    month: "long",
  }).format(date);

const berlinMeeting = (date: Date): string =>
  new Intl.DateTimeFormat("uk-UA", {
    timeZone: "Europe/Berlin",
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date) + " за Берліном";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type ChainsResult = {
  rehearsal: number;
  broadcast: number;
  onboard: number;
  renew: number;
  season: number;
};

/**
 * Ланцюжки бота з плану клубу v3: відкрита репетиція (?start=rep), онбординг 7 днів після
 * вступу, продовження й повернення, сезонний пропуск, запрошення друзів.
 *
 * Кожен крок записуємо в club_bot_steps з унікальним ключем, тож запуск щогодини нічого не
 * дублює. Особисті повідомлення йдуть з 9:00 до 21:00 за Берліном.
 */
@Injectable()
export class ClubChainsService {
  private readonly logger = new Logger(ClubChainsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly telegram: TelegramService,
    private readonly mailer: MailerService,
    private readonly cabinet: ClubCabinetService,
    private readonly config: ConfigService,
  ) {}

  /** Репетиції й розсилки беремо зі змінних Render щоразу: дати можна посунути без релізу. */
  private rehearsals(): Rehearsal[] {
    return rehearsalsFrom(this.config);
  }

  private clubUrl(): string {
    return `${this.mailer.getSiteUrl().replace(/\/$/, "")}/club`;
  }

  private renewUrl(): string {
    return `${this.clubUrl()}?renew=1`;
  }

  /** Записати крок. False - його вже надсилали (або паралельний запуск встиг першим). */
  private async claimStep(userId: bigint, chain: string, key: string): Promise<boolean> {
    try {
      await this.prisma.clubBotStep.create({ data: { telegramUserId: userId, chain, key } });
      return true;
    } catch (error) {
      if ((error as { code?: string })?.code === "P2002") return false;
      throw error;
    }
  }

  private async hasStep(userId: bigint, chain: string, key: string): Promise<boolean> {
    const row = await this.prisma.clubBotStep.findUnique({
      where: { telegramUserId_chain_key: { telegramUserId: userId, chain, key } },
    });
    return Boolean(row);
  }

  private async isActiveMember(userId: bigint, now: Date): Promise<boolean> {
    const member = await this.prisma.clubMember.findUnique({ where: { telegramUserId: userId } });
    return Boolean(member?.paidUntil && member.paidUntil.getTime() > now.getTime());
  }

  // ---------------------------------------------------------------- B. репетиція

  /** Найближча репетиція, на яку ще можна прийти (до кінця 45 хвилин). */
  rehearsalFor(now: Date): Rehearsal | null {
    return (
      this.rehearsals().find((rehearsal) => new Date(rehearsal.at).getTime() + 45 * MINUTE_MS > now.getTime()) ??
      null
    );
  }

  /** /start rep: людина записалась на відкриту репетицію з Instagram чи каналу. */
  async signUpForRehearsal(
    from: { id: number; username?: string; first_name?: string },
    now = new Date(),
  ): Promise<void> {
    const userId = BigInt(from.id);
    const rehearsal = this.rehearsalFor(now);
    await this.prisma.clubLead.upsert({
      where: { telegramUserId: userId },
      create: {
        telegramUserId: userId,
        username: from.username ?? null,
        firstName: from.first_name ?? null,
        source: "rep",
        rehearsal: rehearsal?.key ?? null,
      },
      update: {
        username: from.username ?? null,
        firstName: from.first_name ?? null,
        ...(rehearsal ? { rehearsal: rehearsal.key } : {}),
      },
    });
    await this.telegram.sendMessage(userId, CHAIN_MESSAGES.repSigned(rehearsal));
    const siteUrl = this.mailer.getSiteUrl().replace(/\/$/, "");
    await this.telegram.sendDocument(
      userId,
      `${siteUrl}/downloads/club/dzvinok-u-praxis.pdf`,
      CHAIN_MESSAGES.repGiftCaption,
    );
  }

  private async runRehearsals(now: Date): Promise<number> {
    let sent = 0;
    const zoomUrl = await this.cabinet.getSetting(REP_ZOOM_KEY);
    for (const rehearsal of this.rehearsals()) {
      const at = new Date(rehearsal.at).getTime();
      const t = now.getTime();
      if (t < at - DAY_MS || t > at + 2 * DAY_MS) continue;

      /** За 3 години без посилання Zoom - нагадати Ані один раз. */
      if (!zoomUrl && t >= at - 3 * HOUR_MS && t < at) {
        const warned = await this.cabinet.getSetting(`rep_warned_${rehearsal.key}`);
        if (!warned) {
          await this.cabinet.setSetting(`rep_warned_${rehearsal.key}`, now.toISOString());
          await this.cabinet.notifyAdmins(
            `Через 3 години відкрита репетиція, а посилання Zoom ще немає. Надішли: /repzoom https://…`,
          );
        }
      }

      const leads = await this.prisma.clubLead.findMany({ where: { rehearsal: rehearsal.key } });
      const anyMarked = leads.some((lead) => lead.attendedAt);

      for (const lead of leads) {
        const id = lead.telegramUserId;
        if (t >= at - DAY_MS && t < at - HOUR_MS && lead.createdAt.getTime() < at - 20 * HOUR_MS) {
          if (await this.claimStep(id, "rep", `${rehearsal.key}-day`)) {
            await this.telegram.sendMessage(id, CHAIN_MESSAGES.repDayBefore());
            sent++;
          }
        }
        if (zoomUrl && t >= at - HOUR_MS && t < at + 30 * MINUTE_MS) {
          if (await this.claimStep(id, "rep", `${rehearsal.key}-hour`)) {
            await this.telegram.sendMessage(id, CHAIN_MESSAGES.repHourBefore(zoomUrl));
            sent++;
          }
        }
        if (t >= at + 2 * HOUR_MS && isDaytime(now)) {
          if (await this.isActiveMember(id, now)) continue;
          if (await this.claimStep(id, "rep", `${rehearsal.key}-after`)) {
            const text = !anyMarked
              ? CHAIN_MESSAGES.repAfterAll(rehearsal, this.clubUrl())
              : lead.attendedAt
                ? CHAIN_MESSAGES.repThanks(rehearsal, this.clubUrl())
                : CHAIN_MESSAGES.repMissed(rehearsal, this.clubUrl());
            await this.telegram.sendMessage(id, text);
            sent++;
            await pause(40);
          }
        }
      }
    }
    return sent;
  }

  /** Розсилки відкриття й закриття набору: всім з репетиції, хто ще не в клубі. */
  private async runBroadcasts(now: Date): Promise<number> {
    let sent = 0;
    for (const broadcast of broadcastsFrom(this.config, FOUNDER_DEADLINE)) {
      const at = new Date(broadcast.at).getTime();
      if (now.getTime() < at || now.getTime() > at + 20 * HOUR_MS) continue;
      const leads = await this.prisma.clubLead.findMany({
        where: { createdAt: { lt: new Date(at) } },
      });
      for (const lead of leads) {
        if (await this.isActiveMember(lead.telegramUserId, now)) continue;
        if (await this.claimStep(lead.telegramUserId, "broadcast", broadcast.key)) {
          await this.telegram.sendMessage(lead.telegramUserId, broadcast.text(this.clubUrl()));
          sent++;
          await pause(40);
        }
      }
    }
    return sent;
  }

  /** /repbuly @olya 12345: хто був на останній репетиції. */
  async markRehearsalAttended(who: string[], now: Date): Promise<string> {
    const rehearsal = [...this.rehearsals()]
      .reverse()
      .find((entry) => new Date(entry.at).getTime() - 2 * HOUR_MS <= now.getTime());
    if (!rehearsal) return "Репетицій ще не було";
    const done: string[] = [];
    const missed: string[] = [];
    for (const raw of who) {
      const handle = raw.replace(/^@/, "");
      const lead = /^\d+$/.test(handle)
        ? await this.prisma.clubLead.findUnique({ where: { telegramUserId: BigInt(handle) } })
        : await this.prisma.clubLead.findFirst({
            where: { username: { equals: handle, mode: "insensitive" } },
          });
      if (!lead) {
        missed.push(raw);
        continue;
      }
      await this.prisma.clubLead.update({
        where: { telegramUserId: lead.telegramUserId },
        data: { attendedAt: now, rehearsal: rehearsal.key },
      });
      done.push(raw);
    }
    return `Позначила на репетиції ${rehearsal.key}: ${done.join(", ") || "нікого"}${missed.length ? `\nНе знайшла серед записаних: ${missed.join(", ")}` : ""}`;
  }

  async rehearsalStats(): Promise<string> {
    const lines: string[] = [];
    for (const rehearsal of this.rehearsals()) {
      const total = await this.prisma.clubLead.count({ where: { rehearsal: rehearsal.key } });
      const came = await this.prisma.clubLead.count({
        where: { rehearsal: rehearsal.key, attendedAt: { not: null } },
      });
      lines.push(`${rehearsal.label}: записались ${total}, були ${came}`);
    }
    const zoom = await this.cabinet.getSetting(REP_ZOOM_KEY);
    lines.push(zoom ? `Zoom: ${zoom}` : "Zoom ще не задано: /repzoom https://…");
    return lines.join("\n");
  }

  // ---------------------------------------------------------------- D. онбординг

  /** Людину щойно впустили в канал: почати онбординг (один раз за все життя). */
  async startOnboarding(userId: bigint, now = new Date()): Promise<void> {
    const member = await this.prisma.clubMember.findUnique({ where: { telegramUserId: userId } });
    if (!member || member.onboardStartedAt) return;
    await this.prisma.clubMember.update({
      where: { id: member.id },
      data: { onboardStartedAt: now },
    });
    if (!(await this.claimStep(userId, "onboard", "d0"))) return;
    const app = this.telegram.appStartLink();
    await this.telegram.sendMessage(
      userId,
      CHAIN_MESSAGES.onboardStart(),
      app ? [{ text: CHAIN_MESSAGES.onboardButton, url: app }] : undefined,
    );
  }

  private async runOnboarding(now: Date): Promise<number> {
    if (!isDaytime(now)) return 0;
    let sent = 0;
    const members = await this.prisma.clubMember.findMany({
      where: {
        onboardStartedAt: { gte: new Date(now.getTime() - 9 * DAY_MS) },
        paidUntil: { gt: now },
        telegramUserId: { not: null },
      },
    });
    for (const member of members) {
      const userId = member.telegramUserId!;
      const start = member.onboardStartedAt!.getTime();
      const elapsed = now.getTime() - start;

      /** Анкета «Хто є хто» через 10 хвилин після вступу (на практиці - наступний запуск). */
      if (elapsed >= 10 * MINUTE_MS && !member.profileFilledAt) {
        if (await this.claimStep(userId, "onboard", "profile")) {
          const link = this.telegram.appStartLink("people");
          await this.telegram.sendMessage(
            userId,
            CHAIN_MESSAGES.onboardProfile(),
            link ? [{ text: CHAIN_MESSAGES.onboardProfileButton, url: link }] : undefined,
          );
          sent++;
          continue;
        }
      }

      /** День N. Якщо запуски пропустили кілька днів, шлемо лише останній належний. */
      const day = Math.min(7, Math.floor(elapsed / DAY_MS));
      if (day < 1) continue;
      if (await this.hasStep(userId, "onboard", `d${day}`)) continue;
      for (let earlier = 1; earlier < day; earlier++) {
        await this.claimStep(userId, "onboard", `d${earlier}`);
      }
      if (!(await this.claimStep(userId, "onboard", `d${day}`))) continue;
      const text = await this.onboardText(member, day);
      if (!text) continue;
      await this.telegram.sendMessage(userId, text);
      sent++;
    }
    return sent;
  }

  private async onboardText(member: ClubMember, day: number): Promise<string | null> {
    const build = CHAIN_MESSAGES.onboardDays[day];
    if (day === 5) {
      const meeting = await this.cabinet.getSetting(SETTING_KEYS.nextMeeting);
      const at = meeting ? new Date(meeting) : null;
      const label =
        at && at.getTime() > Date.now() ? berlinMeeting(at) : CHAIN_MESSAGES.defaultMeeting;
      return build(label);
    }
    if (day === 6) return build(this.telegram.startLink(`ref_${member.id}`) ?? this.clubUrl());
    /** Місії ще немає (сезон не почався): про неї не питаємо. */
    if (day === 3 && !(await this.cabinet.getSetting(SETTING_KEYS.mission))) return null;
    return build("");
  }

  // ---------------------------------------------------------------- F. повернення

  /**
   * Після кінця доступу: на 1-й день питання «чому?», на 25-й попередження, на 30-й
   * рівень і брецелі згорають. Нагадування до кінця (3 дні, 1 день) і саме «закінчився»
   * шле основна щоденна перевірка.
   */
  private async runAfterExpiry(now: Date): Promise<number> {
    let sent = 0;
    const since = new Date(now.getTime() - (PROGRESS_KEEP_DAYS + 5) * DAY_MS);
    const expired = await this.prisma.clubMember.findMany({
      where: { paidUntil: { lte: now, gt: since }, removedAt: { not: null } },
    });
    for (const member of expired) {
      const ended = member.paidUntil!;
      const period = ended.toISOString().slice(0, 10);
      const after = now.getTime() - ended.getTime();
      const userId = member.telegramUserId;

      if (after >= PROGRESS_KEEP_DAYS * DAY_MS) {
        if (!member.progressResetAt || member.progressResetAt.getTime() < ended.getTime()) {
          if (member.pretzels > 0) {
            await this.cabinet.award(member.id, -member.pretzels, "expire", "Згоріли: 30 днів без клубу");
          }
          await this.prisma.clubMember.update({
            where: { id: member.id },
            data: { progressResetAt: now },
          });
        }
        continue;
      }
      if (!userId || !isDaytime(now)) continue;

      if (after >= 25 * DAY_MS) {
        const months = await this.cabinet.paidMonths(member.id);
        if ((member.pretzels > 0 || months > 1) && (await this.claimStep(userId, "renew", `burn-${period}`))) {
          await this.telegram.sendMessage(userId, CHAIN_MESSAGES.burnWarning(this.renewUrl()));
          sent++;
        }
        continue;
      }

      if (after >= DAY_MS && after < 4 * DAY_MS && !member.churnReason) {
        if (await this.claimStep(userId, "renew", `why-${period}`)) {
          await this.telegram.sendMessage(
            userId,
            CHAIN_MESSAGES.whyQuestion(),
            CHAIN_MESSAGES.whyOptions.map((option) => ({
              text: option.text,
              callback_data: `why:${option.key}`,
            })),
          );
          sent++;
        }
      }
    }
    return sent;
  }

  /** Відповідь «пауза» на нагадування за день до кінця. True - це була вона. */
  async handlePause(userId: bigint, text: string, now: Date): Promise<boolean> {
    if (!/^пауза[.!)]*$/i.test(text.trim())) return false;
    const member = await this.prisma.clubMember.findUnique({ where: { telegramUserId: userId } });
    if (!member?.paidUntil) return false;
    const keepUntil = new Date(
      Math.max(member.paidUntil.getTime(), now.getTime()) + PROGRESS_KEEP_DAYS * DAY_MS,
    );
    await this.claimStep(userId, "renew", `pause-${member.paidUntil.toISOString().slice(0, 10)}`);
    await this.telegram.sendMessage(
      userId,
      CHAIN_MESSAGES.pauseAck(berlinDate(keepUntil), this.renewUrl()),
    );
    await this.cabinet.notifyAdmins(`⏸ ${this.who(member)} поставив(ла) клуб на паузу`);
    return true;
  }

  /** Кнопки опитування «Чому не продовжив(ла)?». */
  async handleCallback(query: {
    id: string;
    from: { id: number; username?: string };
    data?: string;
    message?: { message_id?: number; chat: { id: number } };
  }): Promise<void> {
    const [kind, key] = (query.data ?? "").split(":");
    if (kind !== "why") {
      await this.telegram.answerCallback(query.id);
      return;
    }
    const option = CHAIN_MESSAGES.whyOptions.find((entry) => entry.key === key);
    const userId = BigInt(query.from.id);
    const member = await this.prisma.clubMember.findUnique({ where: { telegramUserId: userId } });
    await this.telegram.answerCallback(query.id, option ? "Дякую)" : undefined);
    if (!option || !member) return;
    await this.prisma.clubMember.update({
      where: { id: member.id },
      data: { churnReason: option.key },
    });
    if (query.message?.message_id) {
      await this.telegram.clearButtons(query.message.chat.id, query.message.message_id);
    }
    await this.telegram.sendMessage(userId, CHAIN_MESSAGES.whyThanks(option.key));
    await this.cabinet.notifyAdmins(`Чому не продовжив(ла): ${this.who(member)} - ${option.text}`);
  }

  // ---------------------------------------------------------------- G. сезонний пропуск

  private async runSeasonPass(now: Date): Promise<number> {
    let sent = 0;
    for (const season of SEASONS) {
      const start = new Date(season.start);
      const end = new Date(season.end);
      /** Рахуємо одразу після фіналу і ще тиждень, якщо запуск пропустили. */
      if (now.getTime() < end.getTime() || now.getTime() > end.getTime() + 7 * DAY_MS) continue;
      if (!isDaytime(now)) continue;

      const rows = await this.prisma.clubPretzelLog.groupBy({
        by: ["memberId", "kind"],
        where: {
          createdAt: { gte: start, lt: end },
          kind: { in: ["zoom", "mission", "voice"] },
        },
        _count: { _all: true },
      });
      const counts = new Map<string, Record<string, number>>();
      for (const row of rows) {
        const entry = counts.get(row.memberId) ?? {};
        entry[row.kind] = row._count._all;
        counts.set(row.memberId, entry);
      }
      const passed = [...counts.entries()]
        .filter(
          ([, c]) =>
            (c.zoom ?? 0) >= SEASON_PASS.zoom &&
            (c.mission ?? 0) >= SEASON_PASS.mission &&
            (c.voice ?? 0) >= SEASON_PASS.voice,
        )
        .map(([memberId]) => memberId);
      if (!passed.length) continue;

      const members = await this.prisma.clubMember.findMany({
        where: { id: { in: passed }, telegramUserId: { not: null } },
      });
      const names: string[] = [];
      for (const member of members) {
        const userId = member.telegramUserId!;
        if (!(await this.claimStep(userId, "season", season.key))) continue;
        const base = Math.max(member.paidUntil?.getTime() ?? 0, now.getTime());
        const removed = Boolean(member.removedAt);
        await this.prisma.clubMember.update({
          where: { id: member.id },
          data: {
            paidUntil: new Date(base + 30 * DAY_MS),
            reminder3SentAt: null,
            reminder1SentAt: null,
            removedAt: null,
            winbackSentAt: null,
          },
        });
        await this.telegram.sendMessage(userId, CHAIN_MESSAGES.seasonPass(removed));
        names.push(this.who(member));
        sent++;
      }
      if (names.length) {
        await this.cabinet.notifyAdmins(
          `🏆 Сезон ${season.number} пройшли повністю, їм +30 днів: ${names.join(", ")}`,
        );
      }
    }
    return sent;
  }

  // ---------------------------------------------------------------- H. запрошення

  async referralReply(userId: bigint, now: Date): Promise<string> {
    const member = await this.prisma.clubMember.findUnique({ where: { telegramUserId: userId } });
    if (!member?.paidUntil || member.paidUntil.getTime() <= now.getTime()) {
      return CHAIN_MESSAGES.notMember(this.clubUrl());
    }
    return CHAIN_MESSAGES.referral(this.telegram.startLink(`ref_${member.id}`) ?? this.clubUrl());
  }

  // ---------------------------------------------------------------- адмін і листи

  /** Команди репетиції для Ані й Міші. Null - не адмін або не ця команда. */
  async handleAdminCommand(userId: bigint, text: string, now: Date): Promise<string | null> {
    if (!this.cabinet.isAdmin(userId)) return null;
    const [raw, ...args] = text.trim().split(/\s+/);
    const command = raw.toLowerCase().replace(/@.*$/, "");
    if (command === "/repzoom") {
      const url = args[0];
      if (!url?.startsWith("https://")) return "Формат: /repzoom https://zoom.us/j/…";
      await this.cabinet.setSetting(REP_ZOOM_KEY, url);
      return "Посилання на репетицію збережено. Бот розішле його за годину до початку";
    }
    if (command === "/repbuly") {
      if (!args.length) return "Формат: /repbuly @olya @ivan 12345 (хто був на репетиції)";
      return this.markRehearsalAttended(args, now);
    }
    if (command === "/rep") return this.rehearsalStats();
    return null;
  }

  /**
   * Людина написала боту щось своє (відповідь на «як тобі?», «що зупиняє?», «інше»).
   * Копіюємо Ані й Міші, щоб ніхто не лишився без відповіді.
   */
  async forwardToAdmins(
    from: { id: number; username?: string; first_name?: string },
    chatId: number,
    messageId: number,
  ): Promise<void> {
    const admins = this.cabinet.adminIds();
    if (!admins.length || admins.includes(String(from.id))) return;
    const userId = BigInt(from.id);
    const member = await this.prisma.clubMember.findUnique({ where: { telegramUserId: userId } });
    const name = from.username ? `@${from.username}` : (from.first_name ?? String(from.id));
    const tag = member ? "учасник" : "не в клубі";
    for (const admin of admins) {
      await this.telegram.sendMessage(admin, `✉️ ${name} (${tag}, id ${from.id}) пише боту:`);
      await this.telegram.copyMessage(admin, chatId, messageId);
    }
  }

  private who(member: ClubMember): string {
    return member.telegramUsername ? `@${member.telegramUsername}` : member.email;
  }

  /** Усі ланцюжки. Викликається з щогодинної перевірки. */
  async run(now = new Date()): Promise<ChainsResult> {
    const result: ChainsResult = { rehearsal: 0, broadcast: 0, onboard: 0, renew: 0, season: 0 };
    const steps: [keyof ChainsResult, () => Promise<number>][] = [
      ["rehearsal", () => this.runRehearsals(now)],
      ["broadcast", () => this.runBroadcasts(now)],
      ["onboard", () => this.runOnboarding(now)],
      ["renew", () => this.runAfterExpiry(now)],
      ["season", () => this.runSeasonPass(now)],
    ];
    for (const [key, step] of steps) {
      try {
        result[key] = await step();
      } catch (error) {
        this.logger.error(
          `Club chain ${key} failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return result;
  }
}
