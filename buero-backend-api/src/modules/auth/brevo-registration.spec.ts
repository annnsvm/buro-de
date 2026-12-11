import { Test } from "@nestjs/testing";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "src/prisma/prisma.service";
import { MailerService } from "../mail/mailer.service";
import { BrevoService } from "../brevo/brevo.service";
import { RegistrationService } from "./registration.service";
import { UserWithoutPassword } from "../user/types/user-response.type";

/**
 * Передача щойно підтвердженого акаунта в Brevo.
 *
 * Тести тут про межу між нами і чужим сервісом: що саме йому віддається, кого
 * пускають у маркетинговий список, і чи переживе реєстрація те, що Brevo лежить.
 */
describe("registration -> Brevo", () => {
  let service: RegistrationService;
  let brevo: {
    isConfigured: jest.Mock;
    upsertContact: jest.Mock;
    trackEvent: jest.Mock;
  };
  let env: Record<string, string | undefined>;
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

  const user = (over: Partial<UserWithoutPassword> = {}): UserWithoutPassword =>
    ({
      id: "u1",
      email: "anna@example.com",
      name: "Анна",
      role: "student",
      language: "uk",
      createdAt: new Date("2026-12-11T20:45:31.000Z"),
      marketingConsent: false,
      ...over,
    }) as UserWithoutPassword;

  beforeEach(async () => {
    env = {};
    brevo = {
      isConfigured: jest.fn().mockReturnValue(true),
      upsertContact: jest.fn().mockResolvedValue(true),
      trackEvent: jest.fn().mockResolvedValue(true),
    };
    prisma = {
      user: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn() },
      studentProfile: { create: jest.fn() },
      teacherProfile: { create: jest.fn() },
      pendingRegistration: {
        upsert: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        delete: jest.fn().mockResolvedValue({}),
      },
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
        { provide: ConfigService, useValue: { get: (k: string) => env[k] } },
      ],
    }).compile();

    service = module.get(RegistrationService);
  });

  it("мовчить, поки ключа Brevo немає", async () => {
    brevo.isConfigured.mockReturnValue(false);

    await service.syncRegistrationToBrevo(user(), "uk");

    expect(brevo.upsertContact).not.toHaveBeenCalled();
    expect(brevo.trackEvent).not.toHaveBeenCalled();
  });

  it("віддає ім'я, мову, дату і стан згоди", async () => {
    await service.syncRegistrationToBrevo(user({ marketingConsent: true }), "uk");

    expect(brevo.upsertContact).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "anna@example.com",
        attributes: {
          FIRSTNAME: "Анна",
          LANGUAGE: "uk",
          SIGNUP_DATE: "2026-12-11",
          MARKETING_CONSENT: true,
        },
      }),
    );
  });

  it("створює контакт і без згоди - системні листи від неї не залежать", async () => {
    await service.syncRegistrationToBrevo(user({ marketingConsent: false }), "en");

    const [{ attributes }] = brevo.upsertContact.mock.calls[0] as [
      { attributes: Record<string, unknown> },
    ];
    expect(brevo.upsertContact).toHaveBeenCalled();
    expect(attributes.MARKETING_CONSENT).toBe(false);
  });

  it("без згоди в маркетинговий список не кладе", async () => {
    env.BREVO_MARKETING_LIST_ID = "7";

    await service.syncRegistrationToBrevo(user({ marketingConsent: false }), "uk");

    const [{ listIds }] = brevo.upsertContact.mock.calls[0] as [
      { listIds?: number[] },
    ];
    expect(listIds).toBeUndefined();
  });

  it("зі згодою кладе в список із BREVO_MARKETING_LIST_ID", async () => {
    env.BREVO_MARKETING_LIST_ID = "7";

    await service.syncRegistrationToBrevo(user({ marketingConsent: true }), "uk");

    const [{ listIds }] = brevo.upsertContact.mock.calls[0] as [
      { listIds?: number[] },
    ];
    expect(listIds).toEqual([7]);
  });

  it("без налаштованого списку нікуди не кладе, навіть зі згодою", async () => {
    await service.syncRegistrationToBrevo(user({ marketingConsent: true }), "uk");

    const [{ listIds }] = brevo.upsertContact.mock.calls[0] as [
      { listIds?: number[] },
    ];
    expect(listIds).toBeUndefined();
  });

  it("шле подію user_registered зі станом згоди", async () => {
    await service.syncRegistrationToBrevo(user({ marketingConsent: true }), "uk");

    expect(brevo.trackEvent).toHaveBeenCalledWith({
      email: "anna@example.com",
      name: "user_registered",
      properties: { role: "student", locale: "uk", marketing_consent: true },
    });
  });

  it("підтвердження коду доходить до кінця, навіть якщо Brevo лежить", async () => {
    brevo.upsertContact.mockRejectedValue(new Error("Brevo down"));
    prisma.user.create.mockResolvedValue({
      ...user(),
      passwordHash: "x",
    });
    prisma.pendingRegistration.findUnique.mockResolvedValue({
      email: "anna@example.com",
      name: "Анна",
      passwordHash: "x",
      role: "student",
      language: "uk",
      locale: "uk",
      codeHash: require("crypto")
        .createHash("sha256")
        .update("123456")
        .digest("hex"),
      expiresAt: new Date(Date.now() + 60_000),
      attempts: 0,
      marketingConsent: true,
      marketingConsentAt: new Date(),
      marketingConsentIp: "1.2.3.4",
      marketingConsentVersion: "v1",
      marketingConsentText: "текст",
    });

    const result = await service.verifyRegistration("anna@example.com", "123456");

    expect(result.email).toBe("anna@example.com");
    expect(brevo.upsertContact).toHaveBeenCalled();
  });
});
