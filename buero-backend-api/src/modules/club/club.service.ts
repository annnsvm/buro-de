import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { PrismaService } from "src/prisma/prisma.service";
import { BrevoService } from "../brevo/brevo.service";
import { MailerService } from "../mail/mailer.service";
import { WayForPayService } from "../wayforpay/wayforpay.service";
import { buildClubPaidEmail } from "./club-email.templates";
import { CLUB_MESSAGES } from "./club-messages";
import {
  FOUNDER_DEADLINE,
  FOUNDER_GIFT_SEATS,
  FOUNDER_GRACE_DAYS,
  FOUNDER_SEATS,
  type ClubPlan,
  CLUB_PRICES_EUR,
  clubPrice,
  nextPeriod,
  paysFounderPrice,
} from "./club-pricing";
import { ClubCabinetService } from "./club-cabinet.service";
import { salesCloseAtFrom, salesOpenAtFrom } from "./club-dates";
import { ClubChainsService } from "./club-chains.service";
import { MEMBER_HELP } from "./club-help";
import { LEVELS, LEVEL_GIFTS, levelForMonths } from "./club-rewards";
import { TelegramService } from "./telegram.service";

export const CLUB_ORDER_PREFIX = "club-";

export const CLUB_PAYMENT_STATUS = {
  pending: "pending",
  paid: "paid",
  failed: "failed",
  refunded: "refunded",
} as const;

/** Коли відкриваються продажі, якщо CLUB_SALES_OPEN_AT не задано: 05.01.2027, 10:00 за Берліном. */

const DAY_MS = 24 * 60 * 60 * 1000;

const berlinDate = (date: Date): string =>
  new Intl.DateTimeFormat("uk-UA", { timeZone: "Europe/Berlin", day: "numeric", month: "long" }).format(date);

export type ClubCheckoutStatus = {
  status: "pending" | "paid" | "failed";
  paid_until: string | null;
  join_url: string | null;
};

export type ClubOffer = {
  /** Чи можна зараз купити новому учаснику. Продовжити учасник може й між вікнами. */
  sales_open: boolean;
  /** Null - дату відкриття ще не оголосили. */
  sales_open_at: string | null;
  /** Коли вікно закривається. Null - вікно без дати закриття. */
  sales_close_at: string | null;
  /** Вікно вже закрилося: на сторінці знову лист очікування і «продовжити» для учасників. */
  sales_closed: boolean;
  founder: boolean;
  founder_deadline: string;
  founder_seats_left: number;
  /** Скільки ще засновників отримають подарунок: 15 хв у Zoom. */
  founder_gift_left: number;
  prices: Record<ClubPlan, number>;
  regular_prices: Record<ClubPlan, number>;
};

/** Подарунки, про які людині треба сказати після оплати. */
export type ClubGifts = { founderZoom: boolean; halfLesson: boolean };

/** Що бачить людина в особистому кабінеті (Mini App у Telegram). */
export type ClubAppProfile = {
  /** member - доступ активний, expired - був і закінчився, unknown - цей Telegram не прив'язаний. */
  status: "member" | "expired" | "unknown";
  first_name: string | null;
  paid_until: string | null;
  founder: boolean;
  /** Коли почався перший оплачений період: від нього рахуємо тижні шляху. */
  member_since: string | null;
  /** Оплачував пів року: подарунок - індивідуальний урок 30 хв. */
  half_lesson_gift: boolean;
  /** Початок поточного оплаченого періоду: від нього до paid_until малюємо смужку. */
  period_start: string | null;
  renew_url: string;
  club_url: string;
  /** Запис на урок 1 на 1 (Cal.com) зі змінної CLUB_PRIVATE_LESSON_URL. Поки її немає, null. */
  private_lesson_url: string | null;
};

type TelegramUser = { id: number; username?: string; first_name?: string; is_bot?: boolean };

export type TelegramUpdate = {
  message?: {
    message_id?: number;
    chat: { id: number; type: string };
    from?: TelegramUser;
    text?: string;
    /** Кружочок. Анна пересилає свій боту, щоб отримати його id для привітання. */
    video_note?: { file_id: string };
    /** Голосове. У коментарях каналу за нього 🥨. */
    voice?: { file_id: string };
    /** Службові повідомлення групи: хтось зайшов, вийшов, змінили назву, фото чи закріп. */
    new_chat_members?: TelegramUser[];
    left_chat_member?: TelegramUser;
    new_chat_title?: string;
    new_chat_photo?: unknown;
    delete_chat_photo?: boolean;
    pinned_message?: unknown;
  };
  chat_join_request?: {
    chat: { id: number };
    from: TelegramUser;
  };
  my_chat_member?: {
    chat: { id: number; type: string };
    new_chat_member?: { status?: string };
  };
  /** Натиснули кнопку під повідомленням бота (опитування «чому не продовжив(ла)»). */
  callback_query?: {
    id: string;
    from: TelegramUser;
    data?: string;
    message?: { message_id?: number; chat: { id: number } };
  };
};

@Injectable()
export class ClubService {
  private readonly logger = new Logger(ClubService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly wayForPay: WayForPayService,
    private readonly telegram: TelegramService,
    private readonly mailer: MailerService,
    private readonly brevo: BrevoService,
    private readonly cabinet: ClubCabinetService,
    private readonly chains: ClubChainsService,
  ) {}

  // ---------------------------------------------------------------- продаж

  /**
   * Коли відкривається продаж: змінна CLUB_SALES_OPEN_AT у Render. Поки її немає, дати
   * відкриття немає зовсім: продаж закритий, сторінка пише «скоро», без дати.
   */
  salesOpenAt(): Date | null {
    return salesOpenAtFrom(this.config);
  }

