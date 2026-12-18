import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { BrevoModule } from "../brevo/brevo.module";
import { ClubModule } from "../club/club.module";
import { UserModule } from "../user/user.module";
import { MailModule } from "../mail/mail.module";
import { PaymentFulfillmentService } from "./payment-fulfillment.service";
import { PaymentService } from "./payment.service";
import { PaymentsController } from "./payments.controller";
import { PrismaModule } from "src/prisma/prisma.module";
import { SubscriptionsController } from "./subscriptions.controller";
import { SubscriptionsService } from "./subscriptions.service";
import { WebhookController } from "./webhook.controller";
import { WebhookService } from "./webhook.service";

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    UserModule,
    MailModule,
    BrevoModule,
    ClubModule,
  ],
  controllers: [
    SubscriptionsController,
    PaymentsController,
    WebhookController,
  ],
  providers: [
    SubscriptionsService,
    PaymentService,
    PaymentFulfillmentService,
    WebhookService,
  ],
  exports: [SubscriptionsService, PaymentService, PaymentFulfillmentService],
})
export class SubscriptionsModule {}
