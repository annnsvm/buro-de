import { Module } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { BrevoModule } from "../brevo/brevo.module";
import { WaitlistController } from "./waitlist.controller";
import { WaitlistService } from "./waitlist.service";

@Module({
  imports: [PrismaModule, BrevoModule],
  controllers: [WaitlistController],
  providers: [WaitlistService],
})
export class WaitlistModule {}
