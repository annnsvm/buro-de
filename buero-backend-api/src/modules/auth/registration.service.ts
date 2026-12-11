import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as bcrypt from "bcrypt";
import { createHash, randomInt } from "crypto";
import { Language, Role } from "src/generated/prisma/enums";
import { PrismaService } from "src/prisma/prisma.service";
import { MailerService } from "../mail/mailer.service";
import { BrevoService } from "../brevo/brevo.service";
import {
  MARKETING_CONSENT_VERSION,
  marketingConsentText,
} from "./marketing-consent";
import { UserWithoutPassword } from "../user/types/user-response.type";
import { RegisterDto } from "./dto/register.dto";
import {
  buildVerificationEmail,
  buildWelcomeEmail,
} from "./auth-email.templates";
import {
  AUTH_ERROR,
  badRequest,
  conflict,
  notFound,
} from "./auth-error-codes";

const SALT_ROUNDS = 10;
const CODE_TTL_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_MS = 60 * 1000;

export type StartRegistrationResult = {
  status: "verification_required";
  email: string;
  verificationCode?: string;
};

@Injectable()
export class RegistrationService {
  private readonly logger = new Logger(RegistrationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: MailerService,
    private readonly brevo: BrevoService,
    private readonly config: ConfigService,
  ) {}

  private hashCode(code: string): string {
    return createHash("sha256").update(code).digest("hex");
  }

  private emailLocale(locale?: string): "uk" | "en" {
    return locale === "uk" ? "uk" : "en";
  }

  private generateCode(): string {
    return randomInt(100000, 1000000).toString();
  }

  private async createUserFromPending(pending: {
    email: string;
    name: string | null;
    passwordHash: string;
    role: Role;
    language: Language;
    marketingConsent: boolean;
    marketingConsentAt: Date | null;
    marketingConsentIp: string | null;
    marketingConsentVersion: string | null;
    marketingConsentText: string | null;
  }): Promise<UserWithoutPassword> {
    const existing = await this.prisma.user.findFirst({
      where: { email: pending.email, deletedAt: null },
    });
    if (existing) {
      throw conflict(
        AUTH_ERROR.emailTaken,
        "User with this email already exists",
      );
    }

    const user = await this.prisma.user.create({
      data: {
        email: pending.email,
        name: pending.name,
        passwordHash: pending.passwordHash,
        role: pending.role,
        language: pending.language || "en",
        /**
         * Підтвердження коду з листа і є другим кроком double opt-in: людина щойно
         * довела, що скринька її, і лише тут галочка з форми стає чинною згодою.
         * До цього моменту маркетинг не йде нікуди.
         *
         * Час самої згоди лишається тим, коли її дали, а не коли підтвердили: це
         * два різні факти, і доводити треба перший.
         */
        marketingConsent: pending.marketingConsent,
        marketingConsentAt: pending.marketingConsentAt,
        marketingConsentIp: pending.marketingConsentIp,
        marketingConsentVersion: pending.marketingConsentVersion,
        marketingConsentText: pending.marketingConsentText,
        marketingConsentConfirmedAt: pending.marketingConsent
          ? new Date()
          : null,
      },
    });
    if (pending.role === "student") {
      await this.prisma.studentProfile.create({ data: { userId: user.id } });
    } else {
      await this.prisma.teacherProfile.create({ data: { userId: user.id } });
    }
    const { passwordHash: _passwordHash, ...safeUser } = user;
    return safeUser;
  }

