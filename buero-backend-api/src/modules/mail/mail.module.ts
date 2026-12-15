import { Module } from "@nestjs/common";
import { BrevoModule } from "../brevo/brevo.module";
import { MailerService } from "./mailer.service";

@Module({
  imports: [BrevoModule],
  providers: [MailerService],
  exports: [MailerService],
})
export class MailModule {}
