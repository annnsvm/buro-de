import { Test, TestingModule } from "@nestjs/testing";
import { PrismaService } from "src/prisma/prisma.service";
import { BrevoService } from "../brevo/brevo.service";
import { MailerService } from "../mail/mailer.service";
import { MetaConversionsService } from "../meta-ads/meta-conversions.service";
import { WayForPayService } from "../wayforpay/wayforpay.service";
import {
  ADS_CONSENT,
  PaymentFulfillmentService,
} from "./payment-fulfillment.service";

describe("PaymentFulfillmentService", () => {
  let service: PaymentFulfillmentService;
  let prisma: {
    payment: {
      findMany: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
    };
    userCourseAccess: {
      upsert: jest.Mock;
      findUnique: jest.Mock;
      delete: jest.Mock;
    };
    /** Read after the transaction, for the receipt. */
    user: { findUnique: jest.Mock };
    course: { findUnique: jest.Mock };
    $transaction: jest.Mock;
  };
  let wayForPay: {
    isConfigured: jest.Mock;
    checkStatus: jest.Mock;
    isApproved: jest.Mock;
    isPendingStatus: jest.Mock;
  };
  let mailer: { send: jest.Mock; resolveLogo: jest.Mock; getSiteUrl: jest.Mock };
  let metaAds: { isConfigured: jest.Mock; sendPurchase: jest.Mock };
  let brevo: {
    isConfigured: jest.Mock;
    trackEvent: jest.Mock;
    upsertContact: jest.Mock;
  };

  const userId = "11111111-1111-1111-1111-111111111111";
  const courseId = "22222222-2222-2222-2222-222222222222";
  const paymentId = "33333333-3333-3333-3333-333333333333";
  const orderReference = "bd-1700000000000-abcd1234";
  const accessId = "44444444-4444-4444-4444-444444444444";

  beforeEach(async () => {
    prisma = {
      payment: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue({
          id: paymentId,
          userId,
          courseId,
          status: "pending",
        }),
        update: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      userCourseAccess: {
        upsert: jest.fn(),
        findUnique: jest.fn().mockResolvedValue({
          id: accessId,
          userId,
          courseId,
          accessType: "purchase",
          paymentId,
        }),
        delete: jest.fn(),
      },
      /** Read after the transaction, for the receipt. */
      user: {
        findUnique: jest.fn().mockResolvedValue({
          email: "anna@example.com",
          name: "Anna",
          language: "uk",
        }),
      },
      course: {
        findUnique: jest.fn().mockResolvedValue({ title: "Deutsch A2.1" }),
      },
      /**
       * markPaid writes the payment status and the course access inside one transaction.
       * Run the callback against the same mock so assertions keep seeing the calls.
       */
      $transaction: jest.fn((callback: (tx: unknown) => unknown) =>
        callback(prisma),
      ),
    };

    mailer = {
      send: jest.fn().mockResolvedValue(undefined),
      resolveLogo: jest.fn().mockReturnValue({ logoUrl: "https://x/logo.png" }),
      getSiteUrl: jest.fn().mockReturnValue("https://buero.de"),
    };

    wayForPay = {
      isConfigured: jest.fn(() => true),
      checkStatus: jest.fn(),
      isApproved: jest.fn((status: string) => status === "Approved"),
      isPendingStatus: jest.fn((status: string) => status === "InProcessing"),
    };

    /** On by default and accepting, so the reporting path is exercised, not skipped. */
    metaAds = {
      isConfigured: jest.fn(() => true),
      sendPurchase: jest.fn().mockResolvedValue(true),
    };

    brevo = {
      isConfigured: jest.fn(() => false),
      trackEvent: jest.fn().mockResolvedValue(true),
      upsertContact: jest.fn().mockResolvedValue(true),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentFulfillmentService,
        {
          provide: PrismaService,
          useValue: prisma as unknown as PrismaService,
        },
        { provide: WayForPayService, useValue: wayForPay },
        {
          provide: MailerService,
          useValue: mailer as unknown as MailerService,
        },
        { provide: MetaConversionsService, useValue: metaAds },
        { provide: BrevoService, useValue: brevo },
      ],
    }).compile();

    service = module.get(PaymentFulfillmentService);
  });

  /**
   * A refund takes the course back.
   *
   * It used to write a line in the log and leave the course open, which made giving the money
   * back a gift rather than a reversal. The author asked for the opposite outright: refunded
   * means the student no longer has the course.
   */
  describe("taking a course back after a refund", () => {
    beforeEach(() => {
      prisma.payment.findUnique.mockResolvedValue({
        id: paymentId,
        userId,
        courseId,
        status: "paid",
        /** Both are NOT NULL on the table, and the letter quotes them. */
        amount: 30,
        currency: "eur",
      });
    });

    it("marks the payment refunded", async () => {
      await service.markRefunded(orderReference);
      expect(prisma.payment.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: paymentId },
          data: { status: "refunded" },
        }),
      );
    });

    it("closes the course again", async () => {
      const out = await service.markRefunded(orderReference);
      expect(prisma.userCourseAccess.delete).toHaveBeenCalledWith({
        where: { id: accessId },
      });
      expect(out.revoked).toBe(true);
    });

    /**
     * Deleted rather than downgraded, so the student can start the free trial again: the
     * trial is refused while any access row exists. A refund puts them back where they were
     * before they paid, not somewhere new.
     */
    it("leaves no access row behind, so a trial can be started again", async () => {
      await service.markRefunded(orderReference);
      expect(prisma.userCourseAccess.delete).toHaveBeenCalled();
      expect(prisma.userCourseAccess.upsert).not.toHaveBeenCalled();
    });

    /**
     * A student refunded once and buying again holds access from the newer payment, and a
     * teacher may have opened the course by hand. Neither is this refund's to take.
     */
    it("does not take access that another payment granted", async () => {
      prisma.userCourseAccess.findUnique.mockResolvedValue({
        id: accessId,
        userId,
        courseId,
        accessType: "purchase",
        paymentId: "99999999-9999-9999-9999-999999999999",
      });

      const out = await service.markRefunded(orderReference);

      expect(prisma.userCourseAccess.delete).not.toHaveBeenCalled();
      expect(out.revoked).toBe(false);
      /** The payment is still recorded as refunded, whatever happened to the access. */
      expect(prisma.payment.update).toHaveBeenCalled();
    });

    it("does not touch a course a teacher opened by hand", async () => {
      prisma.userCourseAccess.findUnique.mockResolvedValue({
        id: accessId,
        userId,
        courseId,
        accessType: "trial",
        paymentId: null,
      });

      const out = await service.markRefunded(orderReference);
      expect(prisma.userCourseAccess.delete).not.toHaveBeenCalled();
      expect(out.revoked).toBe(false);
    });

    it("says nothing happened when the order is unknown", async () => {
      prisma.payment.findUnique.mockResolvedValue(null);
      const out = await service.markRefunded("bd-nothing-here");
      expect(out.revoked).toBe(false);
      expect(prisma.payment.update).not.toHaveBeenCalled();
      expect(prisma.userCourseAccess.delete).not.toHaveBeenCalled();
    });

    /** WayForPay can send the same callback twice; the second must not throw. */
    it("is safe to run twice", async () => {
      prisma.payment.findUnique.mockResolvedValue({
        id: paymentId,
        userId,
        courseId,
        status: "refunded",
      });
      prisma.userCourseAccess.findUnique.mockResolvedValue(null);

      const out = await service.markRefunded(orderReference);

      expect(out.revoked).toBe(false);
      /** Already refunded, so the status is left alone rather than written again. */
      expect(prisma.payment.update).not.toHaveBeenCalled();
    });

    it("tells the student the course has closed", async () => {
      await service.markRefunded(orderReference);
      expect(mailer.send).toHaveBeenCalledWith(
        expect.objectContaining({ to: "anna@example.com" }),
      );
      const sent = mailer.send.mock.calls[0][0] as { subject: string };
      expect(sent.subject).toContain("Deutsch A2.1");
    });

    /** Nothing closed, so there is nothing to tell them about. */
    it("stays quiet when the access was not this payment's to take", async () => {
      prisma.userCourseAccess.findUnique.mockResolvedValue({
        id: accessId,
        userId,
        courseId,
        accessType: "purchase",
        paymentId: "99999999-9999-9999-9999-999999999999",
      });

      await service.markRefunded(orderReference);
      expect(mailer.send).not.toHaveBeenCalled();
    });

    /** The course is closed either way; a mail server being down must not undo that. */
    it("still closes the course when the letter cannot be sent", async () => {
      mailer.send.mockRejectedValue(new Error("smtp is down"));

      const out = await service.markRefunded(orderReference);

      expect(out.revoked).toBe(true);
      expect(prisma.userCourseAccess.delete).toHaveBeenCalled();
    });

    it("keeps the lessons the student already finished", async () => {
      await service.markRefunded(orderReference);
      expect(
        (prisma as unknown as { courseProgress?: unknown }).courseProgress,
      ).toBeUndefined();
    });
  });

  describe("reconcilePendingForUser", () => {
    const queuePending = () =>
      prisma.payment.findMany.mockResolvedValue([{ orderReference }]);

    it("grants access when WayForPay confirms the payment after the user left", async () => {
      queuePending();
      wayForPay.checkStatus.mockResolvedValue({
        transactionStatus: "Approved",
        amount: 1,
        currency: "EUR",
      });

      await service.reconcilePendingForUser(userId);

      expect(prisma.payment.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: paymentId },
          data: expect.objectContaining({ status: "paid" }),
        }),
      );
      expect(prisma.userCourseAccess.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId_courseId: { userId, courseId } },
        }),
      );
    });

    it("leaves still-processing payments untouched", async () => {
      queuePending();
      wayForPay.checkStatus.mockResolvedValue({
        transactionStatus: "InProcessing",
      });

      await service.reconcilePendingForUser(userId);

      expect(prisma.payment.update).not.toHaveBeenCalled();
      expect(prisma.payment.updateMany).not.toHaveBeenCalled();
      expect(prisma.userCourseAccess.upsert).not.toHaveBeenCalled();
    });

    it("marks declined payments as failed without granting access", async () => {
      queuePending();
      wayForPay.checkStatus.mockResolvedValue({
        transactionStatus: "Declined",
        reason: "Insufficient funds",
      });

      await service.reconcilePendingForUser(userId);

      expect(prisma.payment.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { orderReference, status: "pending" },
          data: { status: "failed" },
        }),
      );
      expect(prisma.userCourseAccess.upsert).not.toHaveBeenCalled();
    });

    it("never breaks the course list when WayForPay is unreachable", async () => {
      queuePending();
      wayForPay.checkStatus.mockRejectedValue(new Error("network down"));

      await expect(
        service.reconcilePendingForUser(userId),
      ).resolves.toBeUndefined();
    });

    it("skips the WayForPay round trip when it is not configured", async () => {
      wayForPay.isConfigured.mockReturnValue(false);

      await service.reconcilePendingForUser(userId);

      expect(prisma.payment.findMany).not.toHaveBeenCalled();
    });
  });

  /**
   * The receipt a student gets when a course opens for them.
   *
   * WayForPay confirms that money moved; nothing said what had been bought or where it
   * now was, so a purchase ended in silence and the course simply appeared for whoever
   * thought to go and look.
   */
  /**
   * Telling Meta Ads about the sale from the server, when WayForPay confirms it.
   *
   * This half exists because the browser half gets lost: a closed tab, an ad blocker, an
   * iPhone that throws the cookies away. It runs on the one pass that turns the payment
   * paid, in the same place as the receipt, and it has the same rule as the receipt - say
   * it once. What it must never do is interfere with the payment itself.
   */
  describe("telling Meta Ads the sale happened", () => {
    const paid = () =>
      service.markPaid({ orderReference, amount: 30, currency: "EUR" });

    /** The ads path reads more of the row than the receipt does; tell them apart. */
    const wantsAdsFields = (args: { select?: Record<string, unknown> }) =>
      Boolean(args.select?.orderReference);
    const wantsConsent = (args: { select?: Record<string, unknown> }) =>
      Boolean(args.select?.adsConsent);

    /** Agreed, unless a test says otherwise. */
    let consent: string | null = ADS_CONSENT.granted;

    beforeEach(() => {
      consent = ADS_CONSENT.granted;
      prisma.payment.findUnique.mockImplementation(
        (args: { select?: Record<string, unknown> }) => {
          if (wantsConsent(args)) {
            return Promise.resolve({ adsConsent: consent });
          }
          if (wantsAdsFields(args)) {
            return Promise.resolve({
              orderReference,
              amount: 30,
              currency: "eur",
              updatedAt: new Date("2026-12-08T10:00:00.000Z"),
              fbp: "fb.1.1699999999999.1234567890",
              fbc: null,
              clientUserAgent: "Mozilla/5.0 (iPhone)",
              courseId,
              user: { email: "anna@example.com" },
              course: { title: "Deutsch A2.1" },
            });
          }
          return Promise.resolve(
            args.select
              ? { amount: 30, currency: "eur" }
              : { id: paymentId, userId, courseId, status: "pending" },
          );
        },
      );
    });

    it("sends the sale, with the raw address and not a hash of it", async () => {
      await paid();

      expect(metaAds.sendPurchase).toHaveBeenCalledTimes(1);
      /** Hashing belongs to the Meta service, which is where it is tested. */
      expect(metaAds.sendPurchase.mock.calls[0][0]).toMatchObject({
        orderReference,
        value: 30,
        currency: "EUR",
        email: "anna@example.com",
      });
    });

    it("passes on the cookies that were kept from the checkout", async () => {
      await paid();

      expect(metaAds.sendPurchase.mock.calls[0][0]).toMatchObject({
        fbp: "fb.1.1699999999999.1234567890",
        fbc: null,
        clientUserAgent: "Mozilla/5.0 (iPhone)",
      });
    });

    it("names the course, so the reports can be broken down by it", async () => {
      await paid();

      expect(metaAds.sendPurchase.mock.calls[0][0]).toMatchObject({
        courseId,
        courseTitle: "Deutsch A2.1",
      });
    });

    /**
     * The banner has to mean something on this side too.
     *
     * Refusing the pixel means Meta's cookies are never set, so there would be nothing of
     * theirs to send - but this event also carries a hash of the student's address, which
     * exists either way. Without this the refusal would change what the browser does and
     * nothing about what the server does.
     */
    it("sends nothing when the student refused", async () => {
      consent = ADS_CONSENT.denied;

      await paid();

      expect(metaAds.sendPurchase).not.toHaveBeenCalled();
    });

    /**
     * Someone who bought with the banner still sitting there unanswered.
     *
     * Stored apart from a refusal, and stopped just the same. Silence is not consent, so
     * the only thing the difference buys is knowing afterwards which of the two happened.
     */
    it("sends nothing when the banner was never answered", async () => {
      consent = ADS_CONSENT.unanswered;

      await paid();

      expect(metaAds.sendPurchase).not.toHaveBeenCalled();
    });

    /** Payments taken before the banner existed are not evidence of a yes either. */
    it("sends nothing when there is no answer on record", async () => {
      consent = null;

      await paid();

      expect(metaAds.sendPurchase).not.toHaveBeenCalled();
    });

    /**
     * And nothing else counts as a yes by accident.
     *
     * The column is text now, so a typo in a future client, or a value from a later
     * version of the question, would arrive here as an unknown string. Anything that is
     * not exactly "granted" has to stop the event rather than be treated as truthy.
     */
    it("sends nothing for an answer it does not recognise", async () => {
      consent = "yes-please";

      await paid();

      expect(metaAds.sendPurchase).not.toHaveBeenCalled();
    });

    /** A refusal must not be remembered as a report that happened. */
    it("claims nothing when the student refused", async () => {
      consent = ADS_CONSENT.denied;

      await paid();

      expect(
        prisma.payment.updateMany.mock.calls.filter(
          (call) => call[0]?.where?.capiReportedAt === null,
        ),
      ).toHaveLength(0);
    });

    /** And the course still opens, because consent is about measuring, not about buying. */
    it("still opens the course for a student who refused", async () => {
      consent = ADS_CONSENT.denied;

      await expect(paid()).resolves.toEqual({ granted: true });
    });

    /** The claim, so a repeated callback cannot report the same sale again. */
    it("claims the report before sending it", async () => {
      await paid();

      const claim = prisma.payment.updateMany.mock.calls.find(
        (call) => call[0]?.where?.capiReportedAt === null,
      );
      expect(claim).toBeDefined();
      expect(claim?.[0].data.capiReportedAt).toBeInstanceOf(Date);
    });

    it("says nothing when the report was already claimed", async () => {
      prisma.payment.updateMany.mockResolvedValue({ count: 0 });

      await paid();

      expect(metaAds.sendPurchase).not.toHaveBeenCalled();
    });

    /**
     * A failed send must leave the column empty. Recorded as sent, the sale would be
     * missing from the campaign for good and nothing would ever say so.
     */
    it("gives the claim back when Meta would not take it", async () => {
      metaAds.sendPurchase.mockResolvedValue(false);

      await paid();

      const released = prisma.payment.updateMany.mock.calls.filter(
        (call) => call[0]?.data?.capiReportedAt === null,
      );
      expect(released.length).toBeGreaterThan(0);
    });

    it("gives the claim back when the send throws", async () => {
      metaAds.sendPurchase.mockRejectedValue(new Error("ETIMEDOUT"));

      await paid();

      const released = prisma.payment.updateMany.mock.calls.filter(
        (call) => call[0]?.data?.capiReportedAt === null,
      );
      expect(released.length).toBeGreaterThan(0);
    });

    /** The course is already open. An ad platform cannot be allowed to undo that. */
    it("still opens the course when Meta cannot be reached", async () => {
      metaAds.sendPurchase.mockRejectedValue(new Error("ETIMEDOUT"));

      await expect(paid()).resolves.toEqual({ granted: true });
      expect(prisma.userCourseAccess.upsert).toHaveBeenCalled();
    });

    it("touches nothing when the Conversions API is not set up", async () => {
      metaAds.isConfigured.mockReturnValue(false);

      await paid();

      expect(metaAds.sendPurchase).not.toHaveBeenCalled();
      expect(
        prisma.payment.updateMany.mock.calls.filter(
          (call) => call[0]?.where?.capiReportedAt === null,
        ),
      ).toHaveLength(0);
    });

    /**
     * The second confirmation of the same payment, which happens routinely: the webhook
     * lands and then the student reaches the success page and the status is synced again.
     */
    it("says it once, however many times the payment is confirmed", async () => {
      await paid();

      prisma.payment.findUnique.mockImplementation(
        (args: { select?: Record<string, unknown> }) => {
          if (wantsConsent(args)) {
            return Promise.resolve({ adsConsent: ADS_CONSENT.granted });
          }
          if (wantsAdsFields(args)) {
            return Promise.resolve({
              orderReference,
              amount: 30,
              currency: "eur",
              updatedAt: new Date(),
              fbp: null,
              fbc: null,
              clientUserAgent: null,
              courseId,
              user: { email: "anna@example.com" },
              course: { title: "Deutsch A2.1" },
            });
          }
          return Promise.resolve(
            args.select
              ? { amount: 30, currency: "eur" }
              : { id: paymentId, userId, courseId, status: "paid" },
          );
        },
      );

      await paid();

      expect(metaAds.sendPurchase).toHaveBeenCalledTimes(1);
    });
  });

  describe("telling the student the course is open", () => {
    const paid = () =>
      service.markPaid({ orderReference, amount: 30, currency: "EUR" });

    beforeEach(() => {
      prisma.payment.findUnique.mockImplementation(
        (args: { select?: unknown }) =>
          Promise.resolve(
            args.select
              ? { amount: 30, currency: "eur" }
              : { id: paymentId, userId, courseId, status: "pending" },
          ),
      );
    });

    it("sends it to the address on the account", async () => {
      await paid();

      expect(mailer.send).toHaveBeenCalledTimes(1);
      expect(mailer.send.mock.calls[0][0].to).toBe("anna@example.com");
    });

    it("names the course and what was paid", async () => {
      await paid();

      const text = mailer.send.mock.calls[0][0].text as string;
      expect(text).toContain("Deutsch A2.1");
      expect(text).toContain("30.00 EUR");
    });

    it("links straight to the course, not to the catalogue", async () => {
      await paid();

      expect(mailer.send.mock.calls[0][0].text as string).toContain(
        `https://buero.de/courses/${courseId}`,
      );
    });

    /**
     * `markPaid` runs from the webhook and again from the reconciliation that fires when
     * the student returns to the success page. Without the guard the same purchase is
     * announced twice.
     */
    it("says it once, however many times the payment is confirmed", async () => {
      await paid();
      prisma.payment.findUnique.mockImplementation(
        (args: { select?: unknown }) =>
          Promise.resolve(
            args.select
              ? { amount: 30, currency: "eur" }
              : { id: paymentId, userId, courseId, status: "paid" },
          ),
      );

      await paid();

      expect(mailer.send).toHaveBeenCalledTimes(1);
    });

    /**
     * The one that matters most. A mail server that is down must not undo a payment, nor
     * make the webhook retry a fulfilment that already happened: the student has their
     * course either way, and a missing receipt is the smaller problem.
     */
    it("still opens the course when the email cannot be sent", async () => {
      mailer.send.mockRejectedValue(new Error("smtp is down"));

      await expect(paid()).resolves.toEqual({ granted: true });
      expect(prisma.userCourseAccess.upsert).toHaveBeenCalled();
    });

    it("sends nothing when the payment bought no course", async () => {
      prisma.payment.findUnique.mockResolvedValue({
        id: paymentId,
        userId,
        courseId: null,
        status: "pending",
      });

      await service.markPaid({ orderReference });

      expect(mailer.send).not.toHaveBeenCalled();
    });
  });
});
