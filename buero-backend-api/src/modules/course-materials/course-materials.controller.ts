import {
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
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PracticeBlock, Role } from 'src/generated/prisma/enums';
import type { UserWithoutPassword } from '../user/types/user-response.type';
import { QuestionImportService } from '../exercises/import/question-import.service';
import { ImportQuestionsDto } from '../exercises/import/import-questions.dto';
import { QuestionEditorService } from '../exercises/question-editor.service';
import { practiceAudioMulterOptions } from '../exercises/multer-practice-audio.config';
import {
  ReorderQuestionsDto,
  SavePracticeElementDto,
  SaveQuestionDto,
} from '../exercises/question-editor.dto';
import { CourseMaterialService } from './course-material.service';
import { CreateCourseMaterialDto } from './dto/create-course-material.dto';
import { UpdateCourseMaterialDto } from './dto/update-course-material.dto';

@ApiTags('course-materials')
@Controller('courses/:courseId/modules/:moduleId/materials')
export class CourseMaterialsController {
  constructor(
    private readonly courseMaterialService: CourseMaterialService,
    private readonly questionImport: QuestionImportService,
    private readonly questionEditor: QuestionEditorService,
  ) {}

  @Get()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access_token')
  @ApiOperation({
    summary: 'Список матеріалів модуля',
    description:
      'Список матеріалів модуля. Доступ: вчитель - завжди; студент - лише за наявності доступу до курсу. 403 при відсутності доступу.',
  })
  @ApiParam({ name: 'courseId', description: 'UUID курсу' })
  @ApiParam({ name: 'moduleId', description: 'UUID модуля' })
  @ApiResponse({ status: 200, description: 'Список матеріалів' })
  @ApiResponse({ status: 403, description: 'Немає доступу до курсу' })
  @ApiResponse({ status: 404, description: 'Курс або модуль не знайдено' })
  @ApiResponse({ status: 401, description: 'Не авторизовано' })
  async list(
    @CurrentUser() user: UserWithoutPassword,
    @Param('courseId') courseId: string,
    @Param('moduleId') moduleId: string,
  ) {
    await this.courseMaterialService.assertCanAccessModule(
      user.id,
      user.role,
      courseId,
      moduleId,
    );
    const locked = await this.courseMaterialService.lockedMaterialIds(
      user.id,
      user.role,
      courseId,
      moduleId,
    );
    return this.courseMaterialService.findAllByModuleId(
      courseId,
      moduleId,
      user.role,
      locked,
    );
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access_token')
  @ApiOperation({
    summary: 'Один матеріал по id',
    description:
      'Один матеріал по id. Доступ: вчитель - завжди; студент - лише за наявності доступу до курсу. 403 при відсутності доступу.',
  })
  @ApiParam({ name: 'courseId', description: 'UUID курсу' })
  @ApiParam({ name: 'moduleId', description: 'UUID модуля' })
  @ApiParam({ name: 'id', description: 'UUID матеріалу' })
  @ApiResponse({ status: 200, description: 'Матеріал знайдено' })
  @ApiResponse({ status: 403, description: 'Немає доступу до курсу' })
  @ApiResponse({ status: 404, description: 'Курс, модуль або матеріал не знайдено' })
  @ApiResponse({ status: 401, description: 'Не авторизовано' })
  async getById(
    @CurrentUser() user: UserWithoutPassword,
    @Param('courseId') courseId: string,
    @Param('moduleId') moduleId: string,
    @Param('id') id: string,
  ) {
    await this.courseMaterialService.assertCanAccessModule(
      user.id,
      user.role,
      courseId,
      moduleId,
      id,
    );
    /**
     * No bookmark is written here. This endpoint is the editor's: a student never calls it,
     * because the whole course tree arrives in one request and opening a lesson is
     * navigation inside the page. The lesson the student is reading is reported explicitly
     * by `POST /progress/opened`.
     */
    return this.courseMaterialService.findOne(
      courseId,
      moduleId,
      id,
      user.role,
    );
  }

  @Get(":id/questions")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.teacher)
  @ApiBearerAuth('access_token')
  @ApiOperation({
    summary: 'Питання квізу для редагування',
    description:
      'Повертає питання разом із правильними відповідями - на відміну від ендпоінту для студента. Тільки для вчителів.',
  })
  @ApiResponse({ status: 200, description: 'Список питань' })
  listQuestions(
    @Param('courseId') courseId: string,
    @Param('moduleId') moduleId: string,
    @Param('id') materialId: string,
  ) {
    return this.questionEditor.list(courseId, moduleId, materialId);
  }

