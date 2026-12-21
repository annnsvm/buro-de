import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "src/prisma/prisma.service";
import { WayForPayService } from "../wayforpay/wayforpay.service";
import type { CourseAccessResponseDto } from "./dto/course-access-response.dto";
import { CreateCheckoutDto } from "./dto/create-checkout.dto";
import {
  SyncCheckoutDto,
  type SyncCheckoutResult,
} from "./dto/sync-checkout.dto";
import {
  PAYMENT_STATUS,
  PaymentFulfillmentService,
} from "./payment-fulfillment.service";
import {
  paidSeatSince,
  priceToCharge,
} from "src/common/pricing/opening-offer";

/** Довгі User-Agent бувають, але зберігати більше немає сенсу. */
const USER_AGENT_MAX_LENGTH = 512;

@Injectable()
export class SubscriptionsService {
  private readonly logger = new Logger(SubscriptionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly wayForPay: WayForPayService,
    private readonly fulfillment: PaymentFulfillmentService,
  ) {}

  async createCheckoutSession(
    userId: string,
    dto: CreateCheckoutDto,
    /** Заголовок запиту студента. Meta вимагає його для подій website. */
    userAgent?: string,
  ): Promise<{ url: string; order_reference: string }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true },
    });
    if (!user) throw new NotFoundException("User not found");

    const course = await this.prisma.course.findUnique({
      where: { id: dto.course_id },
    });
    if (!course) throw new NotFoundException("Course not found");
    if (course.isPublished !== true) {
      throw new BadRequestException("Course is not published");
    }

    const materialsCount = await this.prisma.courseMaterial.count({
      where: { module: { courseId: dto.course_id } },
    });
    if (materialsCount < 1) {
      throw new BadRequestException(
        "Course is not available for purchase yet",
      );
    }

    const existingAccess = await this.prisma.userCourseAccess.findUnique({
      where: { userId_courseId: { userId, courseId: dto.course_id } },
    });
    if (existingAccess?.accessType === "purchase") {
      throw new ConflictException("You already own this course");
    }
    if (existingAccess?.accessType === "subscription") {
      throw new ConflictException(
        "You already have access to this course via subscription",
      );
    }
    // trial (активний або минулий) не блокує купівлю - після оплати доступ стане purchase

    /**
     * Ціна береться тут, у момент створення оплати, і рахується тим самим кодом, що й
     * ціна на картці. Поки місця за ціною відкриття є, людина платить її; коли вони
     * скінчилися - звичайну. Інакше сайт показував би одне число, а каса брала інше.
     */
    const seatsTaken = await this.prisma.userCourseAccess.count({
      where: {
        courseId: dto.course_id,
        ...paidSeatSince(course.openingStartedAt),
      },
    });
    const price = priceToCharge(course, seatsTaken);
    if (price == null || !Number.isFinite(price) || price <= 0) {
      this.logger.warn(`Checkout failed: course ${dto.course_id} has no price`);
      throw new BadRequestException(
        "Курс не має налаштованої ціни. Вкажіть ціну курсу перед публікацією.",
      );
    }

    const currency = this.wayForPay.getDefaultCurrency();
    const orderReference = this.wayForPay.generateOrderReference();

    const payment = await this.prisma.payment.create({
      data: {
        userId,
        courseId: dto.course_id,
        provider: "wayforpay",
        orderReference,
        amount: price,
        currency: currency.toLowerCase(),
        status: PAYMENT_STATUS.pending,
        /**
         * Знімається тут, бо це останній момент, коли студент розмовляє з нами
         * напряму. Далі він іде на WayForPay, а підтвердження оплати приходить
         * із їхніх серверів - без його cookie й без його браузера.
         */
        fbp: dto.fbp ?? null,
        fbc: dto.fbc ?? null,
        clientUserAgent: userAgent?.slice(0, USER_AGENT_MAX_LENGTH) ?? null,
        adsConsent: dto.ads_consent ?? null,
      },
    });

    try {
      const url = await this.wayForPay.createPaymentPageUrl({
        orderReference,
        orderDate: Math.floor(Date.now() / 1000),
        amount: price,
        currency,
        productName: course.title,
        productPrice: price,
        productCount: 1,
        returnUrl: this.wayForPay.getReturnUrl(),
        serviceUrl: this.wayForPay.getServiceUrl(),
        clientEmail: user.email,
        clientAccountId: userId,
      });

      return { url, order_reference: orderReference };
    } catch (err) {
      // Платіжна сторінка не створилась - pending-запис лише заважатиме наступній спробі
      await this.prisma.payment.delete({ where: { id: payment.id } });
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `Checkout failed for course ${dto.course_id}, user ${userId}: ${msg}`,
        err instanceof Error ? err.stack : undefined,
      );
      throw err;
    }
  }

  /**
   * Запасний шлях, коли студент повернувся раніше за callback:
   * питаємо статус у WayForPay і за потреби відкриваємо доступ.
   */
  async syncCheckout(
    userId: string,
    dto: SyncCheckoutDto,
  ): Promise<SyncCheckoutResult> {
    const payment = await this.prisma.payment.findUnique({
      where: { orderReference: dto.order_reference },
      select: { id: true, userId: true, status: true },
    });
    if (!payment || payment.userId !== userId) {
      throw new NotFoundException("Payment not found");
    }

    if (payment.status === PAYMENT_STATUS.paid) {
      await this.fulfillment.markPaid({ orderReference: dto.order_reference });
      return this.paidResult(dto.order_reference);
    }

    const result = await this.wayForPay.checkStatus(dto.order_reference);

    if (this.wayForPay.isApproved(result.transactionStatus)) {
      await this.fulfillment.markPaid({
        orderReference: dto.order_reference,
        amount: result.amount != null ? Number(result.amount) : undefined,
        currency: result.currency,
      });
      return this.paidResult(dto.order_reference);
    }

    if (this.wayForPay.isPendingStatus(result.transactionStatus)) {
      return { ok: false, status: PAYMENT_STATUS.pending };
    }

    await this.fulfillment.markFailed(dto.order_reference, result.reason);
    return { ok: false, status: PAYMENT_STATUS.failed };
  }

  /**
   * Оплачено - і, якщо цю оплату ще нікому не звітували, дані для події Purchase.
   *
   * `purchase` приходить рівно один раз на замовлення: далі claimPurchaseReport
   * віддає null, тож перезавантаження сторінки успіху вже нічого не надсилає.
   * Суму й валюту беремо з платежу, а не з того, що сказав браузер.
   */
  private async paidResult(orderReference: string): Promise<SyncCheckoutResult> {
    const purchase = await this.fulfillment.claimPurchaseReport(orderReference);

    return {
      ok: true,
      status: PAYMENT_STATUS.paid,
      ...(purchase && {
        purchase: {
          value: purchase.value,
          currency: purchase.currency,
          order_reference: purchase.orderReference,
        },
      }),
    };
  }

  async getMyCourseAccess(
    userId: string,
  ): Promise<CourseAccessResponseDto[]> {
    void this.fulfillment.reconcilePendingForUser(userId);

    const list = await this.prisma.userCourseAccess.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
    });

    return list.map((a) => ({
      id: a.id,
      course_id: a.courseId,
      access_type: a.accessType,
      // Trials do not expire, so no end date is reported.
      payment_id: a.paymentId ?? undefined,
      subscription_id: a.subscriptionId ?? undefined,
      created_at: a.createdAt,
    }));
  }
}
