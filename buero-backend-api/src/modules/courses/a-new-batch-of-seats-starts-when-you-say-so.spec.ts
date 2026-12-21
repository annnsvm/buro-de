import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { PrismaService } from "src/prisma/prisma.service";
import { CloudinaryService } from "src/cloudinary/cloudinary.service";
import { PaymentFulfillmentService } from "../subscriptions/payment-fulfillment.service";
import { UserService } from "../user/user.service";
import { CourseService } from "./course.service";

/**
 * Партія місць починається тієї хвилини, коли авторка її зберегла.
 *
 * Пропозиція відкриття - не вічна знижка, а партія: «ось стільки людей отримають цю
 * ціну». Поки лічильник брав усі покупки курсу від першого дня продажів, нова знижка на
 * п'ять місць на курсі, який уже продавався сто разів, була розкуплена ще до того, як її
 * побачила перша людина.
 *
 * Межа цього рішення названа тут навмисно: будь-яке інше число - інша партія, тож правка
 * п'ятдесяти місць на сорок теж починає відлік заново й забуває тих, хто вже купив. Це
 * ціна за правило, яке авторка може передбачити, не тримаючи в голові історію курсу.
 */
describe("opening offer start date", () => {
  const STORED = {
    id: "c1",
    title: "A1",
    price: 69,
    isPublished: true,
    durationHoursManual: false,
    openingPrice: 49,
    openingSeats: 50,
  };

  const build = async (stored: Record<string, unknown> = STORED) => {
    const updates: Record<string, unknown>[] = [];
    const prisma = {
      course: {
        findUnique: jest.fn().mockResolvedValue(stored),
        update: jest.fn().mockImplementation((args: Record<string, unknown>) => {
          updates.push(args.data as Record<string, unknown>);
          return Promise.resolve({ id: "c1", ...(args.data as object) });
        }),
      },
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
    return { service: moduleRef.get(CourseService), updates };
  };

  it("restarts the count when the number of seats changes", async () => {
    const { service, updates } = await build();
    const before = Date.now();
    await service.update("c1", { opening_seats: 5 } as never);
    const stamp = updates[0].openingStartedAt as Date;
    expect(stamp).toBeInstanceOf(Date);
    expect(stamp.getTime()).toBeGreaterThanOrEqual(before);
  });

  it("restarts the count when the opening price changes", async () => {
    const { service, updates } = await build();
    await service.update("c1", { opening_price: 39 } as never);
    expect(updates[0].openingStartedAt).toBeInstanceOf(Date);
  });

  /**
   * Повторне збереження тих самих чисел нічого не забуває. Без цього авторка, яка
   * відкрила форму й натиснула «зберегти», роздала б знижку вдруге, сама того не знаючи.
   */
  it("leaves the date alone when the same offer is saved again", async () => {
    const { service, updates } = await build();
    await service.update("c1", {
      opening_price: 49,
      opening_seats: 50,
    } as never);
    expect(updates[0]).not.toHaveProperty("openingStartedAt");
  });

  /**
   * Редактор зберігає курс і просто на відкритті, і той запит несе лише duration_hours.
   * Якби дата зрушувала на кожне збереження, лічильник обнулявся б від самого перегляду.
   */
  it("is untouched by the editor's automatic save", async () => {
    const { service, updates } = await build();
    await service.update("c1", { duration_hours: 12 } as never);
    expect(updates[0]).not.toHaveProperty("openingStartedAt");
  });

  it("clears the date when the offer is taken away", async () => {
    const { service, updates } = await build();
    await service.update("c1", { opening_price: null } as never);
    expect(updates[0].openingStartedAt).toBeNull();
  });

  it("clears the date when the seats are set to zero", async () => {
    const { service, updates } = await build();
    await service.update("c1", { opening_seats: 0 } as never);
    expect(updates[0].openingStartedAt).toBeNull();
  });

  /** Курс без пропозиції, якому її щойно поставили, починає рахувати з цієї хвилини. */
  it("starts the count when an offer appears on a course that had none", async () => {
    const { service, updates } = await build({
      ...STORED,
      openingPrice: null,
      openingSeats: null,
    });
    await service.update("c1", {
      opening_price: 39,
      opening_seats: 5,
    } as never);
    expect(updates[0].openingStartedAt).toBeInstanceOf(Date);
  });
});