  /**
   * Коли закривається вікно продажів.
   *
   * CLUB_SALES_CLOSE_AT у Render задає його явно (так відкриваємо наступні вікна). Без неї
   * перше вікно закривається разом із ціною засновника, 31.01. Якщо ж відкриття вже
   * пізніше за 31.01 (наступне вікно, а закриття забули задати), вікно без кінця: краще
   * продавати довше, ніж випадково закрити сторінку одразу після відкриття.
   */
  salesCloseAt(): Date | null {
    const explicit = salesCloseAtFrom(this.config);
    if (explicit) return explicit;
    const openAt = this.salesOpenAt();
    return openAt && openAt.getTime() < FOUNDER_DEADLINE.getTime() ? FOUNDER_DEADLINE : null;
  }

  private salesWindow(now: Date): { open: boolean; closed: boolean } {
    const closeAt = this.salesCloseAt();
    const closed = Boolean(closeAt && now.getTime() > closeAt.getTime());
    const openAt = this.salesOpenAt();
    return { open: Boolean(openAt && now.getTime() >= openAt.getTime()) && !closed, closed };
  }

  /**
   * Тестова ціна: якщо в Render задано CLUB_TEST_PRICE_EUR (наприклад 1), обидва тарифи
   * коштують стільки. Лише для перевірки оплати; після тесту змінну прибрати.
   */
  private testPrice(): number | null {
    const raw = this.config.get<string>("CLUB_TEST_PRICE_EUR")?.trim();
    const value = raw ? Number(raw) : NaN;
    return Number.isFinite(value) && value > 0 ? value : null;
  }

  /** Сторінка клубу на сайті: туди ведуть усі «продовжити» й «оплатити». */
  clubUrl(): string {
    return `${this.mailer.getSiteUrl().replace(/\/$/, "")}/club`;
  }

  /** Особистий кабінет: Mini App, який відкривається кнопкою «Кабінет» у боті. */
  appUrl(): string {
    return `${this.clubUrl()}/app`;
  }

  /**
   * Дані для кабінету. Людину впізнаємо за підписаним initData від Telegram, без логіна.
   * Чужий або застарілий підпис - 401, щоб ніхто не підставив чужий Telegram id.
   */
  async getAppProfile(initData: string, now = new Date()): Promise<ClubAppProfile> {
    const user = this.telegram.verifyWebApp(initData);
    if (!user) throw new UnauthorizedException("Invalid Telegram data");

    const base = {
      first_name: user.first_name ?? null,
      renew_url: `${this.clubUrl()}?renew=1`,
      club_url: this.clubUrl(),
      private_lesson_url: this.privateLessonUrl(),
    };
    const member = await this.prisma.clubMember.findUnique({
      where: { telegramUserId: BigInt(user.id) },
    });
    if (!member) {
      return {
        ...base,
        status: "unknown",
        paid_until: null,
        founder: false,
        member_since: null,
        half_lesson_gift: false,
        period_start: null,
      };
    }

    const [first, half, last] = await Promise.all([
      this.prisma.clubPayment.findFirst({
        where: { memberId: member.id, status: CLUB_PAYMENT_STATUS.paid },
        orderBy: { periodStart: "asc" },
      }),
      this.prisma.clubPayment.findFirst({
        where: { memberId: member.id, status: CLUB_PAYMENT_STATUS.paid, plan: "half" },
      }),
      this.prisma.clubPayment.findFirst({
        where: { memberId: member.id, status: CLUB_PAYMENT_STATUS.paid },
        orderBy: { periodStart: "desc" },
      }),
    ]);
    const active = Boolean(member.paidUntil && member.paidUntil.getTime() > now.getTime());
    return {
      ...base,
      status: active ? "member" : "expired",
      paid_until: member.paidUntil?.toISOString() ?? null,
      founder: member.founder,
      member_since: first?.periodStart?.toISOString() ?? null,
      half_lesson_gift: Boolean(half),
      period_start: last?.periodStart?.toISOString() ?? null,
    };
  }

  private privateLessonUrl(): string | null {
    const url = this.config.get<string>("CLUB_PRIVATE_LESSON_URL")?.trim();
    return url && /^https:\/\//.test(url) ? url : null;
  }

  private foundersSoFar(): Promise<number> {
    return this.prisma.clubMember.count({ where: { founder: true } });
  }

  async getOffer(now = new Date()): Promise<ClubOffer> {
    const founders = await this.foundersSoFar();
    const founder = paysFounderPrice({ now, foundersSoFar: founders });
    const openAt = this.salesOpenAt();
    const closeAt = this.salesCloseAt();
    const window = this.salesWindow(now);
    const testPrice = this.testPrice();
    return {
      sales_open: window.open,
      sales_open_at: openAt?.toISOString() ?? null,
      sales_close_at: closeAt?.toISOString() ?? null,
      sales_closed: window.closed,
      founder,
      founder_deadline: FOUNDER_DEADLINE.toISOString(),
      founder_seats_left: Math.max(0, FOUNDER_SEATS - founders),
      founder_gift_left: Math.max(0, FOUNDER_GIFT_SEATS - founders),
      prices: testPrice
        ? { month: testPrice, quarter: testPrice, half: testPrice }
        : founder
          ? CLUB_PRICES_EUR.founder
          : CLUB_PRICES_EUR.regular,
      regular_prices: CLUB_PRICES_EUR.regular,
    };
  }

