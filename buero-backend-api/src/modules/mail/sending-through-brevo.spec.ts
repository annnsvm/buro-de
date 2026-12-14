import { ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { BrevoService } from "../brevo/brevo.service";
import { MailerService } from "./mailer.service";

const sendMail = jest.fn();
jest.mock("nodemailer", () => ({
  __esModule: true,
  default: { createTransport: () => ({ sendMail: (...a: unknown[]) => sendMail(...a) }) },
  createTransport: () => ({ sendMail: (...a: unknown[]) => sendMail(...a) }),
}));

/**
 * Куди саме йдуть службові листи.
 *
 * Перенесення з Gmail на Brevo - це той рідкісний випадок, коли поломку видно
 * не одразу: лист просто не доходить, а людина думає, що сайт зламаний. Тому
 * тут перевіряється не "виклик відбувся", а межа: хто відправник, куди піде
 * відповідь, і що буде, якщо Brevo відмовить.
 */
describe("службові листи через Brevo", () => {
  let mailer: MailerService;
  let brevo: { isConfigured: jest.Mock; sendTransactional: jest.Mock };
  let env: Record<string, string | undefined>;

  const letter = {
    to: "student@gmail.com",
    subject: "Код підтвердження",
    html: "<p>123456</p>",
    text: "123456",
  };

  const build = async () => {
    const module = await Test.createTestingModule({
      providers: [
        MailerService,
        { provide: BrevoService, useValue: brevo },
        { provide: ConfigService, useValue: { get: (k: string) => env[k] } },
      ],
    }).compile();
    mailer = module.get(MailerService);
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    sendMail.mockResolvedValue({});
    env = {
      NODE_ENV: "production",
      MAIL_FROM: "Büro.de <hello@mail.buro-de.com>",
      CONTACT_INBOX: "burode452@gmail.com",
      SMTP_USER: "burode452@gmail.com",
      SMTP_PASS: "app-password",
      PUBLIC_SITE_URL: "https://buro-de.com",
    };
    brevo = {
      isConfigured: jest.fn().mockReturnValue(true),
      sendTransactional: jest.fn().mockResolvedValue(true),
    };
    await build();
  });

  const sentWith = () =>
    brevo.sendTransactional.mock.calls[0][0] as Record<string, string>;

  it("з ключем Brevo лист іде через нього, а не через Gmail", async () => {
    await mailer.send(letter);

    expect(brevo.sendTransactional).toHaveBeenCalledTimes(1);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("розбирає MAIL_FROM на імʼя й адресу", async () => {
    await mailer.send(letter);

    expect(sentWith().senderName).toBe("Büro.de");
    expect(sentWith().senderEmail).toBe("hello@mail.buro-de.com");
  });

  it("не плутається в лапках навколо назви", async () => {
    env.MAIL_FROM = '"Büro.de" <hello@mail.buro-de.com>';
    await build();

    await mailer.send(letter);

    expect(sentWith().senderName).toBe("Büro.de");
    expect(sentWith().senderEmail).toBe("hello@mail.buro-de.com");
  });

  it("приймає і голу адресу без кутових дужок", async () => {
    env.MAIL_FROM = "hello@mail.buro-de.com";
    await build();

    await mailer.send(letter);

    expect(sentWith().senderEmail).toBe("hello@mail.buro-de.com");
    expect(sentWith().senderName).toBe("Büro.de");
  });

  /**
   * У mail.buro-de.com немає MX-записів, тож відповідь на лист нікуди не
   * дійшла б. Це найтихіша з можливих поломок: людина відповідає і чекає.
   */
  it("веде відповіді в справжню скриньку, а не на домен без пошти", async () => {
    await mailer.send(letter);

    expect(sentWith().replyTo).toBe("burode452@gmail.com");
  });

  it("не перебиває адресу відповіді, яку передали явно", async () => {
    await mailer.send({ ...letter, replyTo: "visitor@example.com" });

    expect(sentWith().replyTo).toBe("visitor@example.com");
  });

  it("каже вголос, якщо Brevo не взяв лист", async () => {
    brevo.sendTransactional.mockResolvedValue(false);

    await expect(mailer.send(letter)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it("без ключа Brevo все йде через Gmail, як раніше", async () => {
    brevo.isConfigured.mockReturnValue(false);

    await mailer.send(letter);

    expect(brevo.sendTransactional).not.toHaveBeenCalled();
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("у тестовому режимі не шле нікуди взагалі", async () => {
    env.NODE_ENV = "test";
    await build();

    await mailer.send(letter);

    expect(brevo.sendTransactional).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });
});

describe("логотип у листі", () => {
  let mailer: MailerService;
  let brevo: { isConfigured: jest.Mock; sendTransactional: jest.Mock };
  let env: Record<string, string | undefined>;

  const build = async () => {
    const module = await Test.createTestingModule({
      providers: [
        MailerService,
        { provide: BrevoService, useValue: brevo },
        { provide: ConfigService, useValue: { get: (k: string) => env[k] } },
      ],
    }).compile();
    mailer = module.get(MailerService);
  };

  beforeEach(async () => {
    env = { PUBLIC_SITE_URL: "https://buro-de.com" };
    brevo = {
      isConfigured: jest.fn().mockReturnValue(true),
      sendTransactional: jest.fn().mockResolvedValue(true),
    };
    await build();
  });

  /** Brevo не вміє cid - ні через API, ні через свій SMTP. */
  it("через Brevo це посилання, а не вкладення", async () => {
    const { logoUrl, attachments } = mailer.resolveLogo();

    expect(logoUrl).toMatch(/^https:\/\//);
    expect(attachments).toHaveLength(0);
  });

  it("формат png, бо webp не показують Outlook і старі Apple Mail", async () => {
    expect(mailer.resolveLogo().logoUrl).toMatch(/\.png$/);
  });

  it("MAIL_LOGO_URL перебиває адресу за замовчуванням", async () => {
    env.MAIL_LOGO_URL = "https://cdn.example.com/logo.png";
    await build();

    expect(mailer.resolveLogo().logoUrl).toBe("https://cdn.example.com/logo.png");
  });

  it("без Brevo лишається вкладення через cid, як було", async () => {
    brevo.isConfigured.mockReturnValue(false);
    await build();

    const { logoUrl, attachments } = mailer.resolveLogo();

    expect(logoUrl).toBe("cid:buro-logo");
    expect(attachments).toHaveLength(1);
  });
});
