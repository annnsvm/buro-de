import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  Language,
  Level,
  PracticeBlock,
  QuizMode,
  Role,
  UserCourseAccessType,
} from "../../generated/prisma/enums";
import { PrismaService } from "../../prisma/prisma.service";
import { stripQuizAnswers } from "../../common/content/strip-quiz-answers";
import { PUBLISHED } from "../../common/content/published";
import { DEFAULT_TRIAL_FREE_MODULES } from "../../common/access/trial-scope";
import { CloudinaryService } from "../../cloudinary/cloudinary.service";
import {
  openModules,
  type GateAttempt,
  type GateModule,
  type ModuleGate,
} from "./module-gate";
import { CreateCourseDto } from "./dto/create-course.dto";
import {
  ListCoursesQueryDto,
  PublicationStatus,
} from "./dto/list-courses-query.dto";
import { UpdateCourseDto } from "./dto/update-course.dto";
import { ReorderCoursesDto } from "./dto/reorder-courses.dto";
import { UserService } from "../user/user.service";
import { PaymentFulfillmentService } from "../subscriptions/payment-fulfillment.service";
import {
  openingOffer,
  paidSeatSince,
  type CoursePricing,
} from "src/common/pricing/opening-offer";

type LessonCountRow = {
  course_id: string;
  lessons: number;
  videos: number;
};

/** Prisma віддає Decimal, JSON мусить віддати число. */
const decimalToNumber = (value: unknown): number | null => {
  if (value == null) return null;
  const parsed =
    typeof value === "number"
      ? value
      : Number((value as { toString: () => string }).toString());
  return Number.isFinite(parsed) ? parsed : null;
};

const LIST_FRESH_MS = 30_000;
const LIST_STALE_MS = 5 * 60_000;

type CourseListItem = Record<string, unknown>;

/** Who is asking for a course, so content can be scoped to what they paid for. */
export type CourseViewer = { id: string; role: Role };

/** Modules whose `content` may be serialized: every one, or an explicit allow-list. */
type ReadableModules = "all" | ReadonlySet<string>;

/** A module a trial opens only the start of: the materials of it that are free. */
type TrialPartial = { moduleId: string; materialIds: ReadonlySet<string> };

/**
 * The catalogue query, in one place.
 *
 * This was spelled out twice - once where it is built and once where it is run - and the
 * second copy fell behind, so conditions added to the first were handed over without
 * being type-checked at all.
 */
type CourseListWhere = {
  isPublished?: boolean;
  language?: Language;
  /** The catalogue's own split: integration courses on one side, language courses on the other. */
  isIntegration?: boolean;
  OR?: Array<
    | { title: { contains: string; mode: "insensitive" } }
    | { description: { contains: string; mode: "insensitive" } }
  >;
  AND?: Array<{
    OR: Array<
      | { level: Level; levelTo: null }
      | { level: { in: Level[] }; levelTo: { in: Level[] } }
    >;
  }>;
};

