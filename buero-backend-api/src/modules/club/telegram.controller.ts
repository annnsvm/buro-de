import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Logger,
  OnApplicationBootstrap,
  Post,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiExcludeController } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import { ClubService, type TelegramUpdate } from "./club.service";
import { TelegramService } from "./telegram.service";

@SkipThrottle()
@ApiExcludeController()
@Controller("telegram")
export class TelegramController implements OnApplicationBootstrap {
  private readonly logger = new Logger(TelegramController.name);

  constructor(
    private readonly club: ClubService,
    private readonly telegram: TelegramService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Підписати бота на webhook при старті.
   *
   * Так адресу не треба налаштовувати руками в BotFather: досить задати змінні оточення,
   * і після деплою бот сам знає, куди слати оновлення.
   */
  async onApplicationBootstrap(): Promise<void> {
    const url = this.config.get<string>("TELEGRAM_WEBHOOK_URL")?.trim();
    const secret = this.telegram.webhookSecret();
    if (!url || !secret || !this.telegram.isConfigured()) return;
    const ok = await this.telegram.setWebhook(url, secret);
    if (ok) this.logger.log("Telegram webhook is set");
    const menu = await this.telegram.setMenuButton(this.club.appUrl());
    if (menu) this.logger.log("Telegram menu button is set");
  }

  @Post("webhook")
  @HttpCode(200)
  async webhook(
    @Headers("x-telegram-bot-api-secret-token") secret: string | undefined,
    @Body() update: TelegramUpdate,
  ): Promise<{ ok: true }> {
    const expected = this.telegram.webhookSecret();
    if (!expected || secret !== expected) {
      throw new UnauthorizedException();
    }
    await this.club.handleTelegramUpdate(update);
    return { ok: true };
  }
}
