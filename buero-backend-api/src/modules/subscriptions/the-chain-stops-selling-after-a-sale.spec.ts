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

/**
 * Telling Brevo about the sale, so the welcome chain stops selling.
 *
 * The chain ends in a letter with prices, a week after registration. Somebody who bought
 * on day two would get it anyway, and being sold a course you already paid for reads as a
 * company that has no idea who you are. The purchase is the one fact that has to reach
 * Brevo in time for that letter not to go.
 *
 * It follows the same shape as the Meta report beside it - claim the right to send, send,
 * put the claim back if the sending failed - because the failure it is guarding against
 * is the same: `markPaid` runs from the webhook and again when the student returns to the
 * success page.
 */
describe("the welcome chain stops selling once the course is bought", () => {
  let service: PaymentFulfillmentService;
  let brevo: {
    isConfigured: jest.Mock;
    trackEvent: jest.Mock;
    upsertContact: jest.Mock;
  };
  let prisma: Record<string, never> & Record<string, unknown>;

  const userId = "11111111-1111-1111-1111-111111111111";
  const courseId = "22222222-2222-2222-2222-222222222222";
  const paymentId = "33333333-3333-3333-3333-333333333333";
  const orderReference = "bd-1700000000000-abcd1234";

  /** Whatever the banner was told, unless a test says otherwise. */
  let consent: string | null = ADS_CONSENT.granted;
  /** The claim is real state: taken once, refused after. */
  let brevoClaimTaken = false;

  const paid = () =>
    service.markPaid({ orderReference, amount: 30, currency: "EUR" });

  /** The Brevo read asks for the order but not for any of Meta's cookies. */
  const wantsBrevoFields = (args: { select?: Record<string, unknown> }) =>
    Boolean(args.select?.orderReference) && !("fbp" in (args.select ?? {}));

  beforeEach(async () => {
    consent = ADS_CONSENT.granted;
    brevoClaimTaken = false;

    prisma = {
      payment: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn((args: { select?: Record<string, unknown> }) => {
          if (args.select?.adsConsent) {
            return Promise.resolve({ adsConsent: consent });
          }
          if (wantsBrevoFields(args)) {
            return Promise.resolve({
              orderReference,
              amount: 30,
              currency: "eur",
              courseId,
              user: { email: "anna@example.com" },
              course: { title: "Ich kann das! Німецька щодня" },
            });
          }
          return Promise.resolve(
            args.select
              ? { amount: 30, currency: "eur" }
              : { id: paymentId, userId, courseId, status: "pending" },
          );
        }),
        update: jest.fn(),
        updateMany: jest.fn((args: { data?: Record<string, unknown> }) => {
          const claimingBrevo =
            args.data !== undefined && "brevoReportedAt" in args.data;
          if (!claimingBrevo) return Promise.resolve({ count: 1 });
          if (args.data?.brevoReportedAt === null) {
            brevoClaimTaken = false;
            return Promise.resolve({ count: 1 });
          }
          if (brevoClaimTaken) return Promise.resolve({ count: 0 });
          brevoClaimTaken = true;
          return Promise.resolve({ count: 1 });
        }),
      },
      userCourseAccess: {
        upsert: jest.fn(),
        findUnique: jest.fn().mockResolvedValue(null),
        delete: jest.fn(),
      },
      user: {
        findUnique: jest.fn().mockResolvedValue({
          email: "anna@example.com",
          name: "Anna",
          language: "uk",
        }),
      },
      course: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ title: "Ich kann das! Німецька щодня" }),
      },
      $transaction: jest.fn((callback: (tx: unknown) => unknown) =>
        callback(prisma),
      ),
    } as unknown as typeof prisma;

    brevo = {
      isConfigured: jest.fn(() => true),
      trackEvent: jest.fn().mockResolvedValue(true),
      upsertContact: jest.fn().mockResolvedValue(true),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentFulfillmentService,
        { provide: PrismaService, useValue: prisma as unknown as PrismaService },
        {
          provide: WayForPayService,
          useValue: {
            isConfigured: jest.fn(() => true),
            checkStatus: jest.fn(),
            isApproved: jest.fn((s: string) => s === "Approved"),
            isPendingStatus: jest.fn((s: string) => s === "InProcessing"),
          },
        },
        {
          provide: MailerService,
          useValue: {
            send: jest.fn().mockResolvedValue(undefined),
            resolveLogo: jest.fn().mockReturnValue({ logoUrl: "https://x.png" }),
            getSiteUrl: jest.fn().mockReturnValue("https://buro-de.com"),
          } as unknown as MailerService,
        },
        {
          /** Meta has its own spec; nothing here is about it. */
          provide: MetaConversionsService,
          useValue: {
            isConfigured: jest.fn(() => false),
            sendPurchase: jest.fn(),
          },
        },
        { provide: BrevoService, useValue: brevo },
      ],
    }).compile();

    service = module.get(PaymentFulfillmentService);
  });

  it("tells Brevo the purchase happened", async () => {
    await paid();

    expect(brevo.trackEvent).toHaveBeenCalledTimes(1);
    expect(brevo.trackEvent.mock.calls[0][0]).toMatchObject({
      email: "anna@example.com",
      name: "purchase_completed",
    });
  });

  /** Which course and how much, so a later letter can speak about the right one. */
  it("says what was bought and for how much", async () => {
    await paid();

    expect(brevo.trackEvent.mock.calls[0][0].properties).toMatchObject({
      order_reference: orderReference,
      course_id: courseId,
      course_title: "Ich kann das! Німецька щодня",
      value: 30,
      currency: "EUR",
    });
  });

  /**
   * The webhook and the success page both call `markPaid`, and a purchase counted twice
   * would be a second sale that never happened.
   */
  it("sends it once, however many times the sale is confirmed", async () => {
    await paid();
    await paid();
    await paid();

    expect(brevo.trackEvent).toHaveBeenCalledTimes(1);
  });

  /**
   * The difference from the Meta report next to it, and it is deliberate.
   *
   * The cookie banner asks about advertising. This is the contact record Brevo already
   * holds for everyone who registers, kept accurate - and what it is used for is to stop
   * a sales letter, which is the opposite of advertising to somebody.
   */
  it("sends it even when the student refused advertising cookies", async () => {
    consent = ADS_CONSENT.denied;

    await paid();

    expect(brevo.trackEvent).toHaveBeenCalledTimes(1);
  });

  it("sends it when the banner was never answered", async () => {
    consent = null;

    await paid();

    expect(brevo.trackEvent).toHaveBeenCalledTimes(1);
  });

  /** A sale Brevo would not take is a sale it has to be offered again. */
  it("puts the claim back when Brevo refuses the event", async () => {
    brevo.trackEvent.mockResolvedValue(false);

    await paid();

    expect(brevoClaimTaken).toBe(false);
  });

  it("marks the contact as someone who has bought", async () => {
    await paid();

    expect(brevo.upsertContact).toHaveBeenCalledTimes(1);
    expect(brevo.upsertContact.mock.calls[0][0].attributes).toMatchObject({
      HAS_PURCHASED: true,
    });
  });

  /**
   * The attributes are a convenience; the event is the thing the automation branches on.
   * Re-sending the event later to fix an attribute would count the sale twice, so a
   * refused attribute is left refused.
   */
  it("keeps the event when only the attributes are refused", async () => {
    brevo.upsertContact.mockResolvedValue(false);

    await paid();

    expect(brevo.trackEvent).toHaveBeenCalledTimes(1);
    expect(brevoClaimTaken).toBe(true);
  });

  it("does nothing at all when Brevo is not set up", async () => {
    brevo.isConfigured.mockReturnValue(false);

    await paid();

    expect(brevo.trackEvent).not.toHaveBeenCalled();
    expect(brevo.upsertContact).not.toHaveBeenCalled();
  });

  /**
   * The course is open and the money has moved. Brevo falling over must not undo either,
   * and must not make the webhook retry a fulfilment that already happened.
   */
  it("still opens the course when Brevo throws", async () => {
    brevo.trackEvent.mockRejectedValue(new Error("Brevo down"));

    await expect(paid()).resolves.toEqual({ granted: true });
    expect(brevoClaimTaken).toBe(false);
  });
});
