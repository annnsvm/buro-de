/**
 * Sends one invented Purchase to Meta, to prove the access token works.
 *
 * Run this instead of buying a course to find out whether `META_CAPI_ACCESS_TOKEN` is
 * valid, whether the pixel id matches it, and whether the Graph API version is still
 * alive. Those three are the whole of what can be wrong before a real sale is involved,
 * and each one fails silently in production - a purchase simply never appears in the ad
 * reports - so being able to ask the question directly is worth a small script.
 *
 * It goes through the real `MetaConversionsService`, not a copy of it. A script that
 * builds its own payload would prove its own payload works, which is not the question.
 *
 * `META_CAPI_TEST_EVENT_CODE` is required on purpose. With it, Meta puts the event in the
 * "Test events" tab and keeps it out of every campaign statistic; without it this would
 * put a sale that never happened into the numbers the ad spend is judged by.
 *
 *   npm run meta:test-purchase
 *
 * The database is never touched: only ConfigModule and MetaAdsModule are started, so this
 * runs on a laptop with no DATABASE_URL and cannot write anything anywhere.
 */
import { Logger } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { Module } from "@nestjs/common";

import { MetaAdsModule } from "../src/modules/meta-ads/meta-ads.module";
import { MetaConversionsService } from "../src/modules/meta-ads/meta-conversions.service";

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), MetaAdsModule],
})
class TestPurchaseModule {}

/** Obviously not a real order, and obviously not a real address. */
const ORDER_REFERENCE = `capi-check-${Date.now()}`;
const EMAIL = "capi-check@buro-de.com";

const main = async (): Promise<number> => {
  const logger = new Logger("meta:test-purchase");

  const context = await NestFactory.createApplicationContext(
    TestPurchaseModule,
    { logger: ["log", "warn", "error"] },
  );

  try {
    const meta = context.get(MetaConversionsService);

    if (!meta.isConfigured()) {
      logger.error(
        "META_PIXEL_ID or META_CAPI_ACCESS_TOKEN is missing, so nothing would be sent.",
      );
      return 1;
    }

    if (!process.env.META_CAPI_TEST_EVENT_CODE) {
      logger.error(
        "META_CAPI_TEST_EVENT_CODE is not set. Without it this invented sale would " +
          "count towards real campaign statistics. Take the code from Events Manager " +
          "-> Test events and set it before running this.",
      );
      return 1;
    }

    logger.log(`Sending a test Purchase as ${ORDER_REFERENCE}`);

    const sent = await meta.sendPurchase({
      orderReference: ORDER_REFERENCE,
      paidAt: new Date(),
      value: 1,
      currency: "EUR",
      email: EMAIL,
      clientUserAgent: "buero-de capi check",
    });

    if (!sent) {
      logger.error(
        "Meta did not accept it. The reason is in the error logged above this line.",
      );
      return 1;
    }

    logger.log(
      "Meta accepted it. It should appear in Events Manager -> Test events " +
        `within a minute or so, as Purchase, 1 EUR, event id ${ORDER_REFERENCE}.`,
    );
    return 0;
  } finally {
    await context.close();
  }
};

void main().then((code) => process.exit(code));