  /**
   * Створити оплату.
   *
   * Акаунт на платформі не потрібен: клуб - окремий продукт, і змушувати реєструватися
   * заради Telegram-групи означало б втратити частину людей на формі. Пошта - це і квитанція,
   * і ключ, за яким бот потім впізнає людину.
   */
  async createCheckout(params: {
    email: string;
    plan: ClubPlan;
    now?: Date;
  }): Promise<{ url: string; order_reference: string }> {
    const now = params.now ?? new Date();
    const email = params.email.trim().toLowerCase();
    const window = this.salesWindow(now);

    if (!window.open) {
      /**
       * Між вікнами купити може лише той, хто вже був у клубі: продовження не чекає
       * наступного вікна, інакше ми самі виганяли б людей, які хочуть залишитися.
       */
      const existing = await this.prisma.clubMember.findUnique({ where: { email } });
      if (!window.closed || !existing?.paidUntil) {
        throw new ForbiddenException(
          window.closed ? "The club is closed until the next window" : "The club is not open yet",
        );
      }
    }

    const member = await this.prisma.clubMember.upsert({
      where: { email },
      create: { email, joinCode: this.newJoinCode() },
      update: {},
    });

    const founder = paysFounderPrice({
      now,
      foundersSoFar: await this.foundersSoFar(),
      member,
    });
    const amount = this.testPrice() ?? clubPrice(params.plan, founder);
    const currency = this.wayForPay.getDefaultCurrency();
    const orderReference = `${CLUB_ORDER_PREFIX}${this.wayForPay.generateOrderReference()}`;

    const payment = await this.prisma.clubPayment.create({
      data: {
        memberId: member.id,
        orderReference,
        plan: params.plan,
        amount,
        currency: currency.toLowerCase(),
        status: CLUB_PAYMENT_STATUS.pending,
        founderPrice: founder,
      },
    });

    try {
      const url = await this.wayForPay.createPaymentPageUrl({
        orderReference,
        orderDate: Math.floor(now.getTime() / 1000),
        amount,
        currency,
        productName: {
          month: "Büro.de Klub, 1 місяць",
          quarter: "Büro.de Klub, 3 місяці",
          half: "Büro.de Klub, 6 місяців",
        }[params.plan],
        productPrice: amount,
        productCount: 1,
        /**
         * Своя адреса повернення, а не WAYFORPAY_RETURN_URL: та може вести просто на
         * сторінку курсів, а там вхід на платформу, і людина не бачить кнопки в бота.
         * Номер оплати в адресі - на випадок, якщо WayForPay не пришле його в тілі.
         */
        returnUrl: `${this.wayForPay.getServiceUrl()}/return?orderReference=${encodeURIComponent(orderReference)}`,
        serviceUrl: this.wayForPay.getServiceUrl(),
        clientEmail: email,
      });
      return { url, order_reference: orderReference };
    } catch (error) {
      await this.prisma.clubPayment.delete({ where: { id: payment.id } });
      throw error;
    }
  }

  /**
   * Стан оплати для сторінки після оплати.
   *
   * orderReference випадковий і довгий, тож сам по собі є ключем: його знає лише той,
   * кого WayForPay щойно повернув на сайт. Якщо callback ще не дійшов, питаємо WayForPay самі.
   */
  async checkoutStatus(orderReference: string): Promise<ClubCheckoutStatus> {
    const payment = await this.prisma.clubPayment.findUnique({
      where: { orderReference },
      include: { member: true },
    });
    if (!payment) throw new NotFoundException("Payment not found");

    let status = payment.status;
    if (status === CLUB_PAYMENT_STATUS.pending && this.wayForPay.isConfigured()) {
      const result = await this.wayForPay.checkStatus(orderReference);
      if (this.wayForPay.isApproved(result.transactionStatus)) {
        await this.markPaid(orderReference);
        status = CLUB_PAYMENT_STATUS.paid;
      } else if (!this.wayForPay.isPendingStatus(result.transactionStatus)) {
        await this.markFailed(orderReference);
        status = CLUB_PAYMENT_STATUS.failed;
      }
    }

    if (status !== CLUB_PAYMENT_STATUS.paid) {
      return {
        status: status === CLUB_PAYMENT_STATUS.pending ? "pending" : "failed",
        paid_until: null,
        join_url: null,
      };
    }

    const member = await this.prisma.clubMember.findUniqueOrThrow({
      where: { id: payment.memberId },
    });
    return {
      status: "paid",
      paid_until: member.paidUntil?.toISOString() ?? null,
      join_url: this.telegram.startLink(member.joinCode),
    };
  }

  // ---------------------------------------------------------------- оплата

  isClubOrder(orderReference: string | undefined): boolean {
    return Boolean(orderReference?.startsWith(CLUB_ORDER_PREFIX));
  }