  async startRegistration(
    dto: RegisterDto,
    ip?: string,
  ): Promise<StartRegistrationResult> {
    const email = dto.email.toLowerCase();
    const existing = await this.prisma.user.findFirst({
      where: { email, deletedAt: null },
    });
    if (existing) {
      throw conflict(
        AUTH_ERROR.emailTaken,
        "User with this email already exists",
      );
    }

    const passwordHash = await bcrypt.hash(dto.password, SALT_ROUNDS);
    const code = this.generateCode();
    const locale = this.emailLocale(dto.locale ?? "en");
    const name =
      dto.name == null
        ? null
        : (typeof dto.name === "string" ? dto.name.trim() : "") || null;

    /**
     * Знімок згоди на момент, коли її дали. Текст береться з сервера, а не з тіла
     * запиту - інакше доказом був би рядок, який надіслав сам браузер.
     *
     * Лежить у pendingRegistration, бо User з'являється лише після підтвердження
     * коду, і між двома кроками галочці більше ніде зберегтися.
     */
    const consent =
      dto.marketingConsent === true
        ? {
            marketingConsent: true,
            marketingConsentAt: new Date(),
            marketingConsentIp: ip ?? null,
            marketingConsentVersion: MARKETING_CONSENT_VERSION,
            marketingConsentText: marketingConsentText(locale),
          }
        : {
            marketingConsent: false,
            marketingConsentAt: null,
            marketingConsentIp: null,
            marketingConsentVersion: null,
            marketingConsentText: null,
          };

    await this.prisma.pendingRegistration.upsert({
      where: { email },
      create: {
        email,
        name,
        passwordHash,
        role: dto.role as Role,
        language: (dto.language as Language) || "en",
        locale,
        codeHash: this.hashCode(code),
        expiresAt: new Date(Date.now() + CODE_TTL_MS),
        attempts: 0,
        ...consent,
      },
      update: {
        name,
        passwordHash,
        role: dto.role as Role,
        language: (dto.language as Language) || "en",
        locale,
        codeHash: this.hashCode(code),
        expiresAt: new Date(Date.now() + CODE_TTL_MS),
        attempts: 0,
        ...consent,
      },
    });

    await this.sendVerificationEmail(email, name, code, locale);

    const result: StartRegistrationResult = {
      status: "verification_required",
      email,
    };
    if (this.mailer.isTestMode()) {
      result.verificationCode = code;
    }
    return result;
  }

  async verifyRegistration(
    emailRaw: string,
    code: string,
  ): Promise<UserWithoutPassword> {
    const email = emailRaw.toLowerCase();
    const pending = await this.prisma.pendingRegistration.findUnique({
      where: { email },
    });
    /**
     * There is nothing half-finished under this address: either the code was already used,
     * or it ran out and was swept, or the address is not the one that was signed up with.
     * Whichever it is, the way out is to start again, and the screen should say so rather
     * than ask for the digits one more time.
     */
    if (!pending) {
      throw badRequest(
        AUTH_ERROR.codeNotRequested,
        "No pending registration for this address",
      );
    }
    if (pending.expiresAt.getTime() < Date.now()) {
      await this.prisma.pendingRegistration.delete({ where: { email } });
      throw badRequest(
        AUTH_ERROR.codeExpired,
        "Verification code expired. Request a new one.",
      );
    }

    const attempts = pending.attempts + 1;
    if (attempts > MAX_ATTEMPTS) {
      await this.prisma.pendingRegistration.delete({ where: { email } });
      throw badRequest(
        AUTH_ERROR.codeAttemptsSpent,
        "Too many attempts. Request a new code.",
      );
    }

    if (pending.codeHash !== this.hashCode(code)) {
      await this.prisma.pendingRegistration.update({
        where: { email },
        data: { attempts },
      });
      throw badRequest(
        AUTH_ERROR.codeWrong,
        "The verification code does not match",
      );
    }

    const user = await this.createUserFromPending(pending);

    await this.prisma.pendingRegistration.delete({ where: { email } });
    await this.sendWelcomeEmail(user.email, user.name, this.emailLocale(pending.locale));

    /**
     * Без await навмисно. Людина щойно ввела код і чекає на відповідь, а Brevo -
     * чужий сервіс із власними поганими днями. Якщо він мовчатиме всі п'ять
     * секунд таймауту, і то двічі, реєстрація стоятиме на рівному місці.
     * BrevoService сам нічого не кидає, але покладатися на це не можна:
     * необроблена відмова у висячій обіцянці кладе весь процес Node, а не
     * одну реєстрацію. Тому catch тут обов'язковий, навіть якщо сьогодні
     * йому нічого ловити.
     */
    void this.syncRegistrationToBrevo(
      user,
      this.emailLocale(pending.locale),
    ).catch((error) => {
      this.logger.error(`Brevo sync failed for ${user.email}`, error);
    });

    return user;
  }

