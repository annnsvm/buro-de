import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Post,
} from "@nestjs/common";
import { ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import { SkipThrottle, Throttle } from "@nestjs/throttler";
import { ClubCabinetService } from "./club-cabinet.service";
import { ClubService } from "./club.service";
import {
  ClubAppDto,
  ClubCheckoutDto,
  ClubCheckoutStatusDto,
  ClubProfileDto,
  ClubRequestDto,
  ClubRouteDto,
} from "./dto/club-checkout.dto";

@ApiTags("club")
@Controller("club")
export class ClubController {
  constructor(
    private readonly club: ClubService,
    private readonly cabinet: ClubCabinetService,
  ) {}

  @Get("offer")
  @ApiOperation({
    summary: "Current club prices",
    description:
      "Whether sales are open, and the prices a newcomer pays right now (founder or regular).",
  })
  offer() {
    return this.club.getOffer();
  }

  @Post("checkout")
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: "Pay for the club",
    description:
      "Creates a WayForPay payment page for one or three months of the club. No account needed, only an email.",
  })
  @ApiResponse({ status: 200, description: "{ url, order_reference }" })
  @ApiResponse({ status: 403, description: "Sales are not open yet" })
  checkout(@Body() dto: ClubCheckoutDto) {
    return this.club.createCheckout({ email: dto.email, plan: dto.plan });
  }

  @Post("checkout/status")
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({
    summary: "Club payment status",
    description:
      "For the page the buyer returns to. When paid, gives the Telegram link that lets them into the group.",
  })
  @ApiResponse({ status: 404, description: "Payment not found" })
  status(@Body() dto: ClubCheckoutStatusDto) {
    return this.club.checkoutStatus(dto.order_reference);
  }

  @Post("app/me")
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({
    summary: "Club member cabinet",
    description:
      "For the Telegram Mini App. Takes the signed initData from Telegram and returns the member's status and path.",
  })
  @ApiResponse({ status: 401, description: "initData is not signed by our bot or is too old" })
  appMe(@Body() dto: ClubAppDto) {
    return this.club.getAppProfile(dto.init_data);
  }

  @Post("app/cabinet")
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({
    summary: "Club cabinet v3",
    description:
      "Pretzels, ladder, level, mission of the week, season progress, shop, rating, referral link.",
  })
  appCabinet(@Body() dto: ClubAppDto) {
    return this.cabinet.getCabinet(dto.init_data);
  }

  @Post("app/route")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: "Save the route test answers" })
  appRoute(@Body() dto: ClubRouteDto) {
    return this.cabinet.saveRoute(dto.init_data, dto.answers);
  }

  @Post("app/profile")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: "Save the Who's who questionnaire" })
  appProfile(@Body() dto: ClubProfileDto) {
    return this.cabinet.saveProfile(dto.init_data, dto.profile);
  }

  @Post("app/directory")
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: "Who's who: members who chose to be shown" })
  appDirectory(@Body() dto: ClubAppDto) {
    return this.cabinet.directory(dto.init_data);
  }

  @Post("app/request")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: "Send a mission report, a shop exchange or a level gift claim",
    description: "Anna or Misha confirm it in the bot with /ok <number>.",
  })
  appRequest(@Body() dto: ClubRequestDto) {
    return this.cabinet.createRequest(dto.init_data, dto);
  }

  /** Щоденна перевірка: нагадування, видалення, повернення. Запускає розклад у GitHub Actions. */
  @Post("cron")
  @HttpCode(200)
  @SkipThrottle()
  @ApiOperation({ summary: "Run the club reminders and removals (scheduler only)" })
  cron(@Headers("x-cron-secret") secret: string | undefined) {
    this.club.assertCronSecret(secret);
    return this.club.runDaily();
  }

  /** Опублікувати або оновити закріп «Навігація» з кнопкою кабінету. Запускає Анна з GitHub Actions. */
  @Post("navigation")
  @HttpCode(200)
  @SkipThrottle()
  @ApiOperation({ summary: "Post or update the pinned club navigation (admin only)" })
  navigation(
    @Headers("x-cron-secret") secret: string | undefined,
    @Body() body: { message_id?: number | string } | undefined,
  ) {
    this.club.assertCronSecret(secret);
    const id = Number(body?.message_id);
    return this.club.publishNavigation(Number.isInteger(id) && id > 0 ? id : undefined);
  }
}
