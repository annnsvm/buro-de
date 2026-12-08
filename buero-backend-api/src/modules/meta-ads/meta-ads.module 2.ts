import { Global, Module } from "@nestjs/common";
import { MetaConversionsService } from "./meta-conversions.service";

/**
 * Global, like the WayForPay module beside it: the purchase it reports is fulfilled in
 * one place today, but a refund or a subscription renewal would report from another.
 */
@Global()
@Module({
  providers: [MetaConversionsService],
  exports: [MetaConversionsService],
})
export class MetaAdsModule {}
