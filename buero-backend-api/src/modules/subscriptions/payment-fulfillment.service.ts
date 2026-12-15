import { Injectable, Logger } from "@nestjs/common";
import { UserCourseAccessType } from "src/generated/prisma/enums";
import { PrismaService } from "src/prisma/prisma.service";
import { BrevoService } from "../brevo/brevo.service";
import { MailerService } from "../mail/mailer.service";
import {
  buildPurchaseEmail,
  buildRefundEmail,
} from "../auth/auth-email.templates";
import { WayForPayService } from "../wayforpay/wayforpay.service";
import { MetaConversionsService } from "../meta-ads/meta-conversions.service";

export const PAYMENT_STATUS = {
  pending: "pending",
  paid: "paid",
  failed: "failed",
  refunded: "refunded",
} as const;

/**
 * Що студент відповів на банер cookie, як це збережено біля оплати.
 *
 * `denied` і `unanswered` поводяться однаково - у Meta не йде нічого - але
 * зберігаються окремо, бо це різні проблеми. Відмова свідома, і вона закрита;
 * проігнорований банер означає, що продаж втрачено через сам банер, а не через
 * вибір людини. Без цієї різниці неможливо дізнатися, яку саме частину продажів
 * Meta не бачить і чи є там що виправляти.
 */
export const ADS_CONSENT = {
  granted: "granted",
  denied: "denied",
  unanswered: "unanswered",
} as const;

export type AdsConsent = (typeof ADS_CONSENT)[keyof typeof ADS_CONSENT];

/** Скільки часу після створення платежу ще має сенс перепитувати WayForPay. */
const PENDING_RECONCILE_WINDOW_MS = 24 * 60 * 60 * 1000;
const PENDING_RECONCILE_LIMIT = 5;

/**
 * Спільна логіка нарахування доступу після оплати.
 * Використовується і webhook-ом WayForPay, і ручною синхронізацією (sync-checkout).
 */
@Injectable()
export class PaymentFulfillmentService {
  private readonly logger = new Logger(PaymentFulfillmentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly wayForPay: WayForPayService,
    private readonly mailer: MailerService,
    private readonly metaAds: MetaConversionsService,
    private readonly brevo: BrevoService,
  ) {}

