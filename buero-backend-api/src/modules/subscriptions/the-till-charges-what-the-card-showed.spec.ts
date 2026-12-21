import { Test } from "@nestjs/testing";
import { PrismaService } from "src/prisma/prisma.service";
import { SubscriptionsService } from "./subscriptions.service";
import { WayForPayService } from "../wayforpay/wayforpay.service";
import { PaymentFulfillmentService } from "./payment-fulfillment.service";

/**
 * Ціна з картки і ціна в касі - одне число.
 *
 * Перекреслена ціна на сайті - це обіцянка, за яку магазин відповідає. Якщо сторінка
 * рахує знижку сама, а каса бере price із курсу, то одного дня людина натисне «Купити»
 * за 49 і побачить у WayForPay 69. Тому обидві читають той самий код, і цей тест стоїть
 * саме на касі: вона остання, і помилка тут коштує грошей покупця.
 */
describe("checkout price", () => {
  const course = {
    id: "c1",
    title: "A1",
    isPublished: true,
    price: 69,
    openingPrice: 49,
    openingSeats: 50,
    openingStartedAt: new Date("2026-12-21T12:00:00.000Z"),
  };

  const build = (seatsTaken: number) => {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: "u1", email: "a@b.com" }) },
      course: { findUnique: jest.fn().mockResolvedValue(course) },
      courseMaterial: { count: jest.fn().mockResolvedValue(5) },
      userCourseAccess: {
        findUnique: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(seatsTaken),
      },
      payment: {
        create: jest.fn().mockResolvedValue({ id: "p1" }),
        delete: jest.fn(),
      },
    };
    const wayForPay = {
      getDefaultCurrency: jest.fn().mockReturnValue("EUR"),
      generateOrderReference: jest.fn().mockReturnValue("ref-1"),
      createPaymentPageUrl: jest.fn().mockResolvedValue("https://pay"),
      getReturnUrl: jest.fn().mockReturnValue("https://api/return"),
      getServiceUrl: jest.fn().mockReturnValue("https://api/service"),
    };
    return { prisma, wayForPay };
  };

  const run = async (seatsTaken: number) => {
    const { prisma, wayForPay } = build(seatsTaken);
    const moduleRef = await Test.createTestingModule({
      providers: [
        SubscriptionsService,
        { provide: PrismaService, useValue: prisma },
        { provide: WayForPayService, useValue: wayForPay },
        { provide: PaymentFulfillmentService, useValue: {} },
      ],
    }).compile();

    const service = moduleRef.get(SubscriptionsService);
    await service.createCheckoutSession("u1", { course_id: "c1" } as never);
    return { prisma, wayForPay };
  };

  it("бере ціну відкриття, поки місця є", async () => {
    const { prisma, wayForPay } = await run(27);

    expect(prisma.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ amount: 49 }) }),
    );
    expect(wayForPay.createPaymentPageUrl).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 49, productPrice: 49 }),
    );
  });

  it("бере звичайну ціну, коли місця скінчилися", async () => {
    const { prisma, wayForPay } = await run(50);

    expect(prisma.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ amount: 69 }) }),
    );
    expect(wayForPay.createPaymentPageUrl).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 69 }),
    );
  });

  /** Доступ, відкритий викладачем руками, грошей не приніс і місця не займає. */
  /**
   * Місце займає платіж, а не тип доступу. Доступ, відкритий викладачкою руками,
   * платежа не має - і до 05.12.2026 його не було чим відрізнити, бо стовпця
   * `granted_by_teacher_at` ще не існувало. Тому питання ставиться про платіж.
   */
  it("рахує місцями лише доступи, за якими є платіж", async () => {
    const { prisma } = await run(0);

    expect(prisma.userCourseAccess.count).toHaveBeenCalledWith({
      where: {
        courseId: "c1",
        accessType: "purchase",
        paymentId: { not: null },
        createdAt: { gte: new Date("2026-12-21T12:00:00.000Z") },
      },
    });
  });

  /**
   * Каса рахує місця тією самою межею, що й картка.
   *
   * Якби картка рахувала поточну партію, а каса - всі покупки від першого дня, людина
   * побачила б перекреслені 49 євро й заплатила 69. Саме ця розбіжність і є та помилка,
   * заради якої весь цей файл існує, тож межа перевіряється тут буквально.
   */
  it("рахує від тієї ж хвилини, коли відкрили партію місць", async () => {
    const { prisma } = await run(0);
    const where = (
      prisma.userCourseAccess.count.mock.calls[0][0] as {
        where: Record<string, unknown>;
      }
    ).where;

    expect(where.createdAt).toEqual({
      gte: new Date("2026-12-21T12:00:00.000Z"),
    });
  });
});
