import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  CourseMaterialType,
  Role,
  UserCourseAccessType,
} from 'src/generated/prisma/enums';
import {
  getTrialScope,
  trialOpensMaterial,
} from '../../common/access/trial-scope';
import { PUBLISHED } from '../../common/content/published';
import { stripQuizAnswers } from '../../common/content/strip-quiz-answers';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateCourseMaterialDto } from './dto/create-course-material.dto';
import { UpdateCourseMaterialDto } from './dto/update-course-material.dto';

@Injectable()
export class CourseMaterialService {
  private readonly logger = new Logger(CourseMaterialService.name);

  constructor(private readonly prisma: PrismaService) {}

  async assertCanAccessCourse(
    userId: string,
    role: Role,
    courseId: string,
  ): Promise<void> {
    await this.ensureCourseExists(courseId);
    if (role === Role.teacher) return;
    const access = await this.prisma.userCourseAccess.findUnique({
      where: {
        userId_courseId: { userId, courseId },
      },
    });
    if (!access) {
      throw new ForbiddenException('Немає доступу до цього курсу');
    }
  }

  /**
   * Перевірка доступу до модуля або до одного матеріалу в ньому.
   *
   * На пробному доступі відкриті вступні модулі цілком і, якщо курс так налаштований,
   * перші уроки наступного модуля. Тому `materialId` треба передавати завжди, коли запит
   * стосується конкретного матеріалу: без нього перевіряється лише модуль, а в модулі з
   * відкритим початком це пропустило б і закриті уроки. Без `materialId` метод годиться
   * тільки для списку матеріалів, де закриті уроки й так віддаються без змісту.
   */
  async assertCanAccessModule(
    userId: string,
    role: Role,
    courseId: string,
    moduleId: string,
    materialId?: string,
  ): Promise<void> {
    await this.ensureCourseExists(courseId);
    if (role === Role.teacher) return;
    const access = await this.prisma.userCourseAccess.findUnique({
      where: { userId_courseId: { userId, courseId } },
    });
    if (!access) {
      throw new ForbiddenException('Немає доступу до цього курсу');
    }
    if (access.accessType === UserCourseAccessType.trial) {
      /** Empty means nothing is free, not that nothing is checked - see trial-scope. */
      const scope = await getTrialScope(this.prisma, courseId);
      const open =
        materialId === undefined
          ? scope.moduleIds.includes(moduleId)
          : trialOpensMaterial(scope, moduleId, materialId);
      if (!open) {
        throw new ForbiddenException(
          'На пробному періоді доступні лише безкоштовні уроки курсу',
        );
      }
    }
  }

  /**
   * Матеріали модуля, закриті для цього студента, хоча сам модуль йому відкритий.
   *
   * Буває лише на пробному доступі в модулі, з якого відкрито кілька перших уроків. Для
   * всіх інших випадків порожньо: або модуль відкритий цілком, або до нього взагалі не
   * пускає `assertCanAccessModule`.
   */
  async lockedMaterialIds(
    userId: string,
    role: Role,
    courseId: string,
    moduleId: string,
  ): Promise<ReadonlySet<string>> {
    if (role === Role.teacher) return new Set();
    const access = await this.prisma.userCourseAccess.findUnique({
      where: { userId_courseId: { userId, courseId } },
    });
    if (access?.accessType !== UserCourseAccessType.trial) return new Set();
    const scope = await getTrialScope(this.prisma, courseId);
    if (scope.partial?.moduleId !== moduleId) return new Set();
    const open = scope.partial.materialIds;
    const all = await this.prisma.courseMaterial.findMany({
      where: { moduleId },
      select: { id: true },
    });
    return new Set(all.map((mat) => mat.id).filter((id) => !open.has(id)));
  }

