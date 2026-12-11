import { BadRequestException, NotFoundException } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaService } from "../../prisma/prisma.service";
import { MailerService } from "../mail/mailer.service";
import { BrevoService } from "../brevo/brevo.service";
import { StudentsService } from "./students.service";

/**
 * Видалення акаунта вчителем.
 *
 * Головне тут - не "рядок зник", а дві речі, які легко зробити неправильно:
 * пошта має справді звільнитися (інакше вся кнопка марна, бо унікальний індекс
 * тримає адресу), а оплати мають лишитися (бо їх закон вимагає зберігати).
 */
describe("teacher deletes a student account", () => {
  const ID = "11111111-2222-3333-4444-555555555555";
  let service: StudentsService;
  let prisma: {
    user: { findFirst: jest.Mock; update: jest.Mock; delete: jest.Mock };
    refreshToken: { deleteMany: jest.Mock };
    $transaction: jest.Mock;
  };
  let brevo: { isConfigured: jest.Mock; deleteContact: jest.Mock };

  const updateArgs = () =>
    prisma.user.update.mock.calls[0][0] as {
      where: { id: string };
      data: Record<string, unknown>;
    };

  beforeEach(async () => {
    prisma = {
      user: {
        findFirst: jest.fn().mockResolvedValue({
          id: ID,
          email: "student@gmail.com",
          role: "student",
        }),
        update: jest.fn().mockResolvedValue({}),
        delete: jest.fn(),
      },
      refreshToken: { deleteMany: jest.fn().mockResolvedValue({ count: 2 }) },
      $transaction: jest.fn((ops: unknown[]) => Promise.all(ops)),
    };
    brevo = {
      isConfigured: jest.fn().mockReturnValue(true),
      deleteContact: jest.fn().mockResolvedValue(true),
    };

    const module = await Test.createTestingModule({
      providers: [
        StudentsService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: MailerService,
          useValue: { send: jest.fn(), getSiteUrl: jest.fn(), resolveLogo: jest.fn() },
        },
        { provide: BrevoService, useValue: brevo },
      ],
    }).compile();

    service = module.get(StudentsService);
  });

  it("не стирає рядок, а позначає його видаленим", async () => {
    await service.deleteAccount(ID);

    expect(prisma.user.delete).not.toHaveBeenCalled();
    expect(updateArgs().data.deletedAt).toBeInstanceOf(Date);
  });

  it("звільняє пошту, зберігши справжню адресу", async () => {
    const out = await service.deleteAccount(ID);

    const { data } = updateArgs();
    expect(data.email).toBe(`deleted+${ID}@buro-de.invalid`);
    expect(data.deletedEmail).toBe("student@gmail.com");
    expect(out.freed_email).toBe("student@gmail.com");
  });

  it("технічна адреса не може збігтися з чиєюсь справжньою", async () => {
    await service.deleteAccount(ID);

    /** .invalid зарезервований стандартом саме під адреси, яких не буває. */
    expect(String(updateArgs().data.email)).toMatch(/@buro-de\.invalid$/);
  });

  it("знімає згоду на листи і датує відписку", async () => {
    await service.deleteAccount(ID);

    const { data } = updateArgs();
    expect(data.marketingConsent).toBe(false);
    expect(data.marketingUnsubscribedAt).toBeInstanceOf(Date);
  });

  it("вибиває відкриті сеанси", async () => {
    await service.deleteAccount(ID);

    expect(prisma.refreshToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: ID },
    });
  });

  it("робить обидві зміни однією транзакцією", async () => {
    await service.deleteAccount(ID);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction.mock.calls[0][0]).toHaveLength(2);
  });

  it("прибирає контакт із Brevo за справжньою адресою", async () => {
    await service.deleteAccount(ID);

    expect(brevo.deleteContact).toHaveBeenCalledWith("student@gmail.com");
  });

  it("доводить видалення до кінця, навіть якщо Brevo лежить", async () => {
    brevo.deleteContact.mockRejectedValue(new Error("Brevo down"));

    const out = await service.deleteAccount(ID);

    expect(out.id).toBe(ID);
    expect(prisma.user.update).toHaveBeenCalled();
  });

  it("відмовляється видаляти викладача", async () => {
    prisma.user.findFirst.mockResolvedValue({
      id: ID,
      email: "anna@buro-de.com",
      role: "teacher",
    });

    await expect(service.deleteAccount(ID)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it("каже, що акаунта немає, якщо його вже видалили", async () => {
    prisma.user.findFirst.mockResolvedValue(null);

    await expect(service.deleteAccount(ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it("шукає лише серед живих акаунтів", async () => {
    await service.deleteAccount(ID);

    expect(prisma.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: ID, deletedAt: null },
      }),
    );
  });
});
