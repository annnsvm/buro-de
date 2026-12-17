import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { OptionalJwtAuthGuard } from "../auth/guards/optional-jwt-auth.guard";
import { Roles } from "../auth/decorators/roles.decorator";
import { RolesGuard } from "../auth/guards/roles.guard";
import { Role } from "src/generated/prisma/enums";
import type { UserWithoutPassword } from "../user/types/user-response.type";
import { CourseService } from "./course.service";
import { CreateCourseDto } from "./dto/create-course.dto";
import {
  ListCoursesQueryDto,
  PublicationStatus,
} from "./dto/list-courses-query.dto";
import { UpdateCourseDto } from "./dto/update-course.dto";
import { ReorderCoursesDto } from "./dto/reorder-courses.dto";
import { MulterExceptionFilter } from "./filters/multer-exception.filter";
import { courseCoverMulterOptions } from "./multer-course-cover.config";

@ApiTags("courses")
@Controller("courses")
export class CoursesController {
  constructor(private readonly courseService: CourseService) {}

  @Get()
  @ApiOperation({
    summary: "Список опублікованих курсів (каталог)",
    description:
      "Публічний каталог опублікованих курсів (is_published = true). Опційні query: search (підрядок у title АБО description, без урахування регістру), language, integration, level. У відповіді: price, isIntegration, level, durationHours, videoLessonCount, lessonsCount, avgVideoLessonMinutes (середня тривалість відеоуроку).",
  })
  @ApiQuery({
    name: "search",
    required: false,
    description: "Пошук по назві або опису курсу",
  })
  @ApiQuery({ name: "language", required: false, enum: ["en", "de"] })
  @ApiQuery({
    name: "integration",
    required: false,
    type: Boolean,
    description:
      "true - тільки інтеграційні курси, false - тільки мовні. Без параметра - усі.",
  })
  @ApiQuery({ name: "level", required: false, enum: ["A0", "A1", "A2", "B1", "B2"] })
  @ApiResponse({
    status: 200,
    description:
      "Масив опублікованих курсів (поля: price, isIntegration, level, durationHours, image_url, videoLessonCount тощо)",
  })
  list(@Query() query: ListCoursesQueryDto) {
    return this.courseService.findAll(query, {
      publicationFilter: PublicationStatus.published,
    });
  }

