import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { PrismaService } from "src/prisma/prisma.service";
import { BrevoService } from "../brevo/brevo.service";
import { ConfigService } from "@nestjs/config";
import { MailerService } from "../mail/mailer.service";
import { buildWaitlistGiftEmail } from "./waitlist-email.templates";
import type { JoinWaitlistDto } from "./dto/join-waitlist.dto";

/**
 * Шлях до подарунка за пошту. Той самий файл, що віддає сторінка одразу після
 * надсилання; сюди він іде лише для того, щоб лист із Brevo міг послатися на нього
 * тим, хто закрив вікно, не завантаживши.
 */
const GIFT_PATH = "/downloads/buero-de-frazy.pdf";

export type JoinWaitlistResult = {
  status: "joined" | "already_joined";
};

@Injectable()
export class WaitlistService {
  private readonly logger = new Logger(WaitlistService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly brevo: BrevoService,
    private readonly config: ConfigService,
    private readonly mailer: MailerService,
  ) {}

  /**
   * Записати людину в лист очікування.
   *
   * Курс, на який записуються, мусить існувати й бути опублікованим: інакше форму можна
   * використати, щоб складати в базу чужі пошти під вигаданими id. Чернетку вчительки теж
   * чекати не можна - її ніхто, крім неї, не бачить.
   *
   * Повторний запис не помилка: людина могла забути, що вже натискала, і відповідь
   * "ви вже в списку" для неї правдива й корисна.
   */
  async join(dto: JoinWaitlistDto): Promise<JoinWaitlistResult> {
    const email = dto.email.trim().toLowerCase();
    const locale = dto.locale ?? "uk";
    const courseId = dto.topic === "course" ? (dto.courseId ?? null) : null;

    let courseTitle: string | null = null;
    if (courseId) {
      const course = await this.prisma.course.findFirst({
        where: { id: courseId, isPublished: true },
        select: { title: true },
      });
      if (!course) {
        throw new NotFoundException("Course not found");
      }
      courseTitle = course.title;
    }

    /**
     * findFirst, а не upsert за унікальним ключем: для клубу courseId - null, а в Postgres
     * два null у складеному унікальному індексі не вважаються однаковими.
     */
    const existing = await this.prisma.waitlistEntry.findFirst({
      where: { email, topic: dto.topic, courseId },
      select: { id: true },
    });

    if (existing) {
      await this.prisma.waitlistEntry.update({
        where: { id: existing.id },
        data: { locale },
      });
    } else {
      await this.prisma.waitlistEntry.create({
        data: {
          email,
          topic: dto.topic,
          courseId,
          locale,
          source: dto.source ?? null,
        },
      });
    }

    /**
     * Brevo - лише щоб у день відкриття було кому надіслати лист. Провал там не скасовує
     * запис: людина вже в нашій базі, а список у Brevo можна дозібрати з неї.
     *
     * Позначка теми лягає в атрибути контакту, а не тільки в подію. Подія добра, щоб
     * відповісти одразу, але за нею не збереш список через місяць: у контакті від неї не
     * лишається сліду, і в день відкриття не було б за чим фільтрувати. WAITLIST_CLUB -
     * так/ні, WAITLIST_COURSE - назва останнього курсу, якого людина чекає.
     */
    await this.brevo.upsertContact({
      email,
      attributes: {
        LANGUAGE: locale,
        ...(dto.topic === "club" ? { WAITLIST_CLUB: true } : {}),
        ...(courseTitle ? { WAITLIST_COURSE: courseTitle } : {}),
      },
    });
    const sent = await this.brevo.trackEvent({
      email,
      name: "waitlist_joined",
      properties: {
        topic: dto.topic,
        course_id: courseId,
        course_title: courseTitle,
        source: dto.source ?? null,
        gift_url: this.giftUrl(),
      },
    });
    if (!sent && this.brevo.isConfigured()) {
      this.logger.warn(`Brevo не прийняв waitlist_joined для теми ${dto.topic}`);
    }

    /**
     * Подарунок листом, і лише на перший запис.
     *
     * Сторінка віддає PDF одразу, але той, хто закрив вікно, не отримав нічого -
     * а саме за це він і лишив адресу. Повторне натискання листа не надсилає:
     * інакше форму, яка не вимагає підтвердження пошти, можна було б навести на
     * чужу скриньку й натискати скільки завгодно.
     */
    if (!existing) {
      await this.sendGift(email, locale, dto.topic, courseTitle);
    }

    return { status: existing ? "already_joined" : "joined" };
  }

  /**
   * Надіслати подарунок.
   *
   * Провал тут не скасовує запис і не стає помилкою для людини: вона вже в списку,
   * а файл щойно бачила на сторінці. Лист - друга спроба віддати його, а не єдина.
   */
  private async sendGift(
    email: string,
    locale: string,
    topic: "course" | "club",
    courseTitle: string | null,
  ): Promise<void> {
    const giftUrl = this.giftUrl();
    if (!giftUrl) {
      this.logger.warn("PUBLIC_SITE_URL не задано - подарунок листом не пішов");
      return;
    }

    try {
      const letter = buildWaitlistGiftEmail({
        locale: locale === "en" ? "en" : "uk",
        siteUrl: this.mailer.getSiteUrl(),
        giftUrl,
        topic,
        courseTitle,
      });
      await this.mailer.send({
        to: email,
        subject: letter.subject,
        html: letter.html,
        text: letter.text,
      });
    } catch (error) {
      this.logger.warn(`Подарунок не надіслався на ${email}: ${String(error)}`);
    }
  }

  /**
   * Повне посилання на подарунок, або null, якщо адреса сайту не задана.
   *
   * Null краще за здогад: лист із половинчастим посиланням веде в нікуди, і людина
   * вирішить, що її обдурили, а не що в когось не заповнена змінна оточення.
   */
  private giftUrl(): string | null {
    const site = this.config.get<string>("PUBLIC_SITE_URL")?.trim();
    if (!site) return null;
    return `${site.replace(/\/+$/, "")}${GIFT_PATH}`;
  }
}
