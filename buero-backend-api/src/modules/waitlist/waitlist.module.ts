import { Module } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { BrevoModule } from "../brevo/brevo.module";
import { MailModule } from "../mail/mail.module";
import { WaitlistController } from "./waitlist.controller";
import { WaitlistService } from "./waitlist.service";

@Module({
  imports: [PrismaModule, BrevoModule, MailModule],
  controllers: [WaitlistController],
  providers: [WaitlistService],
})
export class WaitlistModule {}
