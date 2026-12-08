import { INestApplication } from "@nestjs/common";
import { createHmac } from "crypto";
import request from "supertest";
import { PrismaService } from "src/prisma/prisma.service";
import { MetaConversionsService } from "src/modules/meta-ads/meta-conversions.service";
import { createE2eApp } from "./e2e-app.factory";
import { registerVerified } from "./helpers/register-verified";

function getSetCookieHeaders(headers: {
  "set-cookie"?: string | string[];
}): string[] {
  const raw = headers["set-cookie"];
  if (!raw) return [];
  return Array.isArray(raw) ? raw : [raw];
}

describe("Subscriptions & Billing (e2e, WayForPay)", () => {
  const password = "E2ePass123";
  const merchantAccount = process.env.WAYFORPAY_MERCHANT_ACCOUNT ?? "";
  const merchantSecret = process.env.WAYFORPAY_MERCHANT_SECRET ?? "";

  const suite = merchantSecret ? describe : describe.skip;

  suite("checkout → serviceUrl callback → access", () => {
    let app: INestApplication;
    let prisma: PrismaService;
    let userId: string;
    let courseId: string;
    let cookieHeader: string;
    /** The Purchase-event test buys a course of its own, so it needs an unbought one. */
    let adsCourseId: string;
    /** And the Conversions API test needs a third, for the same reason. */
    let capiCourseId: string;

    beforeAll(async () => {
      if (!process.env.DATABASE_URL) {
        throw new Error(
          "E2E: DATABASE_URL не задано. Вкажи .env з робочою PostgreSQL.",
        );
      }
      app = await createE2eApp({
        wayForPayMock: {
          createPaymentPageUrl: jest
            .fn()
            .mockResolvedValue("https://secure.wayforpay.com/page?vkh=e2e"),
        },
      });
      prisma = app.get(PrismaService);
    });

    afterAll(async () => {
      if (userId) {
        await prisma.userCourseAccess.deleteMany({ where: { userId } });
        await prisma.payment.deleteMany({ where: { userId } });
        await prisma.user.deleteMany({ where: { id: userId } });
      }
      if (courseId) {
        await prisma.course.deleteMany({ where: { id: courseId } });
      }
      if (adsCourseId) {
        await prisma.course.deleteMany({ where: { id: adsCourseId } });
      }
      if (capiCourseId) {
        await prisma.course.deleteMany({ where: { id: capiCourseId } });
      }
      await prisma.paymentWebhookEvent.deleteMany({
        where: { eventKey: { startsWith: "bd-" } },
      });
      await prisma.$disconnect();
      await app.close();
    });

    it("creates a pending payment, unlocks the course on callback and stays idempotent", async () => {
      const email = `sub_e2e_${Date.now()}_${Math.random().toString(36).slice(2)}@test.local`;
      const reg = await registerVerified(app, {
        email,
        password,
        role: "student",
        language: "en",
      });

      userId = reg.body.user.id;
      cookieHeader = getSetCookieHeaders(reg.headers)
        .map((c) => c.split(";")[0])
        .join("; ");

      const course = await prisma.course.create({
        data: {
          title: "E2E Subscriptions",
          language: "en",
          isPublished: true,
          price: 12.5,
          modules: {
            create: {
              title: "Module 1",
              orderIndex: 0,
              materials: {
                create: {
                  type: "text",
                  title: "Lesson 1",
                  content: { body: "hello" },
                  orderIndex: 0,
                },
              },
            },
          },
        },
      });
      courseId = course.id;

      const checkout = await request(app.getHttpServer())
        .post("/api/subscriptions/checkout")
        .set("Cookie", cookieHeader)
        .send({ course_id: courseId })
        .expect(201);

      expect(checkout.body.url).toBe("https://secure.wayforpay.com/page?vkh=e2e");
      const orderReference: string = checkout.body.order_reference;
      expect(orderReference).toEqual(expect.stringContaining("bd-"));

      const pending = await prisma.payment.findUnique({
        where: { orderReference },
      });
      expect(pending?.status).toBe("pending");

      const callback = {
        merchantAccount,
        orderReference,
        amount: 12.5,
        currency: "EUR",
        authCode: "12345",
        cardPan: "44**44",
        transactionStatus: "Approved",
        reasonCode: 1100,
      };
      const merchantSignature = createHmac("md5", merchantSecret)
        .update(
          [
            callback.merchantAccount,
            callback.orderReference,
            String(callback.amount),
            callback.currency,
            callback.authCode,
            callback.cardPan,
            callback.transactionStatus,
            String(callback.reasonCode),
          ].join(";"),
          "utf8",
        )
        .digest("hex");

      const postCallback = () =>
        request(app.getHttpServer())
          .post("/api/webhooks/wayforpay")
          .send({ ...callback, merchantSignature });

      const first = await postCallback().expect(201);
      expect(first.body).toMatchObject({ orderReference, status: "accept" });
      expect(first.body.signature).toEqual(expect.any(String));

      const paid = await prisma.payment.findUnique({
        where: { orderReference },
      });
      expect(paid?.status).toBe("paid");

      const access = await prisma.userCourseAccess.findUnique({
        where: { userId_courseId: { userId, courseId } },
      });
      expect(access?.accessType).toBe("purchase");

      await postCallback().expect(201);

      const events = await prisma.paymentWebhookEvent.count({
        where: { eventKey: { startsWith: orderReference } },
      });
      expect(events).toBe(1);
      const paymentsForOrder = await prisma.payment.count({
        where: { orderReference },
      });
      expect(paymentsForOrder).toBe(1);
    });

    it("rejects a callback with a broken signature", async () => {
      await request(app.getHttpServer())
        .post("/api/webhooks/wayforpay")
        .send({
          merchantAccount,
          orderReference: "bd-does-not-exist",
          amount: 1,
          currency: "EUR",
          transactionStatus: "Approved",
          reasonCode: 1100,
          merchantSignature: "deadbeef",
        })
        .expect(400);
    });

    it("returns the payment history with provider metadata", async () => {
      const payments = await request(app.getHttpServer())
        .get("/api/payments/me")
        .set("Cookie", cookieHeader)
        .expect(200);

      expect(payments.body.length).toBeGreaterThanOrEqual(1);
      expect(payments.body[0]).toMatchObject({
        user_id: userId,
        course_id: courseId,
        provider: "wayforpay",
        currency: "eur",
        status: "paid",
      });
    });

    it("redirects the browser from returnUrl to the frontend", async () => {
      const redirect = await request(app.getHttpServer())
        .post("/api/webhooks/wayforpay/return")
        .send({ orderReference: "bd-return-test", transactionStatus: "Approved" })
        .expect(303);

      expect(redirect.headers.location).toContain("/purchase/success");
      expect(redirect.headers.location).toContain("bd-return-test");
    });

    /**
     * Last in the file on purpose: it buys a second course, and the payment-history test
     * above reads the newest payment first.
     */
    /**
     * The Purchase event for Meta Ads goes out once per paid order, and the database is
     * what enforces it.
     *
     * The unit tests can only check that the claim asks the right question, because they
     * answer it themselves. Whether two requests can both be told yes is a property of
     * the column and the single UPDATE that sets it, so it is worth one real payment
     * against a real database.
     *
     * Meta counts a purchase per event, not per order. Reported twice, the campaign looks
     * twice as profitable as it is and its cost per sale half of what it is - and the
     * success page is reloaded, polled and reopened from history all the time.
     */
    it("hands the Purchase event over once per paid order and never again", async () => {
      const course = await prisma.course.create({
        data: {
          title: "E2E Purchase event",
          language: "en",
          isPublished: true,
          price: 24.5,
          modules: {
            create: {
              title: "Module 1",
              orderIndex: 0,
              materials: {
                create: {
                  type: "text",
                  title: "Lesson 1",
                  content: { body: "hello" },
                  orderIndex: 0,
                },
              },
            },
          },
        },
      });
      adsCourseId = course.id;

      const checkout = await request(app.getHttpServer())
        .post("/api/subscriptions/checkout")
        .set("Cookie", cookieHeader)
        .send({ course_id: adsCourseId })
        .expect(201);

      const orderReference: string = checkout.body.order_reference;

      /** Nothing to report while the money is still only promised. */
      const beforePayment = await request(app.getHttpServer())
        .post("/api/subscriptions/sync-checkout")
        .set("Cookie", cookieHeader)
        .send({ order_reference: orderReference });
      expect(beforePayment.body.purchase).toBeUndefined();

      const callback = {
        merchantAccount,
        orderReference,
        amount: 24.5,
        currency: "EUR",
        authCode: "54321",
        cardPan: "41**11",
        transactionStatus: "Approved",
        reasonCode: 1100,
      };
      const merchantSignature = createHmac("md5", merchantSecret)
        .update(
          [
            callback.merchantAccount,
            callback.orderReference,
            String(callback.amount),
            callback.currency,
            callback.authCode,
            callback.cardPan,
            callback.transactionStatus,
            String(callback.reasonCode),
          ].join(";"),
          "utf8",
        )
        .digest("hex");

      await request(app.getHttpServer())
        .post("/api/webhooks/wayforpay")
        .send({ ...callback, merchantSignature })
        .expect(201);

      const sync = () =>
        request(app.getHttpServer())
          .post("/api/subscriptions/sync-checkout")
          .set("Cookie", cookieHeader)
          .send({ order_reference: orderReference });

      /**
       * Three at once, before anything has been reported - the success page polling while
       * the student also refreshes it, or opens it in a second tab.
       *
       * This is the case a check-then-write loses: all three would read an empty column
       * before any of them filled it, and all three would be told to report the sale. It
       * has to come first in this test, because once the claim is spent every later
       * request is refused for the ordinary reason and the race is no longer being tested.
       */
      const together = await Promise.all([sync(), sync(), sync()]);
      for (const reply of together) {
        expect(reply.status).toBe(201);
        expect(reply.body).toMatchObject({ ok: true, status: "paid" });
      }

      const reported = together.filter((reply) => reply.body.purchase != null);
      expect(reported).toHaveLength(1);
      expect(reported[0].body.purchase).toEqual({
        value: 24.5,
        currency: "EUR",
        order_reference: orderReference,
      });

      /** A refresh afterwards. Still paid, still confirmed - and no second sale. */
      const later = await sync().expect(201);
      expect(later.body).toMatchObject({ ok: true, status: "paid" });
      expect(later.body.purchase).toBeUndefined();

      const paid = await prisma.payment.findUnique({
        where: { orderReference },
        select: { purchaseReportedAt: true, status: true },
      });
      expect(paid?.status).toBe("paid");
      expect(paid?.purchaseReportedAt).toBeInstanceOf(Date);
    });

    /**
     * The server half of the Purchase reporting, end to end.
     *
     * Everything here is real except Meta itself: a real checkout carrying the browser's
     * Meta cookies, a real signed WayForPay callback, the real fulfilment, and the real
     * database doing the once-only bookkeeping. Only the outbound call is intercepted,
     * because the alternative is sending test purchases into a live ad account.
     *
     * Two things this catches that the unit tests cannot. The request body has to survive
     * the validation pipe, which runs with `forbidNonWhitelisted` - a cookie field missing
     * from the DTO would make every checkout a 400, and not for the reporting but for the
     * payment. And the sale has to be reported by the callback alone, without the student
     * ever reaching the success page, which is the whole reason this half exists.
     */
    it("reports the sale to Meta from the server, once, on the callback alone", async () => {
      const metaAds = app.get(MetaConversionsService);
      const sendPurchase = jest.fn().mockResolvedValue(true);
      Object.assign(metaAds, {
        isConfigured: () => true,
        sendPurchase,
      });

      const course = await prisma.course.create({
        data: {
          title: "E2E Conversions API",
          language: "en",
          isPublished: true,
          price: 33.0,
          modules: {
            create: {
              title: "Module 1",
              orderIndex: 0,
              materials: {
                create: {
                  type: "text",
                  title: "Lesson 1",
                  content: { body: "hello" },
                  orderIndex: 0,
                },
              },
            },
          },
        },
      });
      capiCourseId = course.id;

      const checkout = await request(app.getHttpServer())
        .post("/api/subscriptions/checkout")
        .set("Cookie", cookieHeader)
        .set("User-Agent", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)")
        .send({
          course_id: capiCourseId,
          fbp: "fb.1.1699999999999.1234567890",
          fbc: "fb.1.1699999999999.IwAR2abc",
        })
        .expect(201);

      const orderReference: string = checkout.body.order_reference;

      /** Kept with the pending payment, because the callback will not bring them. */
      const pending = await prisma.payment.findUnique({
        where: { orderReference },
        select: { fbp: true, fbc: true, clientUserAgent: true },
      });
      expect(pending).toMatchObject({
        fbp: "fb.1.1699999999999.1234567890",
        fbc: "fb.1.1699999999999.IwAR2abc",
      });
      expect(pending?.clientUserAgent).toContain("iPhone");

      const callback = {
        merchantAccount,
        orderReference,
        amount: 33,
        currency: "EUR",
        authCode: "99887",
        cardPan: "42**42",
        transactionStatus: "Approved",
        reasonCode: 1100,
      };
      const merchantSignature = createHmac("md5", merchantSecret)
        .update(
          [
            callback.merchantAccount,
            callback.orderReference,
            String(callback.amount),
            callback.currency,
            callback.authCode,
            callback.cardPan,
            callback.transactionStatus,
            String(callback.reasonCode),
          ].join(";"),
          "utf8",
        )
        .digest("hex");

      await request(app.getHttpServer())
        .post("/api/webhooks/wayforpay")
        .send({ ...callback, merchantSignature })
        .expect(201);

      expect(sendPurchase).toHaveBeenCalledTimes(1);
      expect(sendPurchase.mock.calls[0][0]).toMatchObject({
        orderReference,
        value: 33,
        currency: "EUR",
        fbp: "fb.1.1699999999999.1234567890",
        fbc: "fb.1.1699999999999.IwAR2abc",
        courseId: capiCourseId,
        courseTitle: "E2E Conversions API",
      });
      /** The raw address goes to the Meta service, which is what hashes it. */
      expect(sendPurchase.mock.calls[0][0].email).toContain("@");

      const reported = await prisma.payment.findUnique({
        where: { orderReference },
        select: { capiReportedAt: true, purchaseReportedAt: true },
      });
      expect(reported?.capiReportedAt).toBeInstanceOf(Date);
      /** The browser half is untouched: it is a separate promise, kept separately. */
      expect(reported?.purchaseReportedAt).toBeNull();

      /**
       * The student now reaches the success page, so the payment is confirmed a second
       * time. The browser is told to report; the server must not report again.
       */
      const sync = await request(app.getHttpServer())
        .post("/api/subscriptions/sync-checkout")
        .set("Cookie", cookieHeader)
        .send({ order_reference: orderReference })
        .expect(201);

      expect(sync.body.purchase).toMatchObject({ value: 33, currency: "EUR" });
      expect(sendPurchase).toHaveBeenCalledTimes(1);
    });
  });
});