@Injectable()
export class CourseService {
  private readonly logger = new Logger(CourseService.name);
  private readonly listCache = new Map<
    string,
    { at: number; data: CourseListItem[] }
  >();
  private readonly listInflight = new Map<string, Promise<CourseListItem[]>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly userService: UserService,
    private readonly cloudinaryService: CloudinaryService,
    private readonly paymentFulfillment: PaymentFulfillmentService
  ) {}

  /** Курси, до яких у користувача є доступ (trial, purchase, subscription). */
  async findMyAccessibleCourses(userId: string) {
    try {
      void this.paymentFulfillment.reconcilePendingForUser(userId);

      const [accesses, { videos: videoByCourse, lessons: lessonsByCourse }] =
        await Promise.all([
          this.prisma.userCourseAccess.findMany({
            where: { userId },
            include: { course: true },
            orderBy: { createdAt: "desc" },
          }),
          this.countLessonsByCourseIds(),
        ]);
      /**
       * Ціна відкриття потрібна і тут, бо «Моє навчання» показує і курси на trial,
       * які студент ще може купити. Картка малює перекреслену ціну лише з
       * opening_offer, тож без цього рядка та сама знижка стоїть у каталозі й
       * зникає на сторінці, де студент власне натискає «купити».
       */
      const seatsTaken = await this.seatsTakenByCourse(
        accesses.map((a) => ({
          id: a.courseId,
          openingStartedAt: (
            a.course as { openingStartedAt?: Date | null } | null
          )?.openingStartedAt,
        })),
      );
      // A trial never lapses, so every access row stays in the list.
      return accesses.map((a) => ({
        ...this.withOpeningOffer(
          this.serializeCourse(a.course as Record<string, unknown>),
          seatsTaken.get(a.courseId) ?? 0,
        ),
        videoLessonCount: videoByCourse.get(a.courseId) ?? 0,
        lessonsCount: lessonsByCourse.get(a.courseId) ?? 0,
        avgVideoLessonMinutes: null,
        my_access: {
          access_type: a.accessType,
        },
      }));
    } catch (error) {
      throw this.mapPrismaError(error);
    }
  }

  async findAll(
    filters?: ListCoursesQueryDto,
    opts?: { publicationFilter?: PublicationStatus },
  ) {
    try {
      const pubFilter = opts?.publicationFilter ?? PublicationStatus.published;
      const where: CourseListWhere = {};
      if (pubFilter === PublicationStatus.published) where.isPublished = true;
      else if (pubFilter === PublicationStatus.unpublished)
        where.isPublished = false;
      if (filters?.language) where.language = filters.language;
      /**
       * A course covers a level when the level falls inside its range.
       *
       * Matching `level` exactly would hide a course that spans two - an integration
       * course running from A2 to B1 belongs under both, and under an exact match it
       * appeared under neither of them but one. Prisma cannot compare enum values, so
       * the range is turned into the two sets of levels that bracket it.
       */
      if (filters?.level) {
        const order = Object.values(Level) as Level[];
        const at = order.indexOf(filters.level);
        where.AND = [
          {
            OR: [
              { level: filters.level, levelTo: null },
              {
                level: { in: order.slice(0, at + 1) },
                levelTo: { in: order.slice(at) },
              },
            ],
          },
        ];
      }
      const searchTrim = filters?.search?.trim();
      if (searchTrim) {
        where.OR = [
          { title: { contains: searchTrim, mode: "insensitive" } },
          { description: { contains: searchTrim, mode: "insensitive" } },
        ];
      }

      /**
       * The catalogue's own split, read off the column.
       *
       * It comes last so that it wins over the tag filters above, which described the same
       * split by spelling a tag and disagreed with the page about capitals. Those stay for
       * anything else that still sends them.
       */
      if (filters?.integration !== undefined) {
        where.isIntegration = filters.integration;
      }

      const cacheKey = JSON.stringify({ pubFilter, filters: filters ?? {} });
      const cached = this.listCache.get(cacheKey);
      const age = cached ? Date.now() - cached.at : Number.POSITIVE_INFINITY;
      if (cached && age < LIST_FRESH_MS) {
        return cached.data;
      }
      if (cached && age < LIST_STALE_MS) {
        void this.refreshCourseList(cacheKey, where).catch((error) => {
          this.logger.warn(
            `Catalog refresh failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        });
        return cached.data;
      }
      return await this.refreshCourseList(cacheKey, where);
    } catch (error) {
      throw this.mapPrismaError(error);
    }
  }

  async findById(
    id: string,
    includeModules = true,
    viewer?: CourseViewer | null,
  ) {
    try {
      const userId = viewer?.id ?? null;
      const [course, access] = await Promise.all([
        includeModules
          ? this.loadCourseTree(id, viewer?.role === Role.teacher)
          : this.prisma.course.findUnique({ where: { id } }),
        userId
          ? this.prisma.userCourseAccess.findUnique({
              where: { userId_courseId: { userId, courseId: id } },
            })
          : Promise.resolve(null),
      ]);
      if (!course) {
        throw new NotFoundException(`Курс з id ${id} не знайдено`);
      }

      /**
       * Drafts are teacher-only. Without this an unpublished course stays readable
       * by anyone who knows (or guesses) its id, which is how unfinished content leaks.
       * 404 rather than 403 so the id itself is not confirmed.
       */
      const isTeacher = viewer?.role === Role.teacher;
      if (course.isPublished !== true && !isTeacher) {
        throw new NotFoundException(`Курс з id ${id} не знайдено`);
      }

      /**
       * The tree is already ordered by order_index, so the trial scope can be read
       * off it without a second query - but the count comes from the course, because
       * how much of a course can be given away depends on how long it is.
       */
      const orderedModules =
        "modules" in course && Array.isArray(course.modules)
          ? (course.modules as Array<{ id?: unknown }>)
          : [];
      const trialModuleCount =
        typeof course.trialModuleCount === "number"
          ? course.trialModuleCount
          : DEFAULT_TRIAL_FREE_MODULES;
      const fullTrialModuleIds = (
        trialModuleCount > 0 ? orderedModules.slice(0, trialModuleCount) : []
      )
        .map((mod) => (typeof mod.id === "string" ? mod.id : null))
        .filter((moduleId): moduleId is string => moduleId !== null);
      /**
       * The first lessons of the module after the free ones, when the course opens them.
       * Same rule as `getTrialScope`, read off the tree already in hand: lessons are the
       * materials with no parent, in display order, and each brings its practice along.
       */
      const trialPartial = this.trialPartialFromTree(
        orderedModules,
        Math.max(0, trialModuleCount),
        typeof course.trialLessonCount === "number" ? course.trialLessonCount : 0,
      );
      const trialModuleIds = trialPartial
        ? [...fullTrialModuleIds, trialPartial.moduleId]
        : fullTrialModuleIds;

      /**
       * Which test a module builds on - as advice, not as a lock.
       *
       * A module used to be closed until the one before it had been passed. The author
       * took that out, and she was right to: her students are adults who buy the level
       * they think they are at, and a good share of them are halfway through it. Someone
       * who bought the course to revise module 6 was being told to sit five tests first,
       * and the honest answer to that is "no thanks".
       *
       * What is left is the knowledge itself. A module whose predecessor's test has not
       * been passed says so in one line the student can ignore, and nothing is shut.
       */
      const gate = isTeacher
        ? null
        : await this.moduleGate(orderedModules, userId);

      const scoped = this.applyContentAccess(
        course as Record<string, unknown>,
        this.resolveReadableModules(access, isTeacher, trialModuleIds),
        isTeacher,
        gate,
        access?.accessType === UserCourseAccessType.trial ? trialPartial : null,
      );
      const seatsTaken = await this.prisma.userCourseAccess.count({
        where: {
          courseId: id,
          ...paidSeatSince(
            (course as { openingStartedAt?: Date | null }).openingStartedAt,
          ),
        },
      });
      const serialized = this.withOpeningOffer(
        this.serializeCourse(scoped),
        seatsTaken,
      );

      if (!access) return serialized as any;

      const my_access = {
        access_type: access.accessType,
        ...(access.accessType === "trial" &&
          trialModuleIds.length > 0 && {
            /** Kept for older clients; trial_module_ids is the full list. */
            first_module_id: trialModuleIds[0],
            trial_module_ids: trialModuleIds,
            /** The module whose first lessons only are free; its other lessons are locked. */
            ...(trialPartial && { trial_partial_module_id: trialPartial.moduleId }),
          }),
      };

      return { ...serialized, my_access } as any;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw this.mapPrismaError(error);
    }
  }

  /**
   * Which modules of this course may have their `content` and attachments served.
   * "all" for teachers and paid access, the opening modules on a trial, nothing for
   * guests and for users with no access row. Trials do not lapse.
   */
  private resolveReadableModules(
    access: { accessType: string } | null,
    isTeacher: boolean,
    trialModuleIds: string[],
  ): ReadableModules {
    if (isTeacher) return "all";
    if (!access) return new Set<string>();
    if (access.accessType === UserCourseAccessType.trial) {
      return new Set(trialModuleIds);
    }
    return "all";
  }

  /** Drops `content` and attachments of every module the viewer may not read. */
  /**
   * Which modules the student has reached, and which test is holding back the rest.
   *
   * A guest has no attempts and so reaches only the first module - but a guest cannot read
   * any module's content anyway, so the gate never decides anything on its own.
   */
  private async moduleGate(
    modules: ReadonlyArray<{ id?: unknown }>,
    userId: string | null,
  ): Promise<ModuleGate> {
    const ordered: GateModule[] = modules.map((mod) => {
      const record = mod as Record<string, unknown>;
      const materials = Array.isArray(record.materials) ? record.materials : [];
      const test = materials.find(
        (mat) =>
          (mat as Record<string, unknown>).quizMode === QuizMode.test &&
          typeof (mat as Record<string, unknown>).id === "string",
      ) as Record<string, unknown> | undefined;
      return {
        id: typeof record.id === "string" ? record.id : "",
        test: test
          ? {
              id: test.id as string,
              passingScore:
                typeof test.passingScore === "number" ? test.passingScore : null,
            }
          : null,
      };
    });

    const testIds = ordered
      .map((mod) => mod.test?.id)
      .filter((id): id is string => Boolean(id));

    if (!userId || testIds.length === 0) {
      return openModules(ordered, new Map());
    }

    const attempts = await this.prisma.quizAttempt.findMany({
      where: {
        userId,
        courseMaterialId: { in: testIds },
        completedAt: { not: null },
      },
      select: { courseMaterialId: true, score: true, completedAt: true },
    });

    const byMaterial = new Map<string, GateAttempt[]>();
    for (const attempt of attempts) {
      const list = byMaterial.get(attempt.courseMaterialId) ?? [];
      list.push({
        courseMaterialId: attempt.courseMaterialId,
        score: attempt.score == null ? null : Number(attempt.score),
        completedAt: attempt.completedAt,
      });
      byMaterial.set(attempt.courseMaterialId, list);
    }

    return openModules(ordered, byMaterial);
  }

  /**
   * Which module a trial opens only the start of, and which of its materials that covers.
   * Null when the course opens whole modules only, or the next module has no lessons yet.
   */
  private trialPartialFromTree(
    modules: ReadonlyArray<{ id?: unknown }>,
    fullCount: number,
    lessonCount: number,
  ): TrialPartial | null {
    if (lessonCount <= 0) return null;
    const next = modules[fullCount] as
      | { id?: unknown; materials?: unknown }
      | undefined;
    if (!next || typeof next.id !== "string" || !Array.isArray(next.materials)) {
      return null;
    }
    const materials = (next.materials as Array<Record<string, unknown>>)
      .filter((mat) => typeof mat.id === "string")
      .sort(
        (a, b) => Number(a.orderIndex ?? 0) - Number(b.orderIndex ?? 0),
      );
    const lessons = materials
      .filter((mat) => mat.parentMaterialId == null)
      .slice(0, lessonCount)
      .map((mat) => mat.id as string);
    if (lessons.length === 0) return null;
    const open = new Set(lessons);
    for (const mat of materials) {
      const parent = mat.parentMaterialId;
      if (typeof parent === "string" && open.has(parent)) open.add(mat.id as string);
    }
    return { moduleId: next.id, materialIds: open };
  }

  private applyContentAccess(
    course: Record<string, unknown>,
    readable: ReadableModules,
    isTeacher: boolean,
    gate: ModuleGate | null,
    partial: TrialPartial | null = null,
  ): Record<string, unknown> {
    const modules = course.modules;
    if (!Array.isArray(modules)) return course;
    return {
      ...course,
      modules: modules.map((mod: Record<string, unknown>) => {
        const materials = mod.materials;
        if (!Array.isArray(materials)) return mod;
        const moduleId = typeof mod.id === "string" ? mod.id : "";
        /** Paying for the course is the only thing that opens a module. */
        const unlocked = readable === "all" || readable.has(moduleId);
        return {
          ...mod,
          locked: !unlocked,
          /** One word, so the screen can offer the right way out. */
          lock_reason: unlocked ? null : "access",
          /**
           * The test this module builds on, when the student has not passed it. Advice for
           * a line they can ignore - it closes nothing, and a module they paid for stays
           * open whatever it says.
           */
          suggested_test_id: unlocked
            ? (gate?.blockedBy.get(moduleId) ?? null)
            : null,
          materials: materials.map((mat: Record<string, unknown>) =>
            this.applyMaterialAccess(
              mat,
              unlocked &&
                (partial?.moduleId !== moduleId ||
                  (typeof mat.id === "string" && partial.materialIds.has(mat.id))),
              isTeacher,
            ),
          ),
        };
      }),
    };
  }

  private applyMaterialAccess(
    material: Record<string, unknown>,
    unlocked: boolean,
    isTeacher: boolean,
  ): Record<string, unknown> {
    const { content, attachments, ...rest } = material;
    /**
     * Duration is showcase data, not paid content - the catalog and the lesson list
     * show it for locked lessons too. Lift it out before `content` is dropped.
     */
    const base = {
      ...rest,
      duration: this.extractDuration(content),
      locked: !unlocked,
    };
    if (!unlocked) {
      return { ...base, content: null, attachments: [] };
    }
    /**
     * Teachers author the quizzes, and the material editor pre-selects the right
     * options from `correct` - stripping it for them would blank the answer key on
     * the next save. Everyone else gets the content without the key.
     */
    return {
      ...base,
      content: isTeacher ? (content ?? null) : stripQuizAnswers(content),
      attachments: attachments ?? [],
    };
  }

  private extractDuration(content: unknown): string | null {
    if (!content || typeof content !== "object") return null;
    const value = (content as { duration?: unknown }).duration;
    return typeof value === "string" && value.trim() ? value : null;
  }

  async create(dto: CreateCourseDto) {
    try {
      const maxOrder = await this.prisma.course.aggregate({
        _max: { orderIndex: true },
      });
      const nextOrderIndex = (maxOrder._max.orderIndex ?? -1) + 1;

      const course = await this.prisma.course.create({
        data: {
          title: dto.title,
          description: dto.description ?? null,
          language: dto.language,
          isPublished: dto.is_published ?? false,
          orderIndex: nextOrderIndex,
          ...(dto.price !== undefined && { price: dto.price }),
        ...(dto.opening_price !== undefined && {
          openingPrice: dto.opening_price,
        }),
        ...(dto.opening_seats !== undefined && {
          openingSeats: dto.opening_seats,
        }),
          /** Курс, який народжується з пропозицією, рахує місця від своєї першої хвилини. */
          ...(dto.opening_price != null &&
            dto.opening_seats != null &&
            dto.opening_seats > 0 && { openingStartedAt: new Date() }),
          isIntegration: dto.is_integration ?? false,
          ...(dto.level !== undefined && { level: dto.level }),
          ...(dto.level_to !== undefined && { levelTo: dto.level_to }),
          ...(dto.duration_hours !== undefined && {
            durationHours: dto.duration_hours,
          }),
          ...(dto.duration_hours_manual !== undefined && {
            durationHoursManual: dto.duration_hours_manual,
          }),
          ...(dto.trial_module_count !== undefined && {
            trialModuleCount: dto.trial_module_count,
          }),
          ...(dto.trial_lesson_count !== undefined && {
            trialLessonCount: dto.trial_lesson_count,
          }),
        },
      });
      this.clearCourseCaches();
      return this.serializeCourse(course as Record<string, unknown>);
    } catch (error) {
      throw this.mapPrismaError(error);
    }
  }

  async reorderCourses(dto: ReorderCoursesDto) {
    try {
      const ids = dto.items.map((item) => item.id);
      const existingCount = await this.prisma.course.count({
        where: { id: { in: ids } },
      });
      if (existingCount !== ids.length) {
        throw new NotFoundException("Один або кілька курсів не знайдено");
      }

      await this.prisma.$transaction(
        dto.items.map((item) =>
          this.prisma.course.update({
            where: { id: item.id },
            data: { orderIndex: item.order_index },
          }),
        ),
      );

      this.clearCourseCaches();
      return { updated: dto.items.length };
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw this.mapPrismaError(error);
    }
  }

  async update(id: string, dto: UpdateCourseDto) {
    try {
      const existing = await this.prisma.course.findUnique({
        where: { id },
        select: {
          id: true,
          title: true,
          price: true,
          isPublished: true,
          durationHoursManual: true,
          openingPrice: true,
          openingSeats: true,
        },
      });
      if (!existing) {
        throw new NotFoundException(`Курс з id ${id} не знайдено`);
      }

      /**
       * An author's own duration is not overwritten by the automatic sum.
       *
       * The editor adds up the videos and saves the total whenever the course structure
       * changes - and on simply opening the course, which syncs on load. That request
       * carries `duration_hours` and nothing else. A request that also carries
       * `duration_hours_manual` is the author deciding, and is always obeyed.
       *
       * Enforced here rather than left to the editor because the rule is about the course,
       * not about one screen: an older browser tab, or a second client, would otherwise
       * quietly undo a figure somebody typed on purpose.
       */
      const automaticWrite = dto.duration_hours_manual === undefined;
      const keepTheirNumber = automaticWrite && existing.durationHoursManual;

      /**
       * Нова партія місць починається тієї хвилини, коли автор її зберіг.
       *
       * Зміною вважається інше число, а не сам факт запиту: редактор зберігає курс і
       * просто на відкритті, і повторне збереження тих самих п'ятдесяти місць не повинно
       * забувати тих, хто вже купив. Коли пропозиція зникає, дата теж зникає - інакше на
       * курсі без знижки лишалася б межа, яку ніхто не бачить і яка колись дивно
       * спрацює.
       */
      const offerAfter = {
        price:
          dto.opening_price !== undefined
            ? dto.opening_price
            : decimalToNumber(existing.openingPrice),
        seats:
          dto.opening_seats !== undefined
            ? dto.opening_seats
            : existing.openingSeats,
      };
      const offerChanged =
        (dto.opening_price !== undefined &&
          dto.opening_price !== decimalToNumber(existing.openingPrice)) ||
        (dto.opening_seats !== undefined &&
          dto.opening_seats !== existing.openingSeats);
      const offerStandsNow =
        offerAfter.price != null &&
        offerAfter.seats != null &&
        offerAfter.seats > 0;
      const openingStartedAt = !offerChanged
        ? undefined
        : offerStandsNow
          ? { openingStartedAt: new Date() }
          : { openingStartedAt: null };

      const updateData: Record<string, unknown> = {
        ...(dto.title !== undefined && { title: dto.title }),
        ...(dto.description !== undefined && {
          description: dto.description,
        }),
        ...(dto.language !== undefined && { language: dto.language }),
        ...(dto.is_published !== undefined && {
          isPublished: dto.is_published,
        }),
        ...(dto.price !== undefined && { price: dto.price }),
        ...(dto.opening_price !== undefined && {
          openingPrice: dto.opening_price,
        }),
        ...(dto.opening_seats !== undefined && {
          openingSeats: dto.opening_seats,
        }),
        ...openingStartedAt,
        ...(dto.is_integration !== undefined && {
          isIntegration: dto.is_integration,
        }),
        ...(dto.level !== undefined && { level: dto.level }),
          ...(dto.level_to !== undefined && { levelTo: dto.level_to }),
        ...(dto.duration_hours !== undefined &&
          !keepTheirNumber && {
            durationHours: dto.duration_hours,
          }),
        ...(dto.duration_hours_manual !== undefined && {
          durationHoursManual: dto.duration_hours_manual,
        }),
        ...(dto.trial_module_count !== undefined && {
          trialModuleCount: dto.trial_module_count,
        }),
        ...(dto.trial_lesson_count !== undefined && {
          trialLessonCount: dto.trial_lesson_count,
        }),
      };

      const course = await this.prisma.course.update({
        where: { id },
        data: updateData as Parameters<
          typeof this.prisma.course.update
        >[0]["data"],
      });
      this.clearCourseCaches();
      return this.serializeCourse(course as Record<string, unknown>);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      if (error instanceof BadRequestException) throw error;
      this.logger.error(
        `Course update failed for id ${id}: ${error instanceof Error ? error.message : String(error)}`
      );
      throw this.mapPrismaError(error);
    }
  }

  /** Конвертує Prisma Decimal price в number */
  private priceToNumber(price: unknown): number | null {
    if (price == null) return null;
    if (typeof price === "number" && Number.isFinite(price)) return price;
    if (typeof price === "object" && "toString" in price) {
      const n = Number((price as { toString: () => string }).toString());
      return Number.isFinite(n) ? n : null;
    }
    return null;
  }

  async delete(id: string) {
    try {
      const existing = await this.prisma.course.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!existing) {
        throw new NotFoundException(`Курс з id ${id} не знайдено`);
      }
      await this.prisma.course.delete({
        where: { id },
      });
      this.clearCourseCaches();
      return { deleted: true, id };
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw this.mapPrismaError(error);
    }
  }

  /**
   * Завантажує обкладинку в Cloudinary і зберігає secure_url у courses.image_url.
   */
  async uploadCover(courseId: string, file: Express.Multer.File) {
    try {
      /**
       * A direct existence check, not findById: covers are uploaded while the course
       * is still a draft, and findById now hides drafts from anyone but a teacher.
       */
      const existing = await this.prisma.course.findUnique({
        where: { id: courseId },
        select: { id: true },
      });
      if (!existing) {
        throw new NotFoundException(`Курс з id ${courseId} не знайдено`);
      }

      const secureUrl = await this.cloudinaryService.uploadImage(file.buffer, {
        folder: "courses",
        publicId: courseId,
      });

      const course = await this.prisma.course.update({
        where: { id: courseId },
        data: { imageUrl: secureUrl },
      });
      this.clearCourseCaches();
      return this.serializeCourse(course as Record<string, unknown>);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw error;
    }
  }

  async startTrial(userId: string, courseId: string) {
    try {
      const course = await this.prisma.course.findUnique({
        where: { id: courseId },
        select: { id: true, isPublished: true },
      });
      if (!course) {
        throw new NotFoundException(`Курс з id ${courseId} не знайдено`);
      }
      if (course.isPublished !== true) {
        throw new BadRequestException("Курс не опублікований");
      }

      const lessonsCount = await this.getCourseMaterialsCount(courseId);
      if (lessonsCount < 1) {
        throw new BadRequestException(
          "Курс ще не містить уроків і недоступний для trial",
        );
      }

      const user = await this.userService.findUserById(userId);
      if (!user)
        throw new NotFoundException(`Користувач з id ${userId} не знайдено`);
      if (user.role !== Role.student) {
        throw new BadRequestException("Тільки студент може активувати trial");
      }

      const existingAccess = await this.prisma.userCourseAccess.findUnique({
        where: { userId_courseId: { userId, courseId } },
      });
      if (existingAccess) {
        throw new ConflictException(
          "У вас вже є доступ до цього курсу (trial, купівля або підписка)"
        );
      }

      /**
       * No trialEndsAt: the trial is a standing free tier, not a countdown, so it
       * is never given an end date.
       */
      await this.prisma.userCourseAccess.create({
        data: {
          userId,
          courseId,
          accessType: UserCourseAccessType.trial,
        },
      });

      return {
        course_id: courseId,
        access_type: "trial" as const,
      };
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof BadRequestException ||
        error instanceof ConflictException
      ) {
        throw error;
      }
      throw this.mapPrismaError(error);
    }
  }

  private clearCourseCaches(): void {
    this.listCache.clear();
    this.listInflight.clear();
  }

  private refreshCourseList(
    cacheKey: string,
    where: CourseListWhere,
  ): Promise<CourseListItem[]> {
    const inflight = this.listInflight.get(cacheKey);
    if (inflight) return inflight;

    const task = (async () => {
      const [courses, { videos: videoByCourse, lessons: lessonsByCourse }] =
        await Promise.all([
          this.prisma.course.findMany({
            where,
            orderBy: [{ orderIndex: "asc" }, { createdAt: "desc" }],
          }),
          this.countLessonsByCourseIds(),
        ]);
      const seatsTaken = await this.seatsTakenByCourse(courses);
      const list: CourseListItem[] = courses.map((c) => ({
        ...this.withOpeningOffer(
          this.serializeCourse(c as Record<string, unknown>),
          seatsTaken.get(c.id) ?? 0,
        ),
        videoLessonCount: videoByCourse.get(c.id) ?? 0,
        lessonsCount: lessonsByCourse.get(c.id) ?? 0,
        avgVideoLessonMinutes: null,
      }));
      this.listCache.set(cacheKey, { at: Date.now(), data: list });
      return list;
    })().finally(() => {
      this.listInflight.delete(cacheKey);
    });

    this.listInflight.set(cacheKey, task);
    return task;
  }

  /**
   * Nested Prisma include walks course → modules → materials → attachments
   * sequentially (4 RTTs to remote Postgres). Fetch all four in parallel.
   */
  private async loadCourseTree(
    id: string,
    /**
     * Drafts are the teacher's working copy. She has to see a material she has just
     * imported in order to publish it; a student must not see it at all - an empty
     * practice in the lesson list is worse than no practice, because it reads as the
     * course being broken rather than unfinished.
     */
    isTeacher = false,
  ): Promise<Record<string, unknown> | null> {
    const [course, modules, materials, questionBlocks, attachments] = await Promise.all([
      this.prisma.course.findUnique({ where: { id } }),
      this.prisma.courseModule.findMany({
        where: { courseId: id },
        orderBy: { orderIndex: "asc" },
      }),
      this.prisma.courseMaterial.findMany({
        where: { module: { courseId: id }, ...(isTeacher ? {} : PUBLISHED) },
        orderBy: { orderIndex: "asc" },
        select: {
          id: true,
          moduleId: true,
          type: true,
          title: true,
          content: true,
          /**
           * Whether a quiz is the practice after a lesson or the test after a module,
           * and the percentage its test needs. Both are properties of the material, so
           * the editor has to be able to read back what it set; without them it would
           * open every quiz on its defaults and quietly reset the mode on save.
           */
          quizMode: true,
          passingScore: true,
          /** Which video a practice hangs under, so the lesson list can nest it. */
          parentMaterialId: true,
          orderIndex: true,
          /**
           * Null while the material is still a draft. Only a teacher ever receives such a
           * row at all, and her editor needs the flag to mark it and to offer the publish.
           */
          publishedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      /**
       * Which blocks each practice actually contains, so the lesson list can say
       * "Grammatik, Lesen" under it. Grouped rather than counted per material: one query
       * for the whole course instead of one per practice.
       *
       * Counted over published questions only, for a student. A block whose questions are
       * all still drafts is a block with nothing in it: naming it in the list promises a
       * task and then opens an empty screen, which is the same broken look as an empty
       * practice. The teacher counts every question, drafts included - she has to see the
       * block in order to publish it.
       */
      this.prisma.question.groupBy({
        by: ["materialId", "block"],
        where: {
          material: { module: { courseId: id } },
          ...(isTeacher ? {} : PUBLISHED),
        },
      }),
      this.prisma.materialAttachment.findMany({
        where: { material: { module: { courseId: id } } },
        orderBy: { orderIndex: "asc" },
        select: {
          id: true,
          materialId: true,
          kind: true,
          title: true,
          url: true,
          fileName: true,
          mimeType: true,
          sizeBytes: true,
          orderIndex: true,
        },
      }),
    ]);
    if (!course) return null;

    /** Kept in the enum's order, so the subtitle always reads the same way round. */
    const blockOrder = Object.values(PracticeBlock) as PracticeBlock[];
    const blocksByMaterial = new Map<string, PracticeBlock[]>();
    for (const row of questionBlocks) {
      const found = blocksByMaterial.get(row.materialId) ?? [];
      found.push(row.block);
      blocksByMaterial.set(row.materialId, found);
    }
    for (const [materialId, blocks] of blocksByMaterial) {
      blocksByMaterial.set(
        materialId,
        blockOrder.filter((block) => blocks.includes(block)),
      );
    }

    const attachmentsByMaterial = new Map<string, Array<Record<string, unknown>>>();
    for (const item of attachments) {
      const { materialId, ...rest } = item;
      const list = attachmentsByMaterial.get(materialId) ?? [];
      list.push(rest);
      attachmentsByMaterial.set(materialId, list);
    }

    const materialsByModule = new Map<string, Array<Record<string, unknown>>>();
    for (const material of materials) {
      const list = materialsByModule.get(material.moduleId) ?? [];
      list.push({
        ...material,
        blocks: blocksByMaterial.get(material.id) ?? [],
        attachments: attachmentsByMaterial.get(material.id) ?? [],
      });
      materialsByModule.set(material.moduleId, list);
    }

    return {
      ...(course as Record<string, unknown>),
      modules: modules.map((mod) => ({
        ...mod,
        materials: materialsByModule.get(mod.id) ?? [],
      })),
    };
  }

  /** Один SQL замість двох Prisma-запитів - критично при remote Render DB. */
  private async countLessonsByCourseIds(): Promise<{
    lessons: Map<string, number>;
    videos: Map<string, number>;
  }> {
    const rows = await this.prisma.$queryRaw<LessonCountRow[]>`
      SELECT
        m.course_id AS course_id,
        COUNT(mat.id)::int AS lessons,
        COUNT(mat.id) FILTER (WHERE mat.type = 'video')::int AS videos
      FROM course_modules m
      LEFT JOIN course_materials mat ON mat.module_id = m.id
      GROUP BY m.course_id
    `;
    const lessons = new Map<string, number>();
    const videos = new Map<string, number>();
    for (const row of rows) {
      lessons.set(row.course_id, Number(row.lessons));
      videos.set(row.course_id, Number(row.videos));
    }
    return { lessons, videos };
  }

  private async getCourseMaterialsCount(courseId: string): Promise<number> {
    return this.prisma.courseMaterial.count({
      where: { module: { courseId } },
    });
  }

  /** Перетворює Decimal price на number для JSON-відповіді */
  private serializeCourse<T extends Record<string, unknown>>(course: T): T {
    if (course == null || typeof course !== "object") return course;
    const price = course.price;
    const priceAsNumber =
      price != null && typeof price === "object" && "toString" in price
        ? Number((price as { toString: () => string }).toString())
        : price != null
          ? Number(price)
          : null;
    const { imageUrl, ...rest } = course as T & {
      imageUrl?: string | null;
    };
    return {
      ...this.stripAttachmentStorageKeys(rest as Record<string, unknown>),
      price: priceAsNumber,
      openingPrice: decimalToNumber(course.openingPrice),
      image_url: imageUrl ?? null,
    } as unknown as T;
  }

  private stripAttachmentStorageKeys(
    course: Record<string, unknown>,
  ): Record<string, unknown> {
    const modules = course.modules;
    if (!Array.isArray(modules)) return course;
    return {
      ...course,
      modules: modules.map((mod: Record<string, unknown>) => {
        const materials = mod.materials;
        if (!Array.isArray(materials)) return mod;
        return {
          ...mod,
          materials: materials.map((mat: Record<string, unknown>) => {
            const attachments = mat.attachments;
            if (!Array.isArray(attachments)) return mat;
            return {
              ...mat,
              attachments: attachments.map(
                (item: Record<string, unknown>) => {
                  const { storageKey: _storageKey, ...rest } = item;
                  return rest;
                },
              ),
            };
          }),
        };
      }),
    };
  }

  /**
   * Скільки місць за ціною відкриття вже зайнято, по курсах.
   *
   * Один запит на весь каталог, а не по запиту на картку. Рахуються тільки оплачені
   * доступи: той, кому викладачка відкрила курс руками, грошей не платив, і забирати
   * через нього місце в покупця було б неправдою просто в числі на сторінці.
   */
  /**
   * Скільки місць поточної партії вже зайнято, по курсах.
   *
   * Приймає курси, а не їхні ідентифікатори, бо межа в кожного своя: лічильник рахує
   * покупки від тієї хвилини, коли автор відкрив саме цю партію місць. Один запит із
   * `OR` замість запиту на курс - сторінка каталогу малює десяток карток одразу.
   */
  private async seatsTakenByCourse(
    courses: { id: string; openingStartedAt?: Date | null }[],
  ): Promise<Map<string, number>> {
    if (courses.length === 0) return new Map();
    const rows = await this.prisma.userCourseAccess.groupBy({
      by: ["courseId"],
      where: {
        OR: courses.map((course) => ({
          courseId: course.id,
          ...paidSeatSince(course.openingStartedAt),
        })),
      },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.courseId, row._count._all]));
  }

  /**
   * Пропозиція відкриття в тому вигляді, у якому її читає картка.
   *
   * Одне поле, яке або є, або його немає: намалювати перекреслену ціну з чогось іншого
   * сторінка не може, і це навмисно. Знижка, якої сервер не підтвердив, не повинна мати
   * жодного способу з'явитися на екрані.
   */
  private withOpeningOffer<T extends Record<string, unknown>>(
    course: T,
    seatsTaken: number,
  ): T {
    const offer = openingOffer(course as unknown as CoursePricing, seatsTaken);
    return {
      ...course,
      opening_offer: offer
        ? {
            price: offer.price,
            full_price: offer.fullPrice,
            seats: offer.seats,
            seats_left: offer.seatsLeft,
          }
        : null,
    } as unknown as T;
  }

  private mapPrismaError(error: unknown): never {
    if (error instanceof NotFoundException) throw error;
    if (error instanceof BadRequestException) throw error;
    const message = error instanceof Error ? error.message : "Unknown error";
    throw new BadRequestException(message);
  }
}