  /**
   * Оплата пройшла: продовжити період і сказати людині, як зайти.
   *
   * Ідемпотентна: webhook і сторінка після оплати можуть прийти обидва, а період мусить
   * додатися рівно один раз. Тому статус міняється умовним update - хто перший, той і додає.
   */
  async markPaid(orderReference: string, now = new Date()): Promise<void> {
    const payment = await this.prisma.clubPayment.findUnique({
      where: { orderReference },
      include: { member: true },
    });
    if (!payment) {
      this.logger.warn(`Club payment ${orderReference} not found`);
      return;
    }
    if (payment.status === CLUB_PAYMENT_STATUS.paid) return;

    const plan = payment.plan as ClubPlan;
    const member = payment.member;
    /**
     * Продовження - лише коли доступ ще діє. Хто повертається після кінця доступу чи після
     * повернення коштів (paidUntil тоді в минулому, але не null), купує клуб наново.
     */
    const renewal = Boolean(member.paidUntil && member.paidUntil.getTime() > now.getTime());
    const period = nextPeriod(now, member.paidUntil, plan);
    const wasFounder = member.founder;

    const updated = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.clubPayment.updateMany({
        where: { id: payment.id, status: { not: CLUB_PAYMENT_STATUS.paid } },
        data: {
          status: CLUB_PAYMENT_STATUS.paid,
          periodStart: period.start,
          periodEnd: period.end,
        },
      });
      if (claimed.count === 0) return null;

      return tx.clubMember.update({
        where: { id: member.id },
        data: {
          paidUntil: period.end,
          /** Хто повернувся після кінця доступу і заплатив звичайну ціну, вже не засновник. */
          founder: payment.founderPrice,
          reminder3SentAt: null,
          reminder1SentAt: null,
          removedAt: null,
          winbackSentAt: null,
        },
      });
    });
    if (!updated) return;

    /**
     * Подарунки. 15 хв у Zoom - першим FOUNDER_GIFT_SEATS засновникам: людина щойно стала
     * засновником, тож її номер - це скільки засновників тепер усього. Урок 30 хв - до
     * кожної оплати пів року.
     */
    const becameFounder = !wasFounder && updated.founder;
    const gifts: ClubGifts = {
      halfLesson: plan === "half",
      founderZoom:
        !updated.founderGiftAt && becameFounder && (await this.foundersSoFar()) <= FOUNDER_GIFT_SEATS,
    };
    if (gifts.founderZoom) {
      Object.assign(
        updated,
        await this.prisma.clubMember.update({
          where: { id: updated.id },
          data: { founderGiftAt: new Date() },
        }),
      );
    }

    this.logger.log(
      `Club paid: ${orderReference}, member ${member.id}, until ${period.end.toISOString()}`,
    );

    await this.syncBrevo(updated.email, {
      active: true,
      paidUntil: updated.paidUntil,
      plan,
      founder: updated.founder,
    });
    await this.brevo.trackEvent({
      email: updated.email,
      name: "club_paid",
      properties: {
        plan,
        amount: Number(payment.amount),
        renewal,
        founder_price: payment.founderPrice,
        gift_founder_zoom: gifts.founderZoom,
        gift_half_lesson: gifts.halfLesson,
      },
    });

    const joinUrl = this.telegram.startLink(updated.joinCode);
    await this.sendPaidEmail(updated.email, joinUrl, period.end, renewal, gifts);

    if (updated.telegramUserId) {
      if (renewal && !member.removedAt) {
        await this.telegram.sendMessage(
          updated.telegramUserId,
          CLUB_MESSAGES.renewed(period.end),
        );
        /** Уже в каналі: подарунок надсилаємо одразу, а не при вході. */
        await this.sendFounderGift(updated, updated.telegramUserId);
      } else {
        /** Повертається після кінця доступу чи видалення - нове посилання, старі вже не діють. */
        await this.sendJoinLink(updated.telegramUserId, period.end);
      }
    }
  }

  async markFailed(orderReference: string): Promise<void> {
    await this.prisma.clubPayment.updateMany({
      where: { orderReference, status: CLUB_PAYMENT_STATUS.pending },
      data: { status: CLUB_PAYMENT_STATUS.failed },
    });
  }

  /**
   * Повернення коштів: забрати оплачений цією оплатою період.
   * Якщо доступу більше не лишилось, прибрати з групи одразу, не чекаючи щоденної перевірки.
   */
  async markRefunded(orderReference: string, now = new Date()): Promise<void> {
    const payment = await this.prisma.clubPayment.findUnique({
      where: { orderReference },
      include: { member: true },
    });
    if (!payment || payment.status !== CLUB_PAYMENT_STATUS.paid) return;

    const refundedSpan =
      payment.periodStart && payment.periodEnd
        ? payment.periodEnd.getTime() - payment.periodStart.getTime()
        : 0;
    const paidUntil = payment.member.paidUntil
      ? new Date(payment.member.paidUntil.getTime() - refundedSpan)
      : null;

    await this.prisma.$transaction([
      this.prisma.clubPayment.update({
        where: { id: payment.id },
        data: { status: CLUB_PAYMENT_STATUS.refunded },
      }),
      this.prisma.clubMember.update({
        where: { id: payment.memberId },
        data: { paidUntil },
      }),
    ]);

    const active = Boolean(paidUntil && paidUntil.getTime() > now.getTime());
    if (!active) {
      if (payment.member.telegramUserId) {
        await this.telegram.removeFromClub(payment.member.telegramUserId);
      }
      /** Повернули все: місце засновника (і Zoom-подарунок) звільняється для інших. */
      await this.prisma.clubMember.update({
        where: { id: payment.memberId },
        data: { removedAt: now, founder: false },
      });
    }
    await this.syncBrevo(payment.member.email, {
      active,
      paidUntil,
      plan: payment.plan as ClubPlan,
      founder: active ? payment.member.founder : false,
    });
  }

  // ---------------------------------------------------------------- Telegram

  /** Усе, що бот отримує від Telegram. Ніколи не кидає: Telegram повторював би запит. */
  async handleTelegramUpdate(update: TelegramUpdate, now = new Date()): Promise<void> {
    try {
      if (update.message) await this.handleMessage(update.message, now);
      else if (update.chat_join_request)
        await this.handleJoinRequest(update.chat_join_request, now);
      else if (update.my_chat_member) await this.handleBotAdded(update.my_chat_member);
      else if (update.callback_query) await this.handleCallback(update.callback_query, now);
    } catch (error) {
      this.logger.error(
        `Telegram update failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * У закритій групі прибираємо службові рядки «зайшов», «запросив», «вийшов», «змінив
   * назву», «закріпив»: учасники не бачать, хто приходить і йде. Боту потрібне право
   * адміна «Видаляти повідомлення».
   */
  private async hideServiceMessage(
    message: NonNullable<TelegramUpdate["message"]>,
  ): Promise<boolean> {
    const clubChatId = this.telegram.clubChatId();
    if (!clubChatId || String(message.chat.id) !== clubChatId || !message.message_id) {
      return false;
    }
    const isService =
      Boolean(message.new_chat_members?.length) ||
      Boolean(message.left_chat_member) ||
      message.new_chat_title !== undefined ||
      message.new_chat_photo !== undefined ||
      Boolean(message.delete_chat_photo) ||
      message.pinned_message !== undefined;
    if (!isService) return false;
    await this.telegram.deleteMessage(clubChatId, message.message_id);
    return true;
  }

  private async handleMessage(
    message: NonNullable<TelegramUpdate["message"]>,
    now: Date,
  ): Promise<void> {
    if (await this.hideServiceMessage(message)) return;
    if (!message.from) return;
    if (message.chat.type !== "private") {
      /** Голосове або кружочок у коментарях каналу: брецелі за практику. */
      if ((message.voice || message.video_note) && !message.from.is_bot) {
        await this.cabinet.onGroupVoice(BigInt(message.from.id), now);
      }
      return;
    }
    const command = message.text?.trim() ?? "";
    const fromId = BigInt(message.from.id);
    /** «/id», «/id 1», «/id@BuroDeKlubBot»: усе це той самий запит id. */
    if (/^\/id(@\w+)?(\s|$)/i.test(command)) {
      await this.telegram.sendMessage(message.from.id, `Твій Telegram id: ${message.from.id}`);
      return;
    }
    if (command === "/druh") {
      await this.telegram.sendMessage(message.from.id, await this.chains.referralReply(fromId, now));
      return;
    }
    if (command.startsWith("/") && !command.startsWith("/start")) {
      const access = await this.handleAccessCommand(fromId, command, now);
      if (access) {
        await this.telegram.sendMessage(message.from.id, access);
        return;
      }
      const reply =
        (await this.cabinet.handleAdminCommand(fromId, command, now)) ??
        (await this.chains.handleAdminCommand(fromId, command, now));
      if (reply) {
        await this.telegram.sendMessage(message.from.id, reply);
        return;
      }
      if (/^\/(help|admin)(@\w+)?$/i.test(command)) {
        await this.telegram.sendMessage(message.from.id, MEMBER_HELP);
        return;
      }
    }
    /**
     * Кружочок від Ані чи Міші (або поки адмінів не задано): відповідаємо його id для
     * привітання. Від усіх інших це відповідь на повідомлення бота, її бачать Аня й Міша.
     */
    if (message.video_note?.file_id) {
      const admins = this.cabinet.adminIds();
      if (!admins.length || this.cabinet.isAdmin(fromId)) {
        await this.telegram.sendMessage(
          message.from.id,
          CLUB_MESSAGES.videoNoteId(message.video_note.file_id),
        );
        return;
      }
    }
    const text = message.text?.trim() ?? "";
    if (!text.startsWith("/start")) {
      if (text && (await this.chains.handlePause(fromId, text, now))) return;
      if (message.message_id && !text.startsWith("/")) {
        await this.chains.forwardToAdmins(message.from, message.chat.id, message.message_id);
      }
      return;
    }

    const code = text.split(/\s+/)[1];
    const userId = BigInt(message.from.id);

    /** Запис на «Відкриту репетицію»: t.me/<бот>?start=rep (з Instagram і каналу). */
    if (code === "rep") {
      await this.chains.signUpForRehearsal(message.from, now);
      return;
    }

    /** Посилання-запрошення від учасника: t.me/<бот>?start=ref_<id>. */
    if (code?.startsWith("ref_")) {
      await this.cabinet.rememberReferral(userId, code.slice(4));
      await this.telegram.sendMessage(userId, CLUB_MESSAGES.invited(this.clubUrl()));
      return;
    }

    if (!code) {
      const member = await this.prisma.clubMember.findUnique({
        where: { telegramUserId: userId },
      });
      if (member) {
        await this.greetMember(member, userId, now);
        return;
      }
      await this.telegram.sendMessage(userId, CLUB_MESSAGES.startWithoutCode(this.clubUrl()));
      return;
    }

    const member = await this.prisma.clubMember.findUnique({ where: { joinCode: code } });
    if (!member) {
      await this.telegram.sendMessage(userId, CLUB_MESSAGES.unknownCode(this.clubUrl()));
      return;
    }

    if (member.telegramUserId && member.telegramUserId !== userId) {
      /**
       * Посилання з листа відкрили з іншого Telegram. Посилання знає лише той, хто платив,
       * тож переносимо доступ на цей акаунт, а старий прибираємо з каналу: одночасно
       * впускаємо лише один Telegram на одну оплату.
       */
      const moved = await this.moveMemberTelegram(member.id, member.telegramUserId, userId, message.from.username ?? null, now);
      if (!moved) {
        await this.telegram.sendMessage(userId, CLUB_MESSAGES.codeTakenByAnother());
        return;
      }
    } else if (!member.telegramUserId) {
      try {
        await this.prisma.clubMember.update({
          where: { id: member.id },
          data: {
            telegramUserId: userId,
            telegramUsername: message.from.username ?? null,
          },
        });
      } catch (error) {
        /** Цей Telegram уже прив'язаний до іншої пошти. Не перезаписуємо мовчки. */
        if ((error as { code?: string })?.code === "P2002") {
          await this.telegram.sendMessage(userId, CLUB_MESSAGES.codeTakenByAnother());
          return;
        }
        throw error;
      }
    }

    /** Якщо людину запросив учасник: їй +7 днів, йому брецелі. */
    await this.cabinet.settleReferral(member.id, userId, now);
    const fresh = await this.prisma.clubMember.findUnique({ where: { id: member.id } });
    await this.greetMember(fresh ?? member, userId, now);
  }

  /**
   * Перенести оплату на інший Telegram. Якщо цей Telegram уже прив'язаний до іншої пошти
   * без активного доступу (стара оплата, повернення), звільняємо його. Якщо там теж
   * активний доступ, нічого не чіпаємо: дві оплати мовчки не зливаємо.
   */
  private async moveMemberTelegram(
    memberId: string,
    previousUserId: bigint,
    userId: bigint,
    username: string | null,
    now: Date,
  ): Promise<boolean> {
    const holder = await this.prisma.clubMember.findUnique({ where: { telegramUserId: userId } });
    if (holder && holder.id !== memberId) {
      if (holder.paidUntil && holder.paidUntil.getTime() > now.getTime()) return false;
      await this.prisma.clubMember.update({
        where: { id: holder.id },
        data: { telegramUserId: null, telegramUsername: null },
      });
    }
    await this.prisma.clubMember.update({
      where: { id: memberId },
      data: { telegramUserId: userId, telegramUsername: username },
    });
    await this.telegram.removeFromClub(previousUserId);
    this.logger.log(`Club member ${memberId} moved to another Telegram account`);
    return true;
  }

  private async greetMember(
    member: { paidUntil: Date | null },
    userId: bigint,
    now: Date,
  ): Promise<void> {
    if (!member.paidUntil || member.paidUntil.getTime() <= now.getTime()) {
      await this.telegram.sendMessage(userId, CLUB_MESSAGES.notActive(this.clubUrl()));
      return;
    }
    await this.sendJoinLink(userId, member.paidUntil);
  }

  private async sendJoinLink(userId: bigint, paidUntil: Date): Promise<void> {
    /**
     * Якщо людину колись прибрали з каналу вручну, Telegram тримає її в «Вилучених», і
     * будь-яке посилання показує їй «термін дії минув». Оплатила - знімаємо це обмеження.
     */
    await this.telegram.unbanFromClub(userId);
    const link = await this.telegram.createJoinRequestLink(`member ${userId}`);
    if (!link) {
      await this.telegram.sendMessage(userId, CLUB_MESSAGES.noChatYet());
      return;
    }
    await this.telegram.sendMessage(userId, CLUB_MESSAGES.welcome(paidUntil), [
      { text: CLUB_MESSAGES.welcomeButton, url: link },
    ]);
  }

  /**
   * Заявка в групу. Впускаємо лише того, чий Telegram прив'язаний до активної оплати.
   * Так переслане комусь посилання нікого зайвого не впустить.
   */
  private async handleJoinRequest(
    request: NonNullable<TelegramUpdate["chat_join_request"]>,
    now: Date,
  ): Promise<void> {
    if (String(request.chat.id) !== this.telegram.clubChatId()) return;
    const userId = BigInt(request.from.id);
    const member = await this.prisma.clubMember.findUnique({
      where: { telegramUserId: userId },
    });

    if (member?.paidUntil && member.paidUntil.getTime() > now.getTime()) {
      await this.telegram.approveJoinRequest(userId);
      await this.sendPersonalWelcome(userId);
      await this.sendFounderGift(member, userId);
      await this.chains.startOnboarding(userId, now);
      return;
    }
    await this.telegram.declineJoinRequest(userId);
    await this.telegram.sendMessage(userId, CLUB_MESSAGES.joinDeclined(this.clubUrl()));
  }

  /**
   * Персональне привітання: щойно людину впустили в канал, бот шле їй в особисті кружочок
   * Ані. У самому каналі його ніхто інший не бачить. Id кружочка лежить у змінній
   * TELEGRAM_WELCOME_VIDEO_NOTE; поки її немає, просто нічого не шлемо.
   */
  private async sendPersonalWelcome(userId: bigint): Promise<void> {
    const fileId = this.config.get<string>("TELEGRAM_WELCOME_VIDEO_NOTE")?.trim();
    if (!fileId) return;
    await this.telegram.sendVideoNote(userId, fileId);
  }

  /** Кнопки під повідомленнями бота: заявки учасників (адмінам) або опитування з цепочок. */
  private async handleCallback(
    query: NonNullable<TelegramUpdate["callback_query"]>,
    now: Date,
  ): Promise<void> {
    if (!query.data?.startsWith("req:")) {
      await this.chains.handleCallback(query);
      return;
    }
    const reply = await this.cabinet.handleRequestCallback(BigInt(query.from.id), query.data, now);
    await this.telegram.answerCallback(query.id, reply ? undefined : "Немає доступу");
    if (!reply) return;
    if (query.message?.message_id) {
      await this.telegram.clearButtons(query.message.chat.id, query.message.message_id);
    }
    await this.telegram.sendMessage(query.from.id, reply);
  }

  /**
   * Подарунок першим 30 засновникам: посилання на запис на 15 хв у Zoom, один раз, тільки
   * в особисті. Самі посилання (Cal.com Ані й Міші) лежать у змінних CLUB_GIFT_BOOKING_ANNA і
   * CLUB_GIFT_BOOKING_MISHA на Render: репозиторій відкритий, тож у коді їх немає.
   */
  private async sendFounderGift(
    member: { id: string; founderGiftAt?: Date | null; founderGiftSentAt?: Date | null },
    userId: bigint,
  ): Promise<void> {
    if (!member.founderGiftAt || member.founderGiftSentAt) return;
    const buttons = [
      { text: CLUB_MESSAGES.founderGiftAnna, url: this.bookingUrl("CLUB_GIFT_BOOKING_ANNA") },
      { text: CLUB_MESSAGES.founderGiftMisha, url: this.bookingUrl("CLUB_GIFT_BOOKING_MISHA") },
    ].filter((b): b is { text: string; url: string } => Boolean(b.url));
    await this.prisma.clubMember.update({
      where: { id: member.id },
      data: { founderGiftSentAt: new Date() },
    });
    member.founderGiftSentAt = new Date();
    /** Перед кнопками - кружочек Ані про подарунок (TELEGRAM_GIFT_VIDEO_NOTE), якщо він уже є. */
    const noteId = this.config.get<string>("TELEGRAM_GIFT_VIDEO_NOTE")?.trim();
    if (noteId) await this.telegram.sendVideoNote(userId, noteId);
    await this.telegram.sendMessage(
      userId,
      CLUB_MESSAGES.founderGift(buttons.length > 0),
      buttons.length ? buttons : undefined,
    );
  }

  private bookingUrl(key: string): string | null {
    const url = this.config.get<string>(key)?.trim();
    return url && /^https:\/\//.test(url) ? url : null;
  }

  /** Бота щойно додали в групу чи канал: назвати id, щоб його було звідки взяти для налаштувань. */
  private async handleBotAdded(
    update: NonNullable<TelegramUpdate["my_chat_member"]>,
  ): Promise<void> {
    if (!["administrator", "member"].includes(update.new_chat_member?.status ?? "")) return;
    /** У канал нічого не пишемо: це побачили б усі учасники. Id лишаємо в логах сервера. */
    if (update.chat.type === "channel") {
      this.logger.log(`Бота додали в канал, id: ${update.chat.id}`);
      return;
    }
    if (this.telegram.clubChatId()) return;
    if (!["group", "supergroup"].includes(update.chat.type)) return;
    await this.telegram.sendMessage(update.chat.id, CLUB_MESSAGES.chatLinked(String(update.chat.id)));
  }

  // ---------------------------------------------------------------- щоденна перевірка

  /**
   * Нагадування, видалення і повернення. Безпечно запускати хоч щогодини: кожен крок
   * позначається в учасника й не повторюється, доки нова оплата не обнулить позначки.
   */
  async runDaily(now = new Date()): Promise<{
    reminded3: number;
    reminded1: number;
    removed: number;
    winback: number;
    chains?: Awaited<ReturnType<ClubChainsService["run"]>>;
  }> {
    const result: {
      reminded3: number;
      reminded1: number;
      removed: number;
      winback: number;
      chains?: Awaited<ReturnType<ClubChainsService["run"]>>;
    } = { reminded3: 0, reminded1: 0, removed: 0, winback: 0 };
    /** ?renew=1 одразу відкриває форму продовження, навіть коли набір закрито. */
    const renewUrl = `${this.clubUrl()}?renew=1`;
    const in3 = new Date(now.getTime() + 3 * DAY_MS);
    const in1 = new Date(now.getTime() + DAY_MS);

    const remind3 = await this.prisma.clubMember.findMany({
      where: { paidUntil: { gt: in1, lte: in3 }, reminder3SentAt: null },
    });
    for (const member of remind3) {
      if (member.telegramUserId) {
        const months = await this.cabinet.paidMonths(member.id);
        const nextLevel = LEVELS[levelForMonths(months + 1) - 1];
        const next =
          months + 1 <= LEVELS.length
            ? { key: nextLevel.key, gift: nextLevel.secret ? null : (LEVEL_GIFTS[nextLevel.level] ?? null) }
            : null;
        await this.telegram.sendMessage(
          member.telegramUserId,
          CLUB_MESSAGES.remind3(member.paidUntil!, renewUrl, next, member.founder),
        );
      }
      await this.prisma.clubMember.update({
        where: { id: member.id },
        data: { reminder3SentAt: now },
      });
      result.reminded3++;
    }

    const remind1 = await this.prisma.clubMember.findMany({
      where: { paidUntil: { gt: now, lte: in1 }, reminder1SentAt: null },
    });
    for (const member of remind1) {
      if (member.telegramUserId) {
        await this.telegram.sendMessage(member.telegramUserId, CLUB_MESSAGES.remind1(renewUrl, member.founder));
      }
      await this.prisma.clubMember.update({
        where: { id: member.id },
        data: { reminder1SentAt: now },
      });
      result.reminded1++;
    }

    const expired = await this.prisma.clubMember.findMany({
      where: { paidUntil: { lte: now }, removedAt: null },
    });
    for (const member of expired) {
      if (member.telegramUserId) {
        await this.telegram.removeFromClub(member.telegramUserId);
        const months = await this.cabinet.paidMonths(member.id);
        await this.telegram.sendMessage(
          member.telegramUserId,
          CLUB_MESSAGES.expired(renewUrl, LEVELS[levelForMonths(months) - 1].key, member.pretzels),
        );
      }
      await this.prisma.clubMember.update({
        where: { id: member.id },
        data: { removedAt: now },
      });
      await this.syncBrevo(member.email, {
        active: false,
        paidUntil: member.paidUntil,
        plan: null,
        founder: member.founder,
      });
      result.removed++;
    }

    const winback = await this.prisma.clubMember.findMany({
      where: {
        paidUntil: { lte: new Date(now.getTime() - 2 * DAY_MS) },
        removedAt: { not: null },
        winbackSentAt: null,
      },
    });
    for (const member of winback) {
      if (member.telegramUserId) {
        const graceEnd =
          member.founder && member.paidUntil
            ? new Date(member.paidUntil.getTime() + FOUNDER_GRACE_DAYS * DAY_MS)
            : null;
        /** Ціна засновника тримається лише до кінця доступу, тож після нього про неї не пишемо. */
        const founderUntil = graceEnd && graceEnd.getTime() > now.getTime() ? graceEnd : null;
        await this.telegram.sendMessage(
          member.telegramUserId,
          CLUB_MESSAGES.winback(renewUrl, founderUntil),
        );
      }
      await this.prisma.clubMember.update({
        where: { id: member.id },
        data: { winbackSentAt: now },
      });
      result.winback++;
    }

    /** Ланцюжки: репетиція, онбординг, «чому не продовжив(ла)», сезонний пропуск. */
    result.chains = await this.chains.run(now);

    return result;
  }

  // ---------------------------------------------------------------- доступ вручну

  /**
   * Аня видає, продовжує чи забирає доступ без оплати (подарунок, бартер, свої люди):
   * /dostup olya@gmail.com 30, /dostup @olya 3m, /zabraty @olya, /khto @olya.
   * Null - не адмін або не ця команда.
   */
  async handleAccessCommand(userId: bigint, text: string, now = new Date()): Promise<string | null> {
    if (!this.cabinet.isAdmin(userId)) return null;
    const [raw, who, period] = text.trim().split(/\s+/);
    const command = raw.toLowerCase().replace(/@.*$/, "");
    if (!["/dostup", "/zabraty", "/khto"].includes(command)) return null;
    if (!who) {
      return command === "/dostup"
        ? "Формат: /dostup пошта 30 (днів) або /dostup @нік 3m (місяці)"
        : `Формат: ${command} @нік або пошта`;
    }

    let member = await this.cabinet.findMember(who);
    const isEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(who);

    if (command === "/khto") {
      if (!member) return `Не знайшла ${who}`;
      const active = Boolean(member.paidUntil && member.paidUntil.getTime() > now.getTime());
      return [
        `${member.email}${member.telegramUsername ? `, @${member.telegramUsername}` : ""}`,
        active ? `Доступ до ${berlinDate(member.paidUntil!)}` : "Доступу зараз немає",
        member.telegramUserId ? "Telegram прив'язаний" : "Telegram ще не прив'язаний",
        member.founder ? "Засновник" : "",
        `Брецелі: ${member.pretzels}`,
      ]
        .filter(Boolean)
        .join("\n");
    }

    if (command === "/zabraty") {
      if (!member) return `Не знайшла ${who}`;
      await this.prisma.clubMember.update({
        where: { id: member.id },
        data: { paidUntil: now, removedAt: now },
      });
      if (member.telegramUserId) await this.telegram.removeFromClub(member.telegramUserId);
      await this.syncBrevo(member.email, { active: false, paidUntil: now, plan: null, founder: member.founder });
      return `Доступ ${who} закрито${member.telegramUserId ? ", з каналу прибрано" : ""}. Людині нічого не писала`;
    }

    /** /dostup: 30 = днів, 3m = місяців (по 30 днів). */
    const match = period?.match(/^(\d{1,3})(m|м)?$/i);
    const days = match ? Number(match[1]) * (match[2] ? 30 : 1) : 0;
    if (!days || days > 731) return "Формат: /dostup пошта 30 (днів) або /dostup @нік 3m (місяці)";

    if (!member) {
      if (!isEmail) return `Не знайшла ${who}. Для нової людини вкажи пошту: /dostup olya@gmail.com 30`;
      member = await this.prisma.clubMember.create({
        data: { email: who.toLowerCase(), joinCode: this.newJoinCode() },
      });
    }
    const wasActive = Boolean(member.paidUntil && member.paidUntil.getTime() > now.getTime());
    const base = wasActive ? member.paidUntil!.getTime() : now.getTime();
    const until = new Date(base + days * DAY_MS);
    await this.prisma.clubMember.update({
      where: { id: member.id },
      data: {
        paidUntil: until,
        reminder3SentAt: null,
        reminder1SentAt: null,
        removedAt: null,
        winbackSentAt: null,
      },
    });
    await this.syncBrevo(member.email, { active: true, paidUntil: until, plan: null, founder: member.founder });

    if (member.telegramUserId) {
      if (wasActive) {
        await this.telegram.sendMessage(member.telegramUserId, CLUB_MESSAGES.giftExtended(until));
      } else {
        await this.sendJoinLink(member.telegramUserId, until);
      }
      return `Готово: ${who} у клубі до ${berlinDate(until)}. Бот уже написав людині${wasActive ? "" : " і дав посилання в канал"}`;
    }
    const link = this.telegram.startLink(member.joinCode);
    return `Готово: ${who} у клубі до ${berlinDate(until)}.\n\nПерешли людині цей текст:\n\n${CLUB_MESSAGES.giftInvite(link ?? this.clubUrl())}`;
  }

  // ---------------------------------------------------------------- допоміжне

  private newJoinCode(): string {
    /** Telegram пропускає в start лише A-Z, a-z, 0-9, _ і -, до 64 символів. */
    return randomBytes(16).toString("base64url");
  }

  /**
   * Атрибути клубу в Brevo: на них стоять листи «залишилось 3 дні» й «повернись»
   * для тих, хто так і не відкрив бота.
   */
  private async syncBrevo(
    email: string,
    state: {
      active: boolean;
      paidUntil: Date | null;
      plan: ClubPlan | null;
      founder: boolean;
    },
  ): Promise<void> {
    await this.brevo.upsertContact({
      email,
      attributes: {
        CLUB_ACTIVE: state.active,
        CLUB_UNTIL: state.paidUntil ? state.paidUntil.toISOString().slice(0, 10) : null,
        CLUB_FOUNDER: state.founder,
        ...(state.plan ? { CLUB_PLAN: state.plan } : {}),
      },
    });
  }

  private async sendPaidEmail(
    email: string,
    joinUrl: string | null,
    paidUntil: Date,
    renewal: boolean,
    gifts: ClubGifts,
  ): Promise<void> {
    try {
      const letter = buildClubPaidEmail({
        siteUrl: this.mailer.getSiteUrl(),
        joinUrl,
        paidUntil,
        renewal,
        gifts,
      });
      await this.mailer.send({ to: email, ...letter });
    } catch (error) {
      /** Оплата вже зарахована; лист - друга спроба дати посилання, а не єдина. */
      this.logger.warn(
        `Club email did not go out to ${email}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Захист щоденної перевірки: її запускає розклад ззовні з цим секретом. */
  /**
   * Закріп «Навігація» в закритому каналі з кнопкою «Мій кабінет». Кнопка під постом можлива,
   * лише якщо пост надіслав бот, тому публікуємо звідси. З messageId оновлюємо вже надісланий
   * пост (підпис і кнопку), без нього надсилаємо новий і закріплюємо без сповіщення.
   */
  async publishNavigation(messageId?: number): Promise<{ message_id: number | null }> {
    const chatId = this.telegram.clubChatId();
    const appLink = this.telegram.appStartLink();
    if (!chatId || !appLink) {
      throw new BadRequestException("TELEGRAM_CLUB_CHAT_ID or TELEGRAM_BOT_USERNAME is not set");
    }
    const siteUrl = this.mailer.getSiteUrl().replace(/\/$/, "");
    const caption = CLUB_MESSAGES.navigation(siteUrl);
    const buttons = [{ text: CLUB_MESSAGES.navigationButton, url: appLink }];

    if (messageId) {
      const edited = await this.telegram.editCaption(chatId, messageId, caption, buttons);
      if (edited === null) throw new BadRequestException("Telegram did not update the post");
      return { message_id: messageId };
    }

    const sent = await this.telegram.sendPhoto(
      chatId,
      `${siteUrl}/images/club/navigation.jpg`,
      caption,
      buttons,
    );
    if ("error" in sent) throw new BadRequestException(`Telegram did not accept the post: ${sent.error}`);
    await this.telegram.pinMessage(chatId, sent.message_id);
    return { message_id: sent.message_id };
  }

  assertCronSecret(given: string | undefined): void {
    const expected = this.config.get<string>("CLUB_CRON_SECRET")?.trim();
    const ok =
      Boolean(expected && given) &&
      Buffer.byteLength(given!) === Buffer.byteLength(expected!) &&
      timingSafeEqual(Buffer.from(given!), Buffer.from(expected!));
    if (!ok) throw new UnauthorizedException("Invalid cron secret");
  }
}