  async resendCode(emailRaw: string): Promise<{ status: "verification_required"; email: string; verificationCode?: string }> {
    const email = emailRaw.toLowerCase();
    const pending = await this.prisma.pendingRegistration.findUnique({
      where: { email },
    });
    if (!pending) {
      throw notFound(
        AUTH_ERROR.noPendingRegistration,
        "No pending registration for this email",
      );
    }

    const elapsed = Date.now() - pending.updatedAt.getTime();
    if (elapsed < RESEND_COOLDOWN_MS) {
      throw badRequest(
        AUTH_ERROR.codeTooSoon,
        "A code was sent less than a minute ago",
      );
    }

    const code = this.generateCode();
    const locale = this.emailLocale(pending.locale);
    await this.prisma.pendingRegistration.update({
      where: { email },
      data: {
        codeHash: this.hashCode(code),
        expiresAt: new Date(Date.now() + CODE_TTL_MS),
        attempts: 0,
      },
    });

    await this.sendVerificationEmail(email, pending.name, code, locale);

    const result: { status: "verification_required"; email: string; verificationCode?: string } = {
      status: "verification_required",
      email,
    };
    if (this.mailer.isTestMode()) {
      result.verificationCode = code;
    }
    return result;
  }

  /**
   * Віддати Brevo щойно підтверджений акаунт: контакт плюс подію, на яку
   * чіпляється ланцюжок привітання.
   *
   * Контакт створюється завжди, і для тих, хто галочку не поставив, теж -
   * інакше Brevo не зможе слати їм системні листи про їхній власний курс, а
   * вони лежать на іншій підставі, ніж маркетинг, і згоди не потребують.
   *
   * А от до маркетингового списку потрапляють лише ті, хто згоду дав. Це
   * навмисне дублювання: атрибут MARKETING_CONSENT теж їде, але фільтр за
   * атрибутом треба не забути налаштувати в інтерфейсі Brevo, а членство в
   * списку - це запобіжник у коді, який не залежить від того, що хтось
   * клікне правильно.
   */
  async syncRegistrationToBrevo(
    user: UserWithoutPassword,
    locale: "uk" | "en",
  ): Promise<void> {
    if (!this.brevo.isConfigured()) return;

    const listId = Number(this.config.get("BREVO_MARKETING_LIST_ID"));
    const attributes = {
      FIRSTNAME: user.name ?? "",
      LANGUAGE: locale,
      /** Brevo чекає на дату у вигляді YYYY-MM-DD, не ISO з часом. */
      SIGNUP_DATE: user.createdAt.toISOString().slice(0, 10),
      MARKETING_CONSENT: user.marketingConsent,
    };

    await this.brevo.upsertContact({
      email: user.email,
      attributes,
      listIds:
        user.marketingConsent && Number.isFinite(listId) && listId > 0
          ? [listId]
          : undefined,
    });

    await this.brevo.trackEvent({
      email: user.email,
      name: "user_registered",
      properties: {
        role: user.role,
        locale,
        marketing_consent: user.marketingConsent,
      },
    });
  }

  private async sendVerificationEmail(
    email: string,
    name: string | null,
    code: string,
    locale: "uk" | "en",
  ): Promise<void> {
    const { logoUrl } = this.mailer.resolveLogo();
    const mail = buildVerificationEmail({
      name,
      code,
      locale,
      logoUrl,
      siteUrl: this.mailer.getSiteUrl(),
    });
    await this.mailer.send({
      to: email,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
    });
  }

  private async sendWelcomeEmail(
    email: string,
    name: string | null | undefined,
    locale: "uk" | "en",
  ): Promise<void> {
    const { logoUrl } = this.mailer.resolveLogo();
    const mail = buildWelcomeEmail({
      name,
      locale,
      logoUrl,
      siteUrl: this.mailer.getSiteUrl(),
    });
    try {
      await this.mailer.send({
        to: email,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
      });
    } catch (error) {
      this.logger.error(`Welcome email failed for ${email}`, error);
    }
  }
}