  @Get("manage")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.teacher)
  @ApiBearerAuth("access_token")
  @ApiOperation({
    summary: "Усі курси для управління (вчитель)",
    description:
      "Список усіх курсів (опублікованих і неопублікованих). Тільки для вчителів. Ті ж query-параметри, що й для каталогу: search, language, integration, level.",
  })
  @ApiQuery({
    name: "search",
    required: false,
    description: "Пошук по назві або опису курсу",
  })
  @ApiQuery({ name: "language", required: false, enum: ["en", "de"] })
  @ApiQuery({
    name: "integration",
    required: false,
    type: Boolean,
    description:
      "true - тільки інтеграційні курси, false - тільки мовні. Без параметра - усі.",
  })
  @ApiQuery({ name: "level", required: false, enum: ["A0", "A1", "A2", "B1", "B2"] })
  @ApiQuery({
    name: "publication_status",
    required: false,
    enum: PublicationStatus,
    description:
      "all - усі, published - тільки опубліковані, unpublished - тільки неопубліковані. За замовчуванням all.",
  })
  @ApiResponse({
    status: 200,
    description: "Масив курсів з videoLessonCount",
  })
  @ApiResponse({ status: 401, description: "Не авторизовано" })
  @ApiResponse({ status: 403, description: "Доступ тільки для вчителів" })
  manage(@Query() query: ListCoursesQueryDto) {
    const publicationFilter =
      query.publication_status ?? PublicationStatus.all;
    return this.courseService.findAll(query, { publicationFilter });
  }

  @Get("me")
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth("access_token")
  @ApiOperation({
    summary: "Мої курси (з доступом)",
    description:
      "Список курсів, до яких у поточного користувача є активний доступ: trial (не прострочений), purchase або subscription. JWT обов'язковий. Порожній масив, якщо доступів немає.",
  })
  @ApiResponse({
    status: 200,
    description:
      "Масив курсів з videoLessonCount та my_access: { access_type, trial_ends_at? }",
  })
  @ApiResponse({ status: 401, description: "Не авторизовано" })
  myAccessibleCourses(@CurrentUser("id") userId: string) {
    return this.courseService.findMyAccessibleCourses(userId);
  }

  @Get(":id")
  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth("access_token")
  @ApiOperation({
    summary: "Один курс по id (з модулями та матеріалами)",
    description:
      "Структура курсу (модулі + матеріали) з поетапним доступом до вмісту. JWT опційний. " +
      "Завжди повертаються id, title, type, order_index та duration матеріалу. " +
      "Поле content і attachments приходять лише для доступних модулів: " +
      "вчителю - усі; після купівлі чи підписки - усі; на trial - лише вступні модулі (0 і 1); " +
      "гостю та після закінчення trial - жодного (content: null, locked: true). " +
      "Правильні відповіді на квізи не повертаються нікому - перевірка виконується на сервері. " +
      "Неопубліковані курси видно лише вчителю (інакше 404). " +
      "За наявності доступу у відповіді також my_access.",
  })
  @ApiParam({ name: "id", description: "UUID курсу" })
  @ApiResponse({
    status: 200,
    description: "Курс з полем modules; кожен модуль містить materials",
    schema: {
      example: {
        id: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
        teacherId: "u1000000-0000-0000-0000-000000000001",
        title: "German A1 Basics",
        description: "Introduction to German language.",
        language: "en",
        isPublished: true,
        price: 29.99,
        isIntegration: false,
        level: "A1",
        durationHours: 12,
        createdAt: "2025-02-16T10:00:00.000Z",
        updatedAt: "2025-02-16T10:00:00.000Z",
        modules: [
          {
            id: "m1000000-0000-0000-0000-000000000001",
            courseId: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
            title: "Module 1: Basics",
            orderIndex: 0,
            createdAt: "2025-02-16T10:00:00.000Z",
            updatedAt: "2025-02-16T10:00:00.000Z",
            materials: [
              {
                id: "mat10000-0000-0000-0000-00000000001",
                moduleId: "m1000000-0000-0000-0000-000000000001",
                type: "video",
                title: "Greetings",
                duration: "07:12",
                locked: false,
                content: { youtube_video_id: "abc123", duration: "07:12" },
                attachments: [],
                orderIndex: 0,
                createdAt: "2025-02-16T10:00:00.000Z",
                updatedAt: "2025-02-16T10:00:00.000Z",
              },
              {
                id: "mat10000-0000-0000-0000-00000000002",
                moduleId: "m1000000-0000-0000-0000-000000000001",
                type: "quiz",
                title: "Module 1 check",
                duration: null,
                locked: true,
                content: null,
                attachments: [],
                orderIndex: 1,
                createdAt: "2025-02-16T10:00:00.000Z",
                updatedAt: "2025-02-16T10:00:00.000Z",
              },
            ],
          },
          {
            id: "m1000000-0000-0000-0000-000000000002",
            courseId: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
            title: "Module 2: Grammar",
            orderIndex: 1,
            createdAt: "2025-02-16T10:00:00.000Z",
            updatedAt: "2025-02-16T10:00:00.000Z",
            materials: [],
          },
        ],
      },
    },
  })
  @ApiResponse({ status: 404, description: "Курс не знайдено" })
  @ApiResponse({
    status: 200,
    description:
      "При наявному доступі до курсу у відповіді є my_access: { access_type, trial_ends_at?, first_module_id? }",
  })
  getById(
    @CurrentUser() user: UserWithoutPassword | undefined,
    @Param("id") id: string,
  ) {
    return this.courseService.findById(
      id,
      true,
      user ? { id: user.id, role: user.role } : null,
    );
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.teacher)
  @ApiBearerAuth("access_token")
  @ApiOperation({
    summary: "Створити курс",
    description:
      "Тільки для вчителів. Створити новий курс. Повертає створений курс.",
  })
  @ApiBody({ type: CreateCourseDto })
  @ApiResponse({ status: 201, description: "Курс створено" })
  @ApiResponse({ status: 400, description: "Помилка валідації" })
  @ApiResponse({ status: 401, description: "Не авторизовано" })
  @ApiResponse({ status: 403, description: "Тільки для вчителів" })
  create(@Body() dto: CreateCourseDto) {
    return this.courseService.create(dto);
  }

  @Patch("reorder")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.teacher)
  @ApiBearerAuth("access_token")
  @ApiOperation({
    summary: "Змінити порядок курсів у каталозі",
    description:
      "Тільки для вчителів. Body: items - масив { id, order_index }. Оновлює order_index для кожного курсу.",
  })
  @ApiBody({ type: ReorderCoursesDto })
  @ApiResponse({ status: 200, description: "Порядок оновлено" })
  @ApiResponse({ status: 404, description: "Курс не знайдено" })
  reorder(@Body() dto: ReorderCoursesDto) {
    return this.courseService.reorderCourses(dto);
  }

  @Patch(":id")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.teacher)
  @ApiBearerAuth("access_token")
  @ApiOperation({
    summary: "Оновити курс",
    description:
      "Тільки для вчителів. Оновити курс за id. Поля body: title, description, language, is_published, price, is_integration, level, duration_hours (усі опційні). 404, якщо не знайдено.",
  })
  @ApiParam({ name: "id", description: "UUID курсу" })
  @ApiBody({ type: UpdateCourseDto })
  @ApiResponse({ status: 200, description: "Курс оновлено" })
  @ApiResponse({ status: 404, description: "Курс не знайдено" })
  @ApiResponse({ status: 400, description: "Помилка валідації" })
  @ApiResponse({ status: 401, description: "Не авторизовано" })
  @ApiResponse({ status: 403, description: "Тільки для вчителів" })
  update(@Param("id") id: string, @Body() dto: UpdateCourseDto) {
    return this.courseService.update(id, dto);
  }

  @Delete(":id")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.teacher)
  @ApiBearerAuth("access_token")
  @ApiOperation({
    summary: "Видалити курс",
    description:
      "Видалити курс за id. Модулі та матеріали видаляються каскадно. 404, якщо не знайдено.",
  })
  @ApiParam({ name: "id", description: "UUID курсу" })
  @ApiResponse({ status: 200, description: "Курс видалено" })
  @ApiResponse({ status: 404, description: "Курс не знайдено" })
  @ApiResponse({ status: 401, description: "Не авторизовано" })
  @ApiResponse({ status: 403, description: "Тільки для вчителів" })
  delete(@Param("id") id: string) {
    return this.courseService.delete(id);
  }

  @Post(":id/cover")
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.teacher)
  @UseFilters(MulterExceptionFilter)
  @UseInterceptors(FileInterceptor("file", courseCoverMulterOptions))
  @ApiConsumes("multipart/form-data")
  @ApiBearerAuth("access_token")
  @ApiOperation({
    summary: "Завантажити обкладинку курсу",
    description:
      "Тільки для вчителів. Multipart поле **file** (JPEG, PNG, WebP, до 5 MB). Файл завантажується в Cloudinary (папка `courses`), у БД зберігається `secure_url` у `image_url`. Повертає оновлений курс (як у PATCH). 404, якщо курс не знайдено.",
  })
  @ApiParam({ name: "id", description: "UUID курсу" })
  @ApiBody({
    description: "Обкладинка курсу",
    schema: {
      type: "object",
      required: ["file"],
      properties: {
        file: {
          type: "string",
          format: "binary",
          description: "Зображення: image/jpeg, image/png, image/webp",
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: "Курс оновлено; у відповіді є image_url (URL з Cloudinary)",
    schema: {
      example: {
        id: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
        title: "German A1 Basics",
        image_url:
          "https://res.cloudinary.com/demo/image/upload/v1/courses/xxx.jpg",
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: "Файл відсутній, невалідний тип або > 5 MB",
  })
  @ApiResponse({ status: 401, description: "Не авторизовано" })
  @ApiResponse({ status: 403, description: "Тільки для вчителів" })
  @ApiResponse({ status: 404, description: "Курс не знайдено" })
  @ApiResponse({ status: 500, description: "Помилка Cloudinary" })
  uploadCover(
    @Param("id") id: string,
    @UploadedFile() file: Express.Multer.File | undefined
  ) {
    if (!file?.buffer?.length) {
      throw new BadRequestException(
        "Потрібно передати файл у полі file (multipart/form-data)"
      );
    }
    return this.courseService.uploadCover(id, file);
  }

  @Post(":id/start-trial")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.student)
  @ApiBearerAuth("access_token")
  @ApiOperation({
    summary: "Розпочати пробний період",
    description:
      "Тільки для студентів. Розпочати пробний період для курсу (доступ до двох вступних модулів: модуль 0 з інструкціями та перший навчальний модуль). Повертає course_id, access_type, trial_ends_at.",
  })
  @ApiParam({ name: "id", description: "UUID курсу" })
  @ApiResponse({
    status: 200,
    description: "Пробний період розпочато",
    schema: {
      type: "object",
      properties: {
        course_id: {
          type: "string",
          format: "uuid",
          example: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
        },
        access_type: { type: "string", enum: ["trial"], example: "trial" },
        trial_ends_at: {
          type: "string",
          format: "date-time",
          example: "2025-03-07T12:00:00.000Z",
        },
      },
      required: ["course_id", "access_type", "trial_ends_at"],
    },
  })
  @ApiResponse({
    status: 400,
    description: "Курс не опублікований або не студент",
  })
  @ApiResponse({ status: 404, description: "Курс не знайдено" })
  @ApiResponse({ status: 409, description: "Вже є доступ до курсу" })
  @ApiResponse({ status: 401, description: "Не авторизовано" })
  @ApiResponse({ status: 403, description: "Тільки для студентів" })
  startTrial(@CurrentUser("id") userId: string, @Param("id") id: string) {
    return this.courseService.startTrial(userId, id);
  }
}
