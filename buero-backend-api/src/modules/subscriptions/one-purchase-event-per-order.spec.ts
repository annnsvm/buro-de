import { Test, TestingModule } from "@nestjs/testing";
import { PrismaService } from "src/prisma/prisma.service";
import { BrevoService } from "../brevo/brevo.service";
import { MailerService } from "../mail/mailer.service";
import { MetaConversionsService } from "../meta-ads/meta-conversions.service";
import { WayForPayService } from "../wayforpay/wayforpay.service";
import { PaymentFulfillmentService } from "./payment-fulfillment.service";

/**
 * One Purchase event per paid order, and none for anything else.
 *
 * Meta counts a purchase per event it receives, not per order, so an event sent twice
 * doubles the revenue a campaign appears to have earned and the cost per purchase it is
 * judged by. The success page is the worst possible place to trust: the student lands on
 * it, it polls while WayForPay makes up its mind, and the address with the orderReference
 * in it stays in their history to be opened again whenever.
 *
 * So whether the event may be sent is not the browser's to decide. The server hands the
 * numbers over once and records that it did.
 */
describe("reporting a purchase to the ads", () => {
  let service: PaymentFulfillmentService;
  let prisma: {
    payment: { updateMany: jest.Mock; findUnique: jest.Mock };
  };

  const orderReference = "bd-1700000000000-abcd1234";

  /** What the claim was asked to write, and under what condition. */
  const claimCall = () => prisma.payment.updateMany.mock.calls[0]?.[0];

  beforeEach(async () => {
    prisma = {
      payment: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue({
          amount: "49.90",
          currency: "eur",
        }),
      },
    };

    const mod: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentFulfillmentService,
        { provide: PrismaService, useValue: prisma as unknown as PrismaService },
        {
          provide: WayForPayService,
          useValue: { isConfigured: jest.fn(() => false) },
        },
        {
          /** Nothing is sent to Meta from these tests; that has its own spec. */
          provide: MetaConversionsService,
          useValue: {
            isConfigured: jest.fn(() => false),
            sendPurchase: jest.fn(),
          },
        },
        {
          /** Nothing goes to Brevo from these tests either; it has its own spec. */
          provide: BrevoService,
          useValue: {
            isConfigured: jest.fn(() => false),
            trackEvent: jest.fn(),
            upsertContact: jest.fn(),
          },
        },
        {
          provide: MailerService,
          useValue: {
            send: jest.fn(),
            resolveLogo: jest.fn(() => ({ logoUrl: "" })),
            getSiteUrl: jest.fn(() => "https://buro-de.com"),
          },
        },
      ],
    }).compile();

    service = mod.get(PaymentFulfillmentService);
  });

  describe("the first time it is asked", () => {
    it("hands over what the pixel needs", async () => {
      const purchase = await service.claimPurchaseReport(orderReference);

      expect(purchase).toEqual({
        value: 49.9,
        currency: "EUR",
        orderReference,
      });
    });

    /**
     * Meta reads the currency as ISO 4217, which is upper case. It is stored lower case,
     * so sending the column as it is would have Meta discard the value and the campaign
     * would show a purchase worth nothing.
     */
    it("sends the currency in the only case Meta reads", async () => {
      prisma.payment.findUnique.mockResolvedValue({
        amount: "10.00",
        currency: "uah",
      });

      const purchase = await service.claimPurchaseReport(orderReference);

      expect(purchase?.currency).toBe("UAH");
    });

    /** The sum is a Prisma Decimal, which arrives as a string and is not a number yet. */
    it("sends the amount as a number", async () => {
      const purchase = await service.claimPurchaseReport(orderReference);

      expect(typeof purchase?.value).toBe("number");
    });
  });

  describe("every time after", () => {
    it("reports nothing once the order has been reported", async () => {
      prisma.payment.updateMany.mockResolvedValue({ count: 0 });

      expect(await service.claimPurchaseReport(orderReference)).toBeNull();
    });

    /**
     * The claim has to be the write itself. Reading the column and then writing it would
     * let two tabs, or the poll and a refresh arriving together, both find it empty and
     * both report the same purchase.
     */
    it("lets the database decide who was first", async () => {
      await service.claimPurchaseReport(orderReference);

      expect(claimCall()?.where).toMatchObject({
        orderReference,
        purchaseReportedAt: null,
      });
      expect(claimCall()?.data?.purchaseReportedAt).toBeInstanceOf(Date);
    });
  });

  describe("orders that were not paid", () => {
    /**
     * The marketer's rule, kept where it cannot be bypassed: a cancelled, declined or
     * unfinished payment never produces the event, however the page was reached.
     */
    it("asks only for paid orders", async () => {
      await service.claimPurchaseReport(orderReference);

      expect(claimCall()?.where?.status).toBe("paid");
    });

    it("reports nothing when no paid order matches", async () => {
      prisma.payment.updateMany.mockResolvedValue({ count: 0 });

      expect(await service.claimPurchaseReport(orderReference)).toBeNull();
      expect(prisma.payment.findUnique).not.toHaveBeenCalled();
    });

    /** The row was deleted between the claim and the read; nothing to report. */
    it("reports nothing when the payment has gone", async () => {
      prisma.payment.findUnique.mockResolvedValue(null);

      expect(await service.claimPurchaseReport(orderReference)).toBeNull();
    });
  });
});
