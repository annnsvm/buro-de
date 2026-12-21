import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { PrismaService } from "src/prisma/prisma.service";
import { CloudinaryService } from "src/cloudinary/cloudinary.service";
import { PaymentFulfillmentService } from "../subscriptions/payment-fulfillment.service";
import { UserService } from "../user/user.service";
import { CourseService } from "./course.service";

/**
 * Знижка стоїть скрізь, де курс можна купити.
 *
 * «Моє навчання» показує і курси на trial - тобто ті, які студент ще не купив і
 * купує саме звідти. Поки ця відповідь не несла opening_offer, у каталозі ціна була
 * перекреслена, а на сторінці, де людина натискає «Купити», стояла стара. Знижка,
 * видима в одному місці й невидима в сусідньому, читається як обман, а не як акція.
 */
describe("my courses", () => {
  const course = {
    id: "c1",
    title: "A1",
    description: null,
    language: "uk",
    isPublished: true,
    price: 69,
    openingPrice: 49,
    openingSeats: 50,
    level: "A1",
    durationHours: 10,
    imageUrl: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  let lastGroupBy: Record<string, unknown> | null = null;

  const build = async (seatsTaken: number) => {
    const prisma = {
      userCourseAccess: {
        findMany: jest.fn().mockResolvedValue([
          { courseId: "c1", accessType: "trial", createdAt: new Date(), course },
        ]),
        groupBy: jest.fn().mockImplementation((args: Record<string, unknown>) => {
          lastGroupBy = args;
          return Promise.resolve(
            seatsTaken > 0
              ? [{ courseId: "c1", _count: { _all: seatsTaken } }]
              : [],
          );
        }),
      },
      courseMaterial: { groupBy: jest.fn().mockResolvedValue([]) },
      $queryRaw: jest.fn().mockResolvedValue([]),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        CourseService,
        { provide: PrismaService, useValue: prisma as unknown as PrismaService },
        { provide: ConfigService, useValue: { get: jest.fn(() => "eur") } },
        { provide: UserService, useValue: { findUserById: jest.fn() } },
        { provide: CloudinaryService, useValue: { uploadImage: jest.fn() } },
        {
          provide: PaymentFulfillmentService,
          useValue: { reconcilePendingForUser: jest.fn() },
        },
      ],
    }).compile();
    const service = moduleRef.get(CourseService);
    const list = (await service.findMyAccessibleCourses("u1")) as Array<
      Record<string, unknown>
    >;
    return list[0];
  };

  it("carries the opening offer, the same one the catalogue shows", async () => {
    const row = await build(0);
    expect(row.opening_offer).toEqual({
      price: 49,
      full_price: 69,
      seats: 50,
      seats_left: 50,
    });
  });

  it("counts the seats already paid for", async () => {
    const row = await build(48);
    expect(row.opening_offer).toMatchObject({ seats_left: 2 });
  });

  it("says there is no offer once the seats run out", async () => {
    const row = await build(50);
    expect(row.opening_offer).toBeNull();
  });

  /**
   * Місце займає платіж. Доступ, відкритий викладачкою руками, платежа не має, і
   * до 05.12.2026 відрізнити його не було чим, бо стовпця `granted_by_teacher_at`
   * ще не існувало: на курсі, якого ніхто не купив, лічильник показував одинадцять
   * проданих місць.
   */
  it("counts a seat only where there is a payment", async () => {
    await build(0);
    expect(lastGroupBy).toMatchObject({
      where: expect.objectContaining({
        accessType: "purchase",
        paymentId: { not: null },
      }),
    });
  });
});
