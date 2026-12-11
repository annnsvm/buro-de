import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { Role } from "src/generated/prisma/enums";
import { Roles } from "../auth/decorators/roles.decorator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { GrantAccessDto } from "./dto/grant-access.dto";
import { StudentsService, type StudentRow } from "./students.service";

/**
 * The teacher's view of who is on the platform, and the two buttons that change it.
 *
 * Teacher-only for the whole class. Every route here reads or writes other people's
 * accounts, so the guard belongs on the controller rather than on each method: a route
 * added later without a decorator would otherwise be open to any signed-in student.
 */
@ApiTags("students")
@Controller("students")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.teacher)
@ApiBearerAuth("access_token")
export class StudentsController {
  constructor(private readonly students: StudentsService) {}

  @Get()
  @ApiOperation({
    summary: "Усі студенти з їхніми курсами та прогресом",
    description:
      "Для кожного студента: пошта, імʼя, дата реєстрації і список курсів. " +
      "У кожного курсу access: trial (пробний), purchase (куплений), granted (виданий " +
      "викладачем) або subscription, плюс пройдено/усього і відсоток.",
  })
  @ApiResponse({ status: 200, description: "Масив студентів" })
  @ApiResponse({ status: 403, description: "Доступ тільки для вчителів" })
  list(): Promise<StudentRow[]> {
    return this.students.list();
  }

  @Post("access")
  @ApiOperation({
    summary: "Відкрити курс студенту за поштою",
    description:
      "Відкриває весь курс і надсилає студенту лист. Якщо в нього вже був пробний " +
      "доступ - підвищує його. Якщо курс уже відкритий повністю - нічого не змінює і " +
      "листа не шле.",
  })
  @ApiResponse({ status: 201, description: "Курс відкрито" })
  @ApiResponse({ status: 404, description: "Немає такого акаунта або курсу" })
  grant(@Body() dto: GrantAccessDto) {
    return this.students.grantAccess(dto.email, dto.course_id);
  }

  @Delete(":userId")
  @ApiOperation({
    summary: "Видалити акаунт студента",
    description:
      "М'яке видалення: акаунт перестає існувати для платформи, людина більше не " +
      "зайде, а її пошта звільняється - з неї можна зареєструватися наново. Оплати, " +
      "прогрес і роботи лишаються в базі, бо дані про платежі закон вимагає зберігати. " +
      "Контакт у Brevo видаляється. Акаунти викладачів видалити не можна.",
  })
  @ApiParam({ name: "userId", description: "UUID студента" })
  @ApiResponse({ status: 200, description: "Акаунт видалено, пошта звільнена" })
  @ApiResponse({ status: 400, description: "Це не акаунт студента" })
  @ApiResponse({ status: 404, description: "Немає такого акаунта" })
  remove(@Param("userId") userId: string) {
    return this.students.deleteAccount(userId);
  }

  @Delete(":userId/access/:courseId")
  @ApiOperation({
    summary: "Забрати доступ до курсу",
    description:
      "Видаляє доступ. Прогрес студента лишається - він живе окремо, і якщо доступ " +
      "повернути, усе пройдене буде на місці.",
  })
  @ApiParam({ name: "userId", description: "UUID студента" })
  @ApiParam({ name: "courseId", description: "UUID курсу" })
  @ApiResponse({ status: 200, description: "Доступ забрано" })
  @ApiResponse({ status: 404, description: "Такого доступу немає" })
  revoke(@Param("userId") userId: string, @Param("courseId") courseId: string) {
    return this.students.revokeAccess(userId, courseId);
  }
}
