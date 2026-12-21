import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { Role, UserCourseAccessType } from "src/generated/prisma/enums";
import { PrismaService } from "../../prisma/prisma.service";
import { MailerService } from "../mail/mailer.service";
import { BrevoService } from "../brevo/brevo.service";
import { buildCourseGrantedEmail } from "../auth/auth-email.templates";

/** How a student came by a course, as the list needs to tell them apart. */
export type StudentAccessKind = "trial" | "purchase" | "granted" | "subscription";

export type StudentCourseRow = {
  course_id: string;
  course_title: string;
  access: StudentAccessKind;
  opened_at: Date;
  completed_materials: number;
  total_materials: number;
  completion_percent: number;
};

export type StudentRow = {
  id: string;
  email: string;
  name: string | null;
  registered_at: Date;
  courses: StudentCourseRow[];
};

@Injectable()
export class StudentsService {
  private readonly logger = new Logger(StudentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: MailerService,
    private readonly brevo: BrevoService,
  ) {}

  /**
   * Everyone who registered, with what they hold and how far they have got.
   *
   * Four queries, whatever the number of students. The shape matters more than it looks:
   * this database is a 0.1 CPU instance, so a per-student query would turn one screen into
   * one query per row, and a class of a few hundred would hold the only connections there
   * are while every lesson page waits behind it.
   */
  async list(): Promise<StudentRow[]> {
    const [students, accesses, progressRows, moduleCounts] = await Promise.all([
      this.prisma.user.findMany({
        where: { role: Role.student, deletedAt: null },
        select: { id: true, email: true, name: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.userCourseAccess.findMany({
        select: {
          userId: true,
          courseId: true,
          accessType: true,
          grantedByTeacherAt: true,
          paymentId: true,
          createdAt: true,
          course: { select: { title: true } },
        },
      }),
      /** Finished materials per student per course, counted by the database. */
      this.prisma.courseProgress.groupBy({
        by: ["userId", "courseId"],
        _count: { _all: true },
      }),
      this.prisma.courseModule.findMany({
        select: { courseId: true, _count: { select: { materials: true } } },
      }),
    ]);

    const totalByCourse = new Map<string, number>();
    for (const mod of moduleCounts) {
      totalByCourse.set(
        mod.courseId,
        (totalByCourse.get(mod.courseId) ?? 0) + mod._count.materials,
      );
    }

    const doneByPair = new Map<string, number>();
    for (const row of progressRows) {
      doneByPair.set(`${row.userId}:${row.courseId}`, row._count._all);
    }

    const coursesByStudent = new Map<string, StudentCourseRow[]>();
    for (const access of accesses) {
      const total = totalByCourse.get(access.courseId) ?? 0;
      const completed = doneByPair.get(`${access.userId}:${access.courseId}`) ?? 0;
      const rows = coursesByStudent.get(access.userId) ?? [];
      rows.push({
        course_id: access.courseId,
        course_title: access.course.title,
        access: this.accessKind(access),
        opened_at: access.createdAt,
        completed_materials: completed,
        total_materials: total,
        completion_percent:
          total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0,
      });
      coursesByStudent.set(access.userId, rows);
    }

    return students.map((student) => ({
      id: student.id,
      email: student.email,
      name: student.name,
      registered_at: student.createdAt,
      courses: coursesByStudent.get(student.id) ?? [],
    }));
  }

  /**
   * `purchase` with a teacher's timestamp on it is a course given, not bought. Keeping the
   * two apart here is the whole reason the column exists: without it, everyone who was
   * handed a course would be counted among the people who paid for one.
   *
   * Самої позначки недосить. Стовпець `granted_by_teacher_at` з'явився 05.12.2026, і в
   * кожного доступу, відкритого руками до того дня, він порожній - такі студенти стояли
   * в списку як покупці. Куплене від подарованого відрізняє платіж, і це те саме
   * запитання, яким лічильник місць міряє ціну відкриття.
   */
  private accessKind(access: {
    accessType: UserCourseAccessType;
    grantedByTeacherAt: Date | null;
    paymentId: string | null;
  }): StudentAccessKind {
    if (access.accessType === UserCourseAccessType.trial) return "trial";
    if (access.accessType === UserCourseAccessType.subscription) return "subscription";
    return access.paymentId && !access.grantedByTeacherAt ? "purchase" : "granted";
  }

  /**
   * Opens a course for one student, by the address they signed up with.
   *
   * Upserts rather than creates, so handing the course to someone already on the free part
   * promotes them instead of failing on the unique key - which is the common case, and the
   * one where failing would read as "this student does not exist".
   */
  async grantAccess(
    rawEmail: string,
    courseId: string,
  ): Promise<{ user_id: string; email: string; promoted_from_trial: boolean }> {
    const email = rawEmail.trim().toLowerCase();
    if (!email) throw new BadRequestException("Вкажіть пошту студента");

    const [user, course] = await Promise.all([
      this.prisma.user.findFirst({
        where: { email, deletedAt: null },
        select: { id: true, email: true, name: true, language: true, role: true },
      }),
      this.prisma.course.findUnique({
        where: { id: courseId },
        select: { id: true, title: true },
      }),
    ]);

    if (!user) {
      throw new NotFoundException(`Немає акаунта з поштою ${email}`);
    }
    if (user.role !== Role.student) {
      throw new BadRequestException("Доступ видається лише студентам");
    }
    if (!course) {
      throw new NotFoundException(`Курс ${courseId} не знайдено`);
    }

    const existing = await this.prisma.userCourseAccess.findUnique({
      where: { userId_courseId: { userId: user.id, courseId } },
      select: { accessType: true, grantedByTeacherAt: true },
    });

    /** Already the whole course by hand: nothing to change, and no second letter. */
    if (existing && existing.accessType !== UserCourseAccessType.trial) {
      return { user_id: user.id, email: user.email, promoted_from_trial: false };
    }

    const promotedFromTrial = existing?.accessType === UserCourseAccessType.trial;

    await this.prisma.userCourseAccess.upsert({
      where: { userId_courseId: { userId: user.id, courseId } },
      create: {
        userId: user.id,
        courseId,
        accessType: UserCourseAccessType.purchase,
        grantedByTeacherAt: new Date(),
      },
      update: {
        accessType: UserCourseAccessType.purchase,
        grantedByTeacherAt: new Date(),
        /** A trial row carries no payment, but say so rather than leave it to chance. */
        paymentId: null,
        trialEndsAt: null,
      },
    });

    await this.announceGrant(user, course.title, courseId);

    return {
      user_id: user.id,
      email: user.email,
      promoted_from_trial: promotedFromTrial,
    };
  }

  /**
   * Takes the course back. The row is deleted rather than downgraded, which is what a
   * refund does too: with no row left the student can start the free part again, so this
   * puts them back exactly where they were before. Their progress is untouched - it lives
   * in `course_progress` and is theirs whether or not the course is open.
   */
  async revokeAccess(
    userId: string,
    courseId: string,
  ): Promise<{ removed: StudentAccessKind }> {
    const existing = await this.prisma.userCourseAccess.findUnique({
      where: { userId_courseId: { userId, courseId } },
      select: { accessType: true, grantedByTeacherAt: true, paymentId: true },
    });
    if (!existing) {
      throw new NotFoundException("У цього студента немає доступу до цього курсу");
    }

    await this.prisma.userCourseAccess.delete({
      where: { userId_courseId: { userId, courseId } },
    });

    return {
      removed: this.accessKind(existing),
    };
  }

  /**
   * Видалити акаунт студента.
   *
   * М'яко: рядок лишається, бо разом із ним лишаються оплати, а німецький закон
   * вимагає тримати дані про них роками. Зникає людина, а не бухгалтерія.
   *
   * Але просто проставити deletedAt мало. У email стоїть @unique, тож адреса
   * лишилася б зайнятою назавжди, і зареєструватися з неї знову було б
   * неможливо - хоча всі запити вже вважали б, що такого акаунта немає. Тому
   * email перейменовується на технічний, а справжній переїжджає в deletedEmail.
   *
   * Домен .invalid узятий навмисно: він зарезервований стандартом саме для
   * адрес, яких не існує, тож лист туди не піде нікуди навіть випадково.
   */
  async deleteAccount(
    userId: string,
  ): Promise<{ id: string; email: string; freed_email: string }> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { id: true, email: true, role: true },
    });
    if (!user) {
      throw new NotFoundException("Немає такого акаунта");
    }
    /**
     * Викладачів не видаляємо звідси. Це єдиний акаунт, з якого взагалі можна
     * натиснути цю кнопку, і акаунт, яким платформа керується: помилковий клік
     * по собі замкнув би двері зсередини.
     */
    if (user.role !== Role.student) {
      throw new BadRequestException("Видаляти можна лише акаунти студентів");
    }

    const deletedAt = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: {
          deletedAt,
          deletedEmail: user.email,
          email: `deleted+${user.id}@buro-de.invalid`,
          /**
           * Людини більше немає - значить і згоди на листи немає. Дата відписки
           * ставиться тут же: інакше лишився б контакт зі згодою, яку нікому
           * відкликати.
           */
          marketingConsent: false,
          marketingUnsubscribedAt: deletedAt,
        },
      }),
      /** Щоб відкритий десь сеанс не пережив видалення акаунта. */
      this.prisma.refreshToken.deleteMany({ where: { userId: user.id } }),
    ]);

    /**
     * Без await: Brevo - чужий сервіс, і якщо він мовчить, видалення акаунта
     * все одно має завершитися. Контакт приберемо з другої спроби вручну,
     * слід про невдачу лишиться в логах.
     */
    void this.brevo.deleteContact(user.email).catch((error) => {
      this.logger.error(`Brevo: не вдалося видалити контакт ${user.email}`, error);
    });

    return { id: user.id, email: user.email, freed_email: user.email };
  }

  /** The course is open either way; a letter that will not go must not undo that. */
  private async announceGrant(
    user: { email: string; name: string | null; language: string },
    courseTitle: string,
    courseId: string,
  ): Promise<void> {
    try {
      const siteUrl = this.mailer.getSiteUrl();
      const { logoUrl } = this.mailer.resolveLogo();
      const mail = buildCourseGrantedEmail({
        name: user.name,
        courseTitle,
        courseUrl: `${siteUrl.replace(/\/$/, "")}/courses/${courseId}`,
        /** The language the account is set to; the emails know only these two. */
        locale: user.language === "de" ? "en" : "uk",
        logoUrl,
        siteUrl,
      });
      await this.mailer.send({
        to: user.email,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
      });
    } catch (error) {
      this.logger.error(
        `Course ${courseId} is open for ${user.email} but the letter did not go out: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