  @Post(":id/publish")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.teacher)
  @ApiBearerAuth('access_token')
  @ApiOperation({
    summary: 'Опублікувати матеріал для студентів',
    description:
      'Робить видимими питання, тексти й записи, які ще не опубліковані. З параметром ' +
      'block - лише цього блоку, щоб готову граматику можна було показати, поки Hören ще ' +
      'пишеться. Без нього - весь матеріал. ' +
      'Імпорт і ручне додавання нічого студентам не показують, поки вчитель не натисне це. ' +
      'Виправлення вже опублікованого доходить до студента одразу й публікації не потребує. ' +
      'Тільки для вчителів.',
  })
  @ApiQuery({
    name: 'block',
    required: false,
    enum: PracticeBlock,
    description: 'Опублікувати лише цей блок. Без нього - увесь матеріал.',
  })
  @ApiResponse({
    status: 200,
    description: 'Скільки питань і матеріалів стало видимими',
  })
  publishMaterial(
    @Param('courseId') courseId: string,
    @Param('moduleId') moduleId: string,
    @Param('id') materialId: string,
    @Query('block') block?: PracticeBlock,
  ) {
    return this.questionEditor.publish(courseId, moduleId, materialId, block);
  }

  @Post(":id/questions")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.teacher)
  @ApiBearerAuth('access_token')
  @ApiOperation({ summary: 'Додати питання до квізу' })
  @ApiBody({ type: SaveQuestionDto })
  @ApiResponse({ status: 400, description: 'Питання неможливо пройти' })
  createQuestion(
    @Param('courseId') courseId: string,
    @Param('moduleId') moduleId: string,
    @Param('id') materialId: string,
    @Body() dto: SaveQuestionDto,
  ) {
    return this.questionEditor.save(courseId, moduleId, materialId, null, dto);
  }

  @Patch(":id/questions/:questionId")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.teacher)
  @ApiBearerAuth('access_token')
  @ApiOperation({ summary: 'Оновити питання' })
  @ApiBody({ type: SaveQuestionDto })
  updateQuestion(
    @Param('courseId') courseId: string,
    @Param('moduleId') moduleId: string,
    @Param('id') materialId: string,
    @Param('questionId') questionId: string,
    @Body() dto: SaveQuestionDto,
  ) {
    return this.questionEditor.save(courseId, moduleId, materialId, questionId, dto);
  }

  @Delete(":id/questions/:questionId")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.teacher)
  @ApiBearerAuth('access_token')
  @ApiOperation({ summary: 'Видалити питання' })
  deleteQuestion(
    @Param('courseId') courseId: string,
    @Param('moduleId') moduleId: string,
    @Param('id') materialId: string,
    @Param('questionId') questionId: string,
  ) {
    return this.questionEditor.remove(courseId, moduleId, materialId, questionId);
  }

  @Get(":id/elements")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.teacher)
  @ApiBearerAuth('access_token')
  @ApiOperation({
    summary: 'Тексти та аудіо практики',
    description:
      'Те, про що питають питання блоку: текст для читання, запис для аудіювання, завдання для усного.',
  })
  @ApiQuery({ name: 'block', enum: PracticeBlock, required: false })
  listElements(
    @Param('courseId') courseId: string,
    @Param('moduleId') moduleId: string,
    @Param('id') materialId: string,
    @Query('block') block?: PracticeBlock,
  ) {
    return this.questionEditor.listElements(courseId, moduleId, materialId, block);
  }

  @Post(":id/elements")
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.teacher)
  @ApiBearerAuth('access_token')
  @ApiOperation({ summary: 'Додати текст або аудіо до блоку практики' })
  @ApiBody({ type: SavePracticeElementDto })
  createElement(
    @Param('courseId') courseId: string,
    @Param('moduleId') moduleId: string,
    @Param('id') materialId: string,
    @Body() dto: SavePracticeElementDto,
  ) {
    return this.questionEditor.saveElement(courseId, moduleId, materialId, null, dto);
  }

  @Patch(":id/elements/:elementId")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.teacher)
  @ApiBearerAuth('access_token')
  @ApiOperation({ summary: 'Оновити текст або аудіо' })
  @ApiBody({ type: SavePracticeElementDto })
  updateElement(
    @Param('courseId') courseId: string,
    @Param('moduleId') moduleId: string,
    @Param('id') materialId: string,
    @Param('elementId') elementId: string,
    @Body() dto: SavePracticeElementDto,
  ) {
    return this.questionEditor.saveElement(
      courseId,
      moduleId,
      materialId,
      elementId,
      dto,
    );
  }

  @Post(":id/elements/:elementId/audio")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.teacher)
  @ApiBearerAuth('access_token')
  @UseInterceptors(FileInterceptor('file', practiceAudioMulterOptions))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Завантажити аудіо до блоку Hören',
    description:
      'MP3, OGG, WAV, M4A, AAC або WebM, до 15 МБ. Файл іде в Cloudinary, елемент зберігає лише адресу. ' +
      'Повторне завантаження замінює адресу.',
  })
  @ApiResponse({ status: 400, description: 'Непідтримуваний формат або завеликий файл' })
  uploadElementAudio(
    @Param('courseId') courseId: string,
    @Param('moduleId') moduleId: string,
    @Param('id') materialId: string,
    @Param('elementId') elementId: string,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.questionEditor.attachAudio(
      courseId,
      moduleId,
      materialId,
      elementId,
      file,
    );
  }

  @Post(":id/elements/audio-batch")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.teacher)
  @ApiBearerAuth('access_token')
  @UseInterceptors(FilesInterceptor('files', 40, practiceAudioMulterOptions))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Завантажити всі аудіо блоку одразу',
    description:
      'Файли розкладаються по записах за іменем із колонки «Матеріал». ' +
      'Відповідь каже, які зіставилися, які ні, і яких ще бракує.',
  })
  uploadElementAudioBatch(
    @Param('courseId') courseId: string,
    @Param('moduleId') moduleId: string,
    @Param('id') materialId: string,
    @UploadedFiles() files?: Express.Multer.File[],
  ) {
    return this.questionEditor.attachAudioBatch(
      courseId,
      moduleId,
      materialId,
      files ?? [],
    );
  }

  @Delete(":id/elements/:elementId")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.teacher)
  @ApiBearerAuth('access_token')
  @ApiOperation({
    summary: 'Видалити текст або аудіо',
    description: 'Питання залишаються - вони просто більше ні до чого не прив’язані.',
  })
  deleteElement(
    @Param('courseId') courseId: string,
    @Param('moduleId') moduleId: string,
    @Param('id') materialId: string,
    @Param('elementId') elementId: string,
  ) {
    return this.questionEditor.removeElement(
      courseId,
      moduleId,
      materialId,
      elementId,
    );
  }

  @Patch(":id/questions")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.teacher)
  @ApiBearerAuth('access_token')
  @ApiOperation({ summary: 'Змінити порядок питань' })
  @ApiBody({ type: ReorderQuestionsDto })
  reorderQuestions(
    @Param('courseId') courseId: string,
    @Param('moduleId') moduleId: string,
    @Param('id') materialId: string,
    @Body() dto: ReorderQuestionsDto,
  ) {
    return this.questionEditor.reorder(courseId, moduleId, materialId, dto);
  }

  @Post("import")
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.teacher)
  @ApiBearerAuth('access_token')
  @ApiOperation({
    summary: 'Імпорт питань із CSV',
    description:
      'Створює квізи модуля з авторського CSV. За замовчуванням лише показує, що буде створено (dry_run). ' +
      'Повторний імпорт того самого файлу оновлює наявні питання, а не дублює їх: ідентифікатор питання береться з колонки ID.',
  })
  @ApiParam({ name: 'courseId', description: 'UUID курсу' })
  @ApiParam({ name: 'moduleId', description: 'UUID модуля' })
  @ApiBody({ type: ImportQuestionsDto })
  @ApiResponse({ status: 200, description: 'Попередній перегляд або результат імпорту' })
  @ApiResponse({ status: 404, description: 'Модуль не знайдено або не належить курсу' })
  @ApiResponse({ status: 403, description: 'Тільки для вчителів' })
  importQuestions(
    @Param('courseId') courseId: string,
    @Param('moduleId') moduleId: string,
    @Body() dto: ImportQuestionsDto,
  ) {
    if (dto.dry_run === false) {
      return this.questionImport.commit(courseId, moduleId, dto.csv, dto.mode, {
        passingScore: dto.passing_score,
        acceptAlternatives: dto.accept_alternatives,
      });
    }
    return this.questionImport.preview(courseId, moduleId, dto.csv, dto.mode);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.teacher)
  @ApiBearerAuth('access_token')
  @ApiOperation({
    summary: 'Додати матеріал до модуля',
    description:
      'Тільки для вчителів. Body: type, title, content, order_index. 404, якщо курс або модуль не знайдено.',
  })
  @ApiParam({ name: 'courseId', description: 'UUID курсу' })
  @ApiParam({ name: 'moduleId', description: 'UUID модуля' })
  @ApiBody({ type: CreateCourseMaterialDto })
  @ApiResponse({ status: 201, description: 'Матеріал створено' })
  @ApiResponse({ status: 404, description: 'Курс або модуль не знайдено' })
  @ApiResponse({ status: 400, description: 'Помилка валідації' })
  @ApiResponse({ status: 401, description: 'Не авторизовано' })
  @ApiResponse({ status: 403, description: 'Тільки для вчителів' })
  create(
    @Param('courseId') courseId: string,
    @Param('moduleId') moduleId: string,
    @Body() dto: CreateCourseMaterialDto,
  ) {
    return this.courseMaterialService.create(courseId, moduleId, dto);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.teacher)
  @ApiBearerAuth('access_token')
  @ApiOperation({
    summary: 'Оновити матеріал',
    description: 'Тільки для вчителів. Оновити матеріал (поля для оновлення). 404, якщо не знайдено.',
  })
  @ApiParam({ name: 'courseId', description: 'UUID курсу' })
  @ApiParam({ name: 'moduleId', description: 'UUID модуля' })
  @ApiParam({ name: 'id', description: 'UUID матеріалу' })
  @ApiBody({ type: UpdateCourseMaterialDto })
  @ApiResponse({ status: 200, description: 'Матеріал оновлено' })
  @ApiResponse({ status: 404, description: 'Курс, модуль або матеріал не знайдено' })
  @ApiResponse({ status: 400, description: 'Помилка валідації' })
  @ApiResponse({ status: 401, description: 'Не авторизовано' })
  @ApiResponse({ status: 403, description: 'Тільки для вчителів' })
  update(
    @Param('courseId') courseId: string,
    @Param('moduleId') moduleId: string,
    @Param('id') id: string,
    @Body() dto: UpdateCourseMaterialDto,
  ) {
    return this.courseMaterialService.update(
      courseId,
      moduleId,
      id,
      dto,
    );
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.teacher)
  @ApiBearerAuth('access_token')
  @ApiOperation({
    summary: 'Видалити матеріал',
    description: 'Тільки для вчителів. Видалити матеріал. 404, якщо не знайдено.',
  })
  @ApiParam({ name: 'courseId', description: 'UUID курсу' })
  @ApiParam({ name: 'moduleId', description: 'UUID модуля' })
  @ApiParam({ name: 'id', description: 'UUID матеріалу' })
  @ApiResponse({ status: 200, description: 'Матеріал видалено' })
  @ApiResponse({ status: 404, description: 'Курс, модуль або матеріал не знайдено' })
  @ApiResponse({ status: 401, description: 'Не авторизовано' })
  @ApiResponse({ status: 403, description: 'Тільки для вчителів' })
  delete(
    @Param('courseId') courseId: string,
    @Param('moduleId') moduleId: string,
    @Param('id') id: string,
  ) {
    return this.courseMaterialService.delete(courseId, moduleId, id);
  }
}
