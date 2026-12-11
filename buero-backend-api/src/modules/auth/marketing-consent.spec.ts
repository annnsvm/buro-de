import { Test } from "@nestjs/testing";
import { PrismaService } from "src/prisma/prisma.service";
import { ConfigService } from "@nestjs/config";
import { MailerService } from "../mail/mailer.service";
import { BrevoService } from "../brevo/brevo.service";
import { RoleEnum, LanguageEnum } from "../user/dto/create-user.dto";
import { RegisterDto } from "./dto/register.dto";
import { RegistrationService } from "./registration.service";
import {
  MARKETING_CONSENT_VERSION,
  marketingConsentText,
} from "./marketing-consent";

/**
 * Згода на маркетинг - це доказ, а не налаштування. Тести тут про те, щоб доказ
 * складався з того, що знає сервер, доживав від форми до створеного користувача
 * і не змінювався там, де людина нічого не переобирала.
 */
describe("marketing consent", () => {
  let service: RegistrationService;
  let prisma: {
    user: { findFirst: jest.Mock; create: jest.Mock };
    studentProfile: { create: jest.Mock };
    teacherProfile: { create: jest.Mock };
    pendingRegistration: {
      upsert: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
      delete: jest.Mock;
    };
  };

  beforeEach(async () => {
    prisma = {
      user: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn() },
      studentProfile: { create: jest.fn() },
      teacherProfile: { create: jest.fn() },
      pendingRegistration: {
        upsert: jest.fn().mockResolvedValue({}),
        findUnique: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
    };
    const brevo = {
      isConfigured: jest.fn().mockReturnValue(false),
      upsertContact: jest.fn().mockResolvedValue(true),
      trackEvent: jest.fn().mockResolvedValue(true),
    };
    const mailer = {
      send: jest.fn().mockResolvedValue(undefined),
      isTestMode: jest.fn().mockReturnValue(true),
      resolveLogo: jest
        .fn()
        .mockReturnValue({ logoUrl: "cid:logo", attachments: [] }),
      getSiteUrl: jest.fn().mockReturnValue("https://www.buro-de.com"),
    };

    const module = await Test.createTestingModule({
      providers: [
        RegistrationService,
        { provide: PrismaService, useValue: prisma },
        { provide: MailerService, useValue: mailer },
        { provide: BrevoService, useValue: brevo },
        { provide: ConfigService, useValue: { get: () => undefined } },
      ],
    }).compile();

    service = module.get(RegistrationService);
  });

  const dtoWith = (over: Partial<RegisterDto>): RegisterDto =>
    Object.assign(new RegisterDto(), {
      email: "New@Example.com",
      name: "Anna",
      password: "Password1x",
      role: RoleEnum.student,
      language: LanguageEnum.en,
      locale: "uk",
      ...over,
    });

  const upsertData = () => prisma.pendingRegistration.upsert.mock.calls[0][0];

  it("записує текст згоди з сервера, а не з запиту", async () => {
    await service.startRegistration(
      dtoWith({ marketingConsent: true }),
      "203.0.113.7",
    );

    const { create, update } = upsertData();
    for (const branch of [create, update]) {
      expect(branch.marketingConsent).toBe(true);
      expect(branch.marketingConsentIp).toBe("203.0.113.7");
      expect(branch.marketingConsentVersion).toBe(MARKETING_CONSENT_VERSION);
      /**
       * Саме той рядок, який фронтенд показує українською. Якщо хтось поправить
       * формулювання лише в одному з двох місць, доказ стане неправдивим - і
       * помітити це можна буде тільки тут.
       */
      expect(branch.marketingConsentText).toBe(marketingConsentText("uk"));
      expect(branch.marketingConsentAt).toBeInstanceOf(Date);
    }
  });

  it("бере текст за мовою листа, а не за мовою інтерфейсу", async () => {
    await service.startRegistration(
      dtoWith({ marketingConsent: true, locale: "en" }),
      "203.0.113.7",
    );

    expect(upsertData().create.marketingConsentText).toBe(
      marketingConsentText("en"),
    );
    expect(marketingConsentText("en")).not.toBe(marketingConsentText("uk"));
  });

  it("без галочки не зберігає ні тексту, ні IP", async () => {
    await service.startRegistration(dtoWith({}), "203.0.113.7");

    const { create } = upsertData();
    expect(create.marketingConsent).toBe(false);
    expect(create.marketingConsentAt).toBeNull();
    expect(create.marketingConsentIp).toBeNull();
    expect(create.marketingConsentText).toBeNull();
    expect(create.marketingConsentVersion).toBeNull();
  });

  it("друга спроба реєстрації перезаписує згоду, а не додає до неї", async () => {
    await service.startRegistration(
      dtoWith({ marketingConsent: false }),
      "203.0.113.7",
    );

    /** Гілка update - це людина, яка повернулась і цього разу галочку зняла. */
    expect(upsertData().update.marketingConsent).toBe(false);
    expect(upsertData().update.marketingConsentText).toBeNull();
  });

  it("підтвердження коду робить згоду чинною і ставить дату підтвердження", async () => {
    const givenAt = new Date("2026-12-11T10:00:00.000Z");
    prisma.pendingRegistration.findUnique.mockResolvedValue({
      email: "new@example.com",
      name: "Anna",
      passwordHash: "hash",
      role: "student",
      language: "en",
      locale: "uk",
      codeHash: require("crypto")
        .createHash("sha256")
        .update("123456")
        .digest("hex"),
      expiresAt: new Date(Date.now() + 60_000),
      attempts: 0,
      marketingConsent: true,
      marketingConsentAt: givenAt,
      marketingConsentIp: "203.0.113.7",
      marketingConsentVersion: MARKETING_CONSENT_VERSION,
      marketingConsentText: marketingConsentText("uk"),
    });
    prisma.user.create.mockResolvedValue({
      id: "u1",
      email: "new@example.com",
      name: "Anna",
      role: "student",
      passwordHash: "hash",
    });

    await service.verifyRegistration("new@example.com", "123456");

    const { data } = prisma.user.create.mock.calls[0][0];
    expect(data.marketingConsent).toBe(true);
    expect(data.marketingConsentConfirmedAt).toBeInstanceOf(Date);
    /** Час згоди - коли її дали, а не коли підтвердили. Це різні факти. */
    expect(data.marketingConsentAt).toBe(givenAt);
    expect(data.marketingConsentText).toBe(marketingConsentText("uk"));
  });

  it("без згоди користувач створюється без дати підтвердження", async () => {
    prisma.pendingRegistration.findUnique.mockResolvedValue({
      email: "new@example.com",
      name: "Anna",
      passwordHash: "hash",
      role: "student",
      language: "en",
      locale: "uk",
      codeHash: require("crypto")
        .createHash("sha256")
        .update("123456")
        .digest("hex"),
      expiresAt: new Date(Date.now() + 60_000),
      attempts: 0,
      marketingConsent: false,
      marketingConsentAt: null,
      marketingConsentIp: null,
      marketingConsentVersion: null,
      marketingConsentText: null,
    });
    prisma.user.create.mockResolvedValue({
      id: "u1",
      email: "new@example.com",
      name: "Anna",
      role: "student",
      passwordHash: "hash",
    });

    await service.verifyRegistration("new@example.com", "123456");

    const { data } = prisma.user.create.mock.calls[0][0];
    expect(data.marketingConsent).toBe(false);
    expect(data.marketingConsentConfirmedAt).toBeNull();
  });

  it("повторна відправка коду не чіпає згоду", async () => {
    prisma.pendingRegistration.findUnique.mockResolvedValue({
      email: "new@example.com",
      name: "Anna",
      locale: "uk",
      updatedAt: new Date(Date.now() - 10 * 60_000),
      marketingConsent: true,
    });

    await service.resendCode("new@example.com");

    /**
     * Натиснути "надіслати код ще раз" - це не переобрати підписку. Якби цей
     * update ніс згоду, кожна повторна відправка переписувала б доказ новою
     * датою, а то й скидала б його зовсім.
     */
    const { data } = prisma.pendingRegistration.update.mock.calls[0][0];
    expect(data).not.toHaveProperty("marketingConsent");
    expect(data).not.toHaveProperty("marketingConsentAt");
    expect(data).not.toHaveProperty("marketingConsentText");
  });
});
