import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { existsSync } from "fs";
import { join } from "path";
import nodemailer, { type Transporter } from "nodemailer";
import { BrevoService } from "../brevo/brevo.service";
import { emailAssetOrigin } from "./paper-layout";

const LOGO_CID = "buro-logo";

export type MailPayload = {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
};

@Injectable()
export class MailerService {
  private readonly logger = new Logger(MailerService.name);
  private transporter: Transporter | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly brevo: BrevoService,
  ) {}

  /**
   * Через що йдуть листи.
   *
   * Є ключ Brevo - йдемо через Brevo: там підписаний домен, видно доставку і
   * один рахунок на всю пошту. Немає ключа - лишається Gmail, як було. Це не
   * ввічливість до старого коду: на машині розробника й у тестах ключа немає
   * і бути не повинно, а реєстрація має працювати й там.
   */
  private usesBrevo(): boolean {
    return this.brevo.isConfigured();
  }

  /**
   * Відправник у двох полях замість рядка.
   *
   * MAIL_FROM лежить у звичному для пошти вигляді `Назва <адреса>`, а Brevo
   * хоче імʼя й адресу окремо. Розбираємо тут, щоб не заводити ще дві змінні
   * оточення і не просити переписувати те, що вже налаштоване.
   */
  private senderParts(): { email: string; name: string } {
    const raw = (
      this.config.get<string>("MAIL_FROM") ??
      `Büro.de <${this.config.get<string>("SMTP_USER") ?? "burode452@gmail.com"}>`
    ).trim();

    const match = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(raw);
    if (match) {
      return { name: match[1].trim() || "Büro.de", email: match[2].trim() };
    }
    /** Без кутових дужок це просто адреса. */
    return { name: "Büro.de", email: raw.replace(/^"|"$/g, "") };
  }

  isTestMode(): boolean {
    return (
      this.config.get<string>("E2E_TEST") === "true" ||
      this.config.get<string>("NODE_ENV") === "test"
    );
  }

  getSiteUrl(): string {
    return (
      this.config.get<string>("PUBLIC_SITE_URL") ??
      this.config.get<string>("CORS_ORIGIN") ??
      "https://www.buro-de.com"
    ).replace(/\/$/, "");
  }

  resolveLogo(): { logoUrl: string; attachments: Array<Record<string, unknown>> } {
    /**
     * Brevo не вміє вкладених картинок через cid - ні через API, ні через свій
     * SMTP. Тож коли листи йдуть через нього, логотип має бути звичайним
     * посиланням, інакше в листі буде порожній прямокутник.
     *
     * Формат навмисно png, а не webp, який лежить на сайті: webp не показують
     * Outlook і старіші Apple Mail, а лист із кодом підтвердження - останнє
     * місце, де можна дозволити собі биту картинку.
     */
    if (this.usesBrevo()) {
      return { logoUrl: this.publicLogoUrl(), attachments: [] };
    }

    const candidates = [
      join(process.cwd(), "assets/email/logo-dark.png"),
      join(__dirname, "../../../assets/email/logo-dark.png"),
      join(process.cwd(), "assets/email/logo.png"),
      join(__dirname, "../../../assets/email/logo.png"),
      join(process.cwd(), "../buero-frontend/public/images/logo_dark.webp"),
    ];

    for (const path of candidates) {
      if (existsSync(path)) {
        return {
          logoUrl: `cid:${LOGO_CID}`,
          attachments: [
            {
              filename: "buro-logo.png",
              path,
              cid: LOGO_CID,
              contentType: path.endsWith(".webp") ? "image/webp" : "image/png",
              contentDisposition: "inline",
            },
          ],
        };
      }
    }

    this.logger.warn("Email logo file not found; falling back to MAIL_LOGO_URL");
    return { logoUrl: this.publicLogoUrl(), attachments: [] };
  }

  private publicLogoUrl(): string {
    return (
      this.config.get<string>("MAIL_LOGO_URL") ??
      // Кінцевий хост, без редиректу - див. emailAssetOrigin.
      `${emailAssetOrigin(this.getSiteUrl())}/images/logo_email.png`
    );
  }

  private getTransporter(): Transporter {
    if (this.transporter) return this.transporter;

    const host = this.config.get<string>("SMTP_HOST") ?? "smtp.gmail.com";
    const port = Number(this.config.get("SMTP_PORT") ?? 587);
    const user = this.config.get<string>("SMTP_USER");
    const pass = this.config.get<string>("SMTP_PASS");

    if (!user || !pass) {
      throw new ServiceUnavailableException(
        "Email is not configured. Set SMTP_USER and SMTP_PASS.",
      );
    }

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    });

    return this.transporter;
  }

  async send(payload: MailPayload): Promise<void> {
    if (this.isTestMode()) {
      this.logger.debug(`Skipped email to ${payload.to} in test mode`);
      return;
    }

    const inbox =
      this.config.get<string>("CONTACT_INBOX") ??
      this.config.get<string>("SMTP_USER") ??
      "burode452@gmail.com";
    /**
     * Куди піде відповідь. Адреса відправника живе на домені, у якого немає
     * MX-записів, тобто вхідної пошти там фізично немає - лист у відповідь
     * відбився б. Тому за замовчуванням відповіді ведуть у справжню скриньку.
     * Те, що передали явно (форма контактів кладе туди адресу відвідувача),
     * важливіше і не чіпається.
     */
    const replyTo = payload.replyTo ?? inbox;

    if (this.usesBrevo()) {
      const sender = this.senderParts();
      const sent = await this.brevo.sendTransactional({
        to: payload.to,
        subject: payload.subject,
        html: payload.html,
        text: payload.text,
        senderEmail: sender.email,
        senderName: sender.name,
        replyTo,
      });
      /**
       * Тут, на відміну від синхронізації контактів, мовчати не можна: без
       * цього листа людина не отримає коду і не зареєструється. Хай краще
       * форма скаже "спробуйте ще раз", ніж людина чекатиме на лист, якого
       * ніколи не буде.
       */
      if (!sent) {
        throw new ServiceUnavailableException(
          "Could not send email. Please try again later.",
        );
      }
      return;
    }

    const from =
      this.config.get<string>("MAIL_FROM") ??
      `"Büro.de" <${this.config.get<string>("SMTP_USER") ?? inbox}>`;
    const { attachments } = this.resolveLogo();

    try {
      await this.getTransporter().sendMail({
        from,
        to: payload.to,
        replyTo,
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
        attachments: attachments.length ? attachments : undefined,
      });
    } catch (error) {
      this.logger.error(`Failed to send email to ${payload.to}`, error);
      throw new ServiceUnavailableException(
        "Could not send email. Please try again later.",
      );
    }
  }
}
