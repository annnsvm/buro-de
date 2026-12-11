import { Module, forwardRef } from "@nestjs/common";
import { AuthController } from "./auth.controller";
import { CookieService } from "./cookie.service";
import { JwtAuthGuard } from "./guards/jwt-auth.guard";
import { OptionalJwtAuthGuard } from "./guards/optional-jwt-auth.guard";
import { UserModule } from "../user/user.module";
import { MailModule } from "../mail/mail.module";
import { BrevoModule } from "../brevo/brevo.module";
import { PrismaModule } from "../../prisma/prisma.module";
import { RolesGuard } from "./guards/roles.guard";
import { PasswordResetService } from "./password-reset.service";
import { RegistrationService } from "./registration.service";

@Module({
  imports: [forwardRef(() => UserModule), MailModule, BrevoModule, PrismaModule],
  controllers: [AuthController],
  providers: [
    CookieService,
    PasswordResetService,
    RegistrationService,
    JwtAuthGuard,
    OptionalJwtAuthGuard,
    RolesGuard,
  ],
  exports: [CookieService, JwtAuthGuard, OptionalJwtAuthGuard, RolesGuard],
})
export class AuthModule {}