  private async ensureCourseExists(courseId: string): Promise<void> {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
    });
    if (!course) {
      throw new NotFoundException(`Курс з id ${courseId} не знайдено`);
    }
  }

  private async ensureModuleBelongsToCourse(
    moduleId: string,
    courseId: string,
  ): Promise<void> {
    const module = await this.prisma.courseModule.findFirst({
      where: { id: moduleId, courseId },
    });
    if (!module) {
      throw new NotFoundException(
        `Модуль з id ${moduleId} не знайдено або не належить курсу`,
      );
    }
  }

  async findAllByModuleId(
    courseId: string,
    moduleId: string,
    viewerRole?: Role,
    /** Lessons past the free start of a module on a trial: listed, but without content. */
    locked: ReadonlySet<string> = new Set(),
  ) {
    try {
      await this.ensureModuleBelongsToCourse(moduleId, courseId);
      const items = await this.prisma.courseMaterial.findMany({
        /** A draft belongs to whoever is still writing it; see `PUBLISHED`. */
        where: { moduleId, ...(viewerRole === Role.teacher ? {} : PUBLISHED) },
        orderBy: { orderIndex: 'asc' },
        include: {
          attachments: { orderBy: { orderIndex: 'asc' } },
        },
      });
      return items.map((item) => {
        if (locked.has(item.id)) {
          return { ...item, content: null, attachments: [], locked: true };
        }
        return this.toLearnerMaterial(this.omitAttachmentStorageKeys(item), viewerRole);
      });
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw this.mapError(error);
    }
  }

  /**
   * That this material exists in this module, whether or not anyone can see it yet.
   *
   * Separate from `findOne` on purpose. `findOne` answers "what may this viewer read",
   * and a draft is nothing to a student - but editing and deleting are the teacher's own
   * acts, already behind the roles guard, and they are about the material rather than
   * about its audience. Checking them through `findOne` made a draft impossible to delete
   * or correct: the very rows most likely to need both.
   */
  private async ensureMaterialInModule(moduleId: string, id: string): Promise<void> {
    const material = await this.prisma.courseMaterial.findFirst({
      where: { id, moduleId },
      select: { id: true },
    });
    if (!material) {
      throw new NotFoundException(
        `Матеріал з id ${id} не знайдено або не належить модулю`,
      );
    }
  }

  async findOne(
    courseId: string,
    moduleId: string,
    id: string,
    viewerRole?: Role,
  ) {
    try {
      await this.ensureModuleBelongsToCourse(moduleId, courseId);
      const material = await this.prisma.courseMaterial.findFirst({
        where: { id, moduleId, ...(viewerRole === Role.teacher ? {} : PUBLISHED) },
        include: {
          attachments: { orderBy: { orderIndex: 'asc' } },
        },
      });
      if (!material) {
        throw new NotFoundException(
          `Матеріал з id ${id} не знайдено або не належить модулю`,
        );
      }
      return this.toLearnerMaterial(
        this.omitAttachmentStorageKeys(material),
        viewerRole,
      );
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw this.mapError(error);
    }
  }

  async create(
    courseId: string,
    moduleId: string,
    dto: CreateCourseMaterialDto,
  ) {
    try {
      await this.ensureModuleBelongsToCourse(moduleId, courseId);
      const created = await this.prisma.courseMaterial.create({
        data: {
          moduleId,
          type: dto.type,
          title: dto.title,
          content: dto.content as object,
          orderIndex: dto.order_index,
          /**
           * New is a draft, whatever made it.
           *
           * It used to publish on the spot, on the reasoning that a teacher who creates a
           * lesson is looking at it anyway. That turned out to be the wrong way round: a
           * material is created empty and filled afterwards, so publishing at creation put
           * a blank lesson, and later a whole practice, in front of students while it was
           * still being written. The import always left this null; now the editor does the
           * same, and one button publishes it when it is ready.
           */
          ...(dto.quiz_mode !== undefined && { quizMode: dto.quiz_mode }),
          /** Null detaches a practice from its lesson; undefined leaves it where it is. */
          ...(dto.parent_material_id !== undefined && {
            parentMaterialId: dto.parent_material_id,
          }),
          ...(dto.passing_score !== undefined && {
            passingScore: dto.passing_score,
          }),
        },
      });
      return created;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw this.mapError(error);
    }
  }

  async update(
    courseId: string,
    moduleId: string,
    id: string,
    dto: UpdateCourseMaterialDto,
  ) {
    try {
      await this.ensureModuleBelongsToCourse(moduleId, courseId);
      await this.ensureMaterialInModule(moduleId, id);
      const updated = await this.prisma.courseMaterial.update({
        where: { id },
        data: {
          ...(dto.type !== undefined && { type: dto.type }),
          ...(dto.title !== undefined && { title: dto.title }),
          ...(dto.content !== undefined && { content: dto.content as object }),
          ...(dto.order_index !== undefined && { orderIndex: dto.order_index }),
          ...(dto.quiz_mode !== undefined && { quizMode: dto.quiz_mode }),
          /** Null detaches a practice from its lesson; undefined leaves it where it is. */
          ...(dto.parent_material_id !== undefined && {
            parentMaterialId: dto.parent_material_id,
          }),
          ...(dto.passing_score !== undefined && {
            passingScore: dto.passing_score,
          }),
        },
      });
      return updated;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw this.mapError(error);
    }
  }

  async delete(courseId: string, moduleId: string, id: string) {
    try {
      await this.ensureModuleBelongsToCourse(moduleId, courseId);
      await this.ensureMaterialInModule(moduleId, id);
      await this.prisma.courseMaterial.delete({
        where: { id },
      });
      return { deleted: true, id };
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw this.mapError(error);
    }
  }

  private omitAttachmentStorageKeys<
    T extends { attachments?: Array<Record<string, unknown> & { storageKey?: unknown }> },
  >(material: T): T {
    if (!material.attachments) return material;
    return {
      ...material,
      attachments: material.attachments.map((item) => {
        const { storageKey: _storageKey, ...rest } = item;
        return rest;
      }),
    };
  }

  /**
   * Access to a material is not access to its answer key: a student who paid for the
   * course must still not be able to read `correct` out of the response. Teachers
   * author the quizzes, so they keep it - the editor needs it to pre-select options.
   * An absent role means an internal lookup that never reaches a client.
   */
  private toLearnerMaterial<T extends { content?: unknown }>(
    material: T,
    viewerRole?: Role,
  ): T {
    if (viewerRole === undefined || viewerRole === Role.teacher) return material;
    return { ...material, content: stripQuizAnswers(material.content) };
  }

  private mapError(error: unknown): never {
    if (error instanceof NotFoundException) throw error;
    if (error instanceof BadRequestException) throw error;
    if (error instanceof ForbiddenException) throw error;
    const message = error instanceof Error ? error.message : 'Unknown error';
    throw new BadRequestException(message);
  }
}
