import { Module } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { AuthModule } from "../auth/auth.module";
import { BrevoModule } from "../brevo/brevo.module";
import { MailModule } from "../mail/mail.module";
import { UserModule } from "../user/user.module";
import { StudentsController } from "./students.controller";
import { StudentsService } from "./students.service";

@Module({
  /**
   * `AuthModule` and `UserModule` are here for the guards, not for this module's own code:
   * `JwtAuthGuard` resolves `UserService`, and a guard is constructed in the module that
   * declares the controller. Leaving them out compiles and unit-tests clean, and fails
   * only when the application boots.
   */
  imports: [PrismaModule, AuthModule, UserModule, MailModule, BrevoModule],
  controllers: [StudentsController],
  providers: [StudentsService],
})
export class StudentsModule {}
