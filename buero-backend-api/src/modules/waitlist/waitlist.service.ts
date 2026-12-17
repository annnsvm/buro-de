import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { PrismaService } from "src/prisma/prisma.service";
import { BrevoService } from "../brevo/brevo.service";
import type { JoinWaitlistDto } from "./dto/join-waitlist.dto";

export type JoinWaitlistResult = {
  status: "joined" | "already_joined";
};

@Injectable()
export class WaitlistService {
  private readonly logger = new Logger(WaitlistService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly brevo: BrevoService,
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
     */
    await this.brevo.upsertContact({
      email,
      attributes: { LANGUAGE: locale },
    });
    const sent = await this.brevo.trackEvent({
      email,
      name: "waitlist_joined",
      properties: {
        topic: dto.topic,
        course_id: courseId,
        course_title: courseTitle,
        source: dto.source ?? null,
      },
    });
    if (!sent && this.brevo.isConfigured()) {
      this.logger.warn(`Brevo не прийняв waitlist_joined для теми ${dto.topic}`);
    }

    return { status: existing ? "already_joined" : "joined" };
  }
}
