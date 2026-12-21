import { Module } from "@nestjs/common";
import { PrismaModule } from "src/prisma/prisma.module";
import { BrevoModule } from "../brevo/brevo.module";
import { MailModule } from "../mail/mail.module";
import { ClubCabinetService } from "./club-cabinet.service";
import { ClubController } from "./club.controller";
import { ClubService } from "./club.service";
import { TelegramController } from "./telegram.controller";
import { TelegramService } from "./telegram.service";

@Module({
  imports: [PrismaModule, MailModule, BrevoModule],
  controllers: [ClubController, TelegramController],
  providers: [ClubService, ClubCabinetService, TelegramService],
  exports: [ClubService],
})
export class ClubModule {}