  /**
   * Догортає платежі, які WayForPay підтвердив уже після того, як студент пішов
   * зі сторінки успіху (callback міг не дійти - напр. на локальному оточенні).
   * Ніколи не кидає помилку: список курсів має відкриватись і без WayForPay.
   */
  async reconcilePendingForUser(userId: string): Promise<void> {
    if (!this.wayForPay.isConfigured()) return;

    try {
      const pending = await this.prisma.payment.findMany({
        where: {
          userId,
          provider: "wayforpay",
          status: PAYMENT_STATUS.pending,
          orderReference: { not: null },
          createdAt: {
            gte: new Date(Date.now() - PENDING_RECONCILE_WINDOW_MS),
          },
        },
        select: { orderReference: true },
        orderBy: { createdAt: "desc" },
        take: PENDING_RECONCILE_LIMIT,
      });

      for (const { orderReference } of pending) {
        if (!orderReference) continue;

        const result = await this.wayForPay.checkStatus(orderReference);

        if (this.wayForPay.isApproved(result.transactionStatus)) {
          await this.markPaid({
            orderReference,
            amount: result.amount != null ? Number(result.amount) : undefined,
            currency: result.currency,
          });
        } else if (!this.wayForPay.isPendingStatus(result.transactionStatus)) {
          await this.markFailed(orderReference, result.reason);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `Failed to reconcile pending payments for user ${userId}: ${msg}`,
      );
    }
  }

  /**
   * Позначає платіж оплаченим і відкриває доступ до курсу.
   * Ідемпотентна: повторний виклик для вже оплаченого платежу лише гарантує наявність доступу.
   */
  async markPaid(params: {
    orderReference: string;
    amount?: number;
    currency?: string;
  }): Promise<{ granted: boolean }> {
    const payment = await this.prisma.payment.findUnique({
      where: { orderReference: params.orderReference },
    });

    if (!payment) {
      this.logger.warn(
        `Payment for order ${params.orderReference} not found, nothing to fulfil`,
      );
      return { granted: false };
    }

    const needsStatusUpdate = payment.status !== PAYMENT_STATUS.paid;
    const paidData = {
      status: PAYMENT_STATUS.paid,
      ...(params.amount != null && { amount: params.amount }),
      ...(params.currency && { currency: params.currency.toLowerCase() }),
    };

    if (!payment.courseId) {
      if (needsStatusUpdate) {
        await this.prisma.payment.update({
          where: { id: payment.id },
          data: paidData,
        });
      }
      this.logger.warn(
        `Payment ${payment.id} has no course, access not granted`,
      );
      return { granted: false };
    }

    const courseId = payment.courseId;

    /**
     * Marking the payment paid and granting course access must succeed or fail together.
     * Outside a transaction, a crash between them leaves money collected with no course
     * unlocked, and webhook idempotency (payment_webhook_events.event_key) means the
     * callback is never replayed to repair it.
     */
    await this.prisma.$transaction(async (tx) => {
      if (needsStatusUpdate) {
        await tx.payment.update({
          where: { id: payment.id },
          data: paidData,
        });
      }

      await tx.userCourseAccess.upsert({
        where: {
          userId_courseId: {
            userId: payment.userId,
            courseId,
          },
        },
        create: {
          userId: payment.userId,
          courseId,
          accessType: UserCourseAccessType.purchase,
          paymentId: payment.id,
        },
        update: {
          accessType: UserCourseAccessType.purchase,
          paymentId: payment.id,
          trialEndsAt: null,
        },
      });
    });

    this.logger.log(
      `Course ${payment.courseId} unlocked for user ${payment.userId} (order ${params.orderReference})`,
    );

    /**
     * Only the first time this payment turns paid.
     *
     * `markPaid` is called by the webhook and again by the reconciliation that runs when a
     * student comes back to the success page, so without this the same purchase would be
     * announced twice. `needsStatusUpdate` was false on the second pass, and that is
     * already the signal that nothing changed.
     */
    if (needsStatusUpdate) {
      await this.announcePurchase(payment.id, payment.userId, courseId);
      await this.reportPurchaseToAds(payment.id);
      await this.reportPurchaseToBrevo(payment.id);
    }

    return { granted: true };
  }

  /**
   * Tells the student their course is open.
   *
   * WayForPay confirms that money moved; nothing confirmed what they had bought or where
   * it now was, so a purchase ended in silence and the course simply appeared for whoever
   * thought to go and look.
   *
   * Sent after the transaction rather than inside it, and swallowed if it fails. A mail
   * server that is down must not undo a payment, and must not make the webhook retry a
   * fulfilment that has already happened - the student has their course either way, and a
   * missing receipt is a smaller problem than a course that locked itself again.
   */
  private async announceRefund(
    paymentId: string,
    userId: string,
    courseId: string,
  ): Promise<void> {
    try {
      const [user, course, payment] = await Promise.all([
        this.prisma.user.findUnique({
          where: { id: userId },
          select: { email: true, name: true, language: true },
        }),
        this.prisma.course.findUnique({
          where: { id: courseId },
          select: { title: true },
        }),
        this.prisma.payment.findUnique({
          where: { id: paymentId },
          select: { amount: true, currency: true },
        }),
      ]);
      if (!user || !course || !payment) return;

      const siteUrl = this.mailer.getSiteUrl();
      const { logoUrl } = this.mailer.resolveLogo();
      const mail = buildRefundEmail({
        name: user.name,
        courseTitle: course.title,
        amount: Number(payment.amount).toFixed(2),
        currency: payment.currency,
        /** The language the account is set to; the emails know only these two. */
        locale: user.language === "de" ? "en" : "uk",
        logoUrl,
        siteUrl,
      });
      await this.mailer.send({
        to: user.email,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
      });
    } catch (error) {
      /** The course is closed either way; a failed letter must not undo that. */
      this.logger.error(
        `Course is closed but the refund notice did not go out for payment ${paymentId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private async announcePurchase(
    paymentId: string,
    userId: string,
    courseId: string,
  ): Promise<void> {
    try {
      const [user, course, payment] = await Promise.all([
        this.prisma.user.findUnique({
          where: { id: userId },
          select: { email: true, name: true, language: true },
        }),
        this.prisma.course.findUnique({
          where: { id: courseId },
          select: { title: true },
        }),
        this.prisma.payment.findUnique({
          where: { id: paymentId },
          select: { amount: true, currency: true },
        }),
      ]);
      if (!user || !course || !payment) return;

      const siteUrl = this.mailer.getSiteUrl();
      const { logoUrl } = this.mailer.resolveLogo();
      const mail = buildPurchaseEmail({
        name: user.name,
        courseTitle: course.title,
        amount: Number(payment.amount).toFixed(2),
        currency: payment.currency,
        courseUrl: `${siteUrl.replace(/\/$/, "")}/courses/${courseId}`,
        /** The language the account is set to; the emails know only these two. */
        locale: user.language === "de" ? "en" : "uk",
        logoUrl,
        siteUrl,
      });
      await this.mailer.send({
        to: user.email,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
      });
    } catch (error) {
      this.logger.error(
        `Course is open but the receipt did not go out for payment ${paymentId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * Tells Meta Ads about the sale from here, the moment WayForPay confirms it.
   *
   * This is the half of the reporting that cannot be blocked. The pixel in the browser
   * reports the same purchase and is the better signal when it arrives, but it is lost
   * whenever the student closes the tab before the success page settles, blocks scripts,
   * or is on an iPhone where Safari discards the cookies. Both carry the order reference
   * as the event id, so Meta keeps one sale and not two.
   *
   * The claim comes first and is given back if the send fails, so a purchase is never
   * recorded as reported when it was not. There is no automatic retry behind that yet:
   * what a failure leaves is an empty column and a line in the log, which is a thing that
   * can be found and fixed rather than a sale silently counted.
   *
   * Nothing here can break a payment. The course is already open by the time this runs,
   * and every path returns rather than throws - including an unreachable Meta, which must
   * not make WayForPay retry a fulfilment that has already happened.
   */
  private async reportPurchaseToAds(paymentId: string): Promise<void> {
    if (!this.metaAds.isConfigured()) return;

    try {
      /**
       * The refusal is honoured here, not only in the browser.
       *
       * Turning the pixel down means Meta's cookies are never set, so there would be
       * nothing of theirs to send - but this event also carries a hash of the student's
       * address, which exists whatever they answered. Without this check the banner would
       * change what the browser does and nothing about what the server does, which is the
       * kind of consent that is worse than none: it says no and is overruled.
       *
       * Nothing recorded counts as no. Payments taken before the banner existed have
       * nothing stored, and they are not evidence of a yes.
       */
      const consent = await this.prisma.payment.findUnique({
        where: { id: paymentId },
        select: { adsConsent: true },
      });
      if (consent?.adsConsent !== ADS_CONSENT.granted) {
        this.logger.debug(
          `Payment ${paymentId} was not reported to Meta: consent is ` +
            `${consent?.adsConsent ?? "not recorded"}`,
        );
        return;
      }

      const claimed = await this.prisma.payment.updateMany({
        where: { id: paymentId, capiReportedAt: null },
        data: { capiReportedAt: new Date() },
      });
      if (claimed.count === 0) return;

      const payment = await this.prisma.payment.findUnique({
        where: { id: paymentId },
        select: {
          orderReference: true,
          amount: true,
          currency: true,
          updatedAt: true,
          fbp: true,
          fbc: true,
          clientUserAgent: true,
          courseId: true,
          user: { select: { email: true } },
          course: { select: { title: true } },
        },
      });

      if (!payment?.orderReference || !payment.user?.email) {
        this.logger.warn(
          `Payment ${paymentId} cannot be reported to Meta: no order reference or no email`,
        );
        await this.releaseAdsClaim(paymentId);
        return;
      }

      const sent = await this.metaAds.sendPurchase({
        orderReference: payment.orderReference,
        /** The payment was just marked paid, so this is when the money was confirmed. */
        paidAt: payment.updatedAt,
        value: Number(payment.amount),
        currency: payment.currency.toUpperCase(),
        email: payment.user.email,
        fbp: payment.fbp,
        fbc: payment.fbc,
        clientUserAgent: payment.clientUserAgent,
        courseId: payment.courseId,
        courseTitle: payment.course?.title ?? null,
      });

      if (!sent) await this.releaseAdsClaim(paymentId);
    } catch (error) {
      this.logger.error(
        `Course is open but the sale was not reported to Meta for payment ${paymentId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      await this.releaseAdsClaim(paymentId);
    }
  }

  /** Puts the claim back, so a failed report is not remembered as a sent one. */
  private async releaseAdsClaim(paymentId: string): Promise<void> {
    try {
      await this.prisma.payment.updateMany({
        where: { id: paymentId },
        data: { capiReportedAt: null },
      });
    } catch {
      /** Nothing further to do: the course is open and the log already says what failed. */
    }
  }

  /**
   * Tells Brevo the sale happened, so the welcome chain stops selling.
   *
   * The chain ends in a letter with prices, sent a week after registration. Somebody who
   * bought on day two would get it anyway, and being sold a course you already paid for
   * reads as a company that does not know who you are. The purchase is the one fact that
   * has to reach Brevo in time.
   *
   * It is not gated on the cookie banner, unlike the Meta report above, and the
   * difference is not an oversight. That banner asks about advertising; this is the
   * contact record Brevo already holds for everyone who registers, kept accurate.
   * Stopping a sales letter is not advertising to somebody - it is the opposite.
   *
   * The attributes go in a second call on purpose. An attribute Brevo does not know
   * about is refused, and the event must not be lost over a field that was never
   * created: the event is what the automation branches on.
   */
  private async reportPurchaseToBrevo(paymentId: string): Promise<void> {
    if (!this.brevo.isConfigured()) return;

    try {
      const claimed = await this.prisma.payment.updateMany({
        where: { id: paymentId, brevoReportedAt: null },
        data: { brevoReportedAt: new Date() },
      });
      if (claimed.count === 0) return;

      const payment = await this.prisma.payment.findUnique({
        where: { id: paymentId },
        select: {
          orderReference: true,
          amount: true,
          currency: true,
          courseId: true,
          user: { select: { email: true } },
          course: { select: { title: true } },
        },
      });

      if (!payment?.user?.email) {
        this.logger.warn(
          `Payment ${paymentId} cannot be reported to Brevo: no email on the account`,
        );
        await this.releaseBrevoClaim(paymentId);
        return;
      }

      const sent = await this.brevo.trackEvent({
        email: payment.user.email,
        name: "purchase_completed",
        properties: {
          order_reference: payment.orderReference,
          course_id: payment.courseId,
          course_title: payment.course?.title ?? null,
          value: Number(payment.amount),
          currency: payment.currency.toUpperCase(),
        },
      });

      if (!sent) {
        await this.releaseBrevoClaim(paymentId);
        return;
      }

      /**
       * Best effort, and deliberately not undoing the claim when it fails.
       *
       * A filter on a contact attribute is easier to build in Brevo than one on an
       * event, so this is worth having - but the event has already landed, and
       * re-sending it later to fix an attribute would count the sale twice.
       */
      await this.brevo.upsertContact({
        email: payment.user.email,
        attributes: {
          HAS_PURCHASED: true,
          /** Brevo wants a date, not an ISO timestamp. */
          LAST_PURCHASE_DATE: new Date().toISOString().slice(0, 10),
        },
      });
    } catch (error) {
      this.logger.error(
        `Course is open but the sale was not reported to Brevo for payment ${paymentId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      await this.releaseBrevoClaim(paymentId);
    }
  }

  /** Puts the claim back, so a failed report is not remembered as a sent one. */
  private async releaseBrevoClaim(paymentId: string): Promise<void> {
    try {
      await this.prisma.payment.updateMany({
        where: { id: paymentId },
        data: { brevoReportedAt: null },
      });
    } catch {
      /** Nothing further to do: the course is open and the log already says what failed. */
    }
  }

  /**
   * Claims the right to report this purchase to Meta Ads, once.
   *
   * Returns what the pixel needs the first time it is asked for a paid order, and null
   * every time after - so a refresh of the success page, a second tab, the retry loop, or
   * the student opening the same link again tomorrow all report nothing. Meta counts a
   * purchase per event, not per order, so without this the campaign's revenue would grow
   * every time somebody reloaded.
   *
   * The claim is the `updateMany` itself: `purchase_reported_at: null` in the filter means
   * the database decides who was first, and two requests arriving together cannot both win.
   * Checking the column and then writing it would let them.
   *
   * Nothing is reported for an order that is not paid. The amount and currency come from
   * the payment row rather than from anything the browser said, and the currency is upper
   * cased because that is the only form Meta reads as ISO 4217 - it is stored lower case.
   */
  async claimPurchaseReport(orderReference: string): Promise<{
    value: number;
    currency: string;
    orderReference: string;
  } | null> {
    const claimed = await this.prisma.payment.updateMany({
      where: {
        orderReference,
        status: PAYMENT_STATUS.paid,
        purchaseReportedAt: null,
      },
      data: { purchaseReportedAt: new Date() },
    });

    if (claimed.count === 0) return null;

    const payment = await this.prisma.payment.findUnique({
      where: { orderReference },
      select: { amount: true, currency: true },
    });

    if (!payment) return null;

    return {
      value: Number(payment.amount),
      currency: payment.currency.toUpperCase(),
      orderReference,
    };
  }

  /** Фіксує неуспішний платіж; доступ не змінюється. */
  /**
   * Money given back, so the course goes back too.
   *
   * It used to only write a line in the log and leave the course open, which made a refund a
   * gift rather than a reversal. The access row is deleted rather than downgraded: a refund
   * undoes the purchase, and with no row left the student can start the free trial again, so
   * this puts them back exactly where they were before they paid.
   *
   * What it never touches is their progress. Lessons they finished stay finished, so buying
   * again picks up where they left off rather than starting the course over.
   */
  async markRefunded(orderReference: string): Promise<{ revoked: boolean }> {
    const payment = await this.prisma.payment.findUnique({
      where: { orderReference },
    });

    if (!payment) {
      this.logger.warn(
        `Payment for order ${orderReference} not found, nothing to take back`,
      );
      return { revoked: false };
    }

    const access = payment.courseId
      ? await this.prisma.userCourseAccess.findUnique({
          where: {
            userId_courseId: {
              userId: payment.userId,
              courseId: payment.courseId,
            },
          },
        })
      : null;

    /**
     * Only the access this very payment bought.
     *
     * A student who was refunded once and bought again holds access from the newer payment,
     * and a teacher may have opened the course by hand. Neither is this refund's to take.
     */
    const revokes = access != null && access.paymentId === payment.id;

    await this.prisma.$transaction(async (tx) => {
      if (payment.status !== PAYMENT_STATUS.refunded) {
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: PAYMENT_STATUS.refunded },
        });
      }
      if (revokes && access) {
        await tx.userCourseAccess.delete({ where: { id: access.id } });
      }
    });

    if (revokes) {
      this.logger.log(
        `Course ${payment.courseId} closed again for user ${payment.userId} after refund of order ${orderReference}`,
      );
      /**
       * Only when the course really closed, and only on the pass that closed it. A course
       * that vanishes from "My learning" with no word reads as a fault rather than as the
       * refund the student asked for.
       */
      await this.announceRefund(payment.id, payment.userId, payment.courseId!);
    } else {
      this.logger.log(
        `Order ${orderReference} refunded; access was not this payment's to take, left as it is`,
      );
    }

    return { revoked: revokes };
  }

  async markFailed(orderReference: string, reason?: string): Promise<void> {
    const updated = await this.prisma.payment.updateMany({
      where: { orderReference, status: PAYMENT_STATUS.pending },
      data: { status: PAYMENT_STATUS.failed },
    });

    if (updated.count > 0) {
      this.logger.log(
        `Payment ${orderReference} marked as failed${reason ? `: ${reason}` : ""}`,
      );
    }
  }
}
