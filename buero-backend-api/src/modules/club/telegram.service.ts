import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac, timingSafeEqual } from "node:crypto";

/** Скільки чекати на Telegram. Webhook WayForPay не має стояти через чужий сервіс. */
const TIMEOUT_MS = 8000;

export type InlineButton =
  | { text: string; url: string }
  | { text: string; callback_data: string };

export type WebAppUser = { id: number; first_name?: string; username?: string };

/** Скільки живе підпис Mini App. Кабінет відкривають і через кілька днів, тож тиждень. */
const WEB_APP_MAX_AGE_S = 7 * 24 * 60 * 60;

/**
 * Перевірити initData, яке Telegram дає Mini App.
 *
 * За документацією Telegram: ключ = HMAC-SHA256("WebAppData", токен бота), підпис =
 * HMAC-SHA256(ключ, усі поля крім hash, відсортовані, «key=value» через \n). Так ми знаємо,
 * що це справді той користувач Telegram, без логіна й пароля.
 */
export function verifyWebAppInitData(
  initData: string,
  botToken: string,
  nowS = Math.floor(Date.now() / 1000),
): WebAppUser | null {
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  params.delete("hash");

  const checkString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const expected = createHmac("sha256", secret).update(checkString).digest("hex");
  if (
    expected.length !== hash.length ||
    !timingSafeEqual(Buffer.from(expected), Buffer.from(hash))
  ) {
    return null;
  }

  const authDate = Number(params.get("auth_date"));
  if (!Number.isFinite(authDate) || nowS - authDate > WEB_APP_MAX_AGE_S) return null;

  try {
    const user = JSON.parse(params.get("user") ?? "null") as WebAppUser | null;
    return user && typeof user.id === "number" ? user : null;
  } catch {
    return null;
  }
}

/**
 * Тонка обгортка над Bot API.
 *
 * Жоден метод не кидає виняток: оплата, нагадування й щоденна перевірка мусять
 * доходити до кінця, навіть якщо Telegram недоступний. Назовні йде результат або null,
 * а причина - в лог.
 */
const SITE_URL = "https://www.buro-de.com";

/**
 * Telegram сам робить посиланням усе, що схоже на домен, і «Büro.de» веде на чужий сайт.
 * Тому шлемо HTML: екрануємо текст, а кожне «Büro.de» робимо посиланням на наш сайт.
 */
export const toTelegramHtml = (text: string): string =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/Büro\.de/g, `<a href="${SITE_URL}">Büro.de</a>`);

@Injectable()
export class TelegramService {
  private readonly logger = new Logger(TelegramService.name);

  constructor(private readonly config: ConfigService) {}

  private token(): string | null {
    return this.config.get<string>("TELEGRAM_BOT_TOKEN")?.trim() || null;
  }

  /** Перевірити initData з Mini App нашим токеном. Null - підпис чужий або застарів. */
  verifyWebApp(initData: string): WebAppUser | null {
    const token = this.token();
    return token ? verifyWebAppInitData(initData, token) : null;
  }

  isConfigured(): boolean {
    return Boolean(this.token());
  }

  /** Ім'я бота без @, для посилань t.me/<бот>?start=<код>. */
  botUsername(): string | null {
    return (
      this.config.get<string>("TELEGRAM_BOT_USERNAME")?.trim().replace(/^@/, "") ||
      null
    );
  }

  /** Закритий канал (або група) учасників. Порожньо, поки бота не додали туди. */
  clubChatId(): string | null {
    return this.config.get<string>("TELEGRAM_CLUB_CHAT_ID")?.trim() || null;
  }

  webhookSecret(): string | null {
    return this.config.get<string>("TELEGRAM_WEBHOOK_SECRET")?.trim() || null;
  }

  startLink(code: string): string | null {
    const bot = this.botUsername();
    return bot ? `https://t.me/${bot}?start=${encodeURIComponent(code)}` : null;
  }

  async call<T = unknown>(
    method: string,
    body: Record<string, unknown>,
  ): Promise<T | null> {
    const token = this.token();
    if (!token) return null;

    try {
      const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const data = (await response.json().catch(() => null)) as {
        ok?: boolean;
        result?: T;
        description?: string;
      } | null;
      if (data?.ok) return (data.result ?? (true as T)) as T;
      this.logger.warn(
        `Telegram ${method} -> ${response.status} ${data?.description ?? ""}`.trim(),
      );
      return null;
    } catch (error) {
      this.logger.warn(
        `Telegram ${method} не відповів: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  sendMessage(
    chatId: string | number | bigint,
    text: string,
    buttons?: InlineButton[],
  ): Promise<unknown> {
    return this.call("sendMessage", {
      chat_id: chatId.toString(),
      text: toTelegramHtml(text),
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      ...(buttons?.length
        ? { reply_markup: { inline_keyboard: buttons.map((b) => [b]) } }
        : {}),
    });
  }

  /** PDF за посиланням: Telegram сам завантажує файл (для sendDocument за URL - лише PDF і ZIP). */
  sendDocument(
    chatId: string | number | bigint,
    url: string,
    caption?: string,
  ): Promise<unknown> {
    return this.call("sendDocument", {
      chat_id: chatId.toString(),
      document: url,
      ...(caption ? { caption } : {}),
    });
  }

  /** Копія чужого повідомлення (текст, голосове, кружочок) комусь іншому, без «Переслано від». */
  copyMessage(
    chatId: string | number | bigint,
    fromChatId: string | number | bigint,
    messageId: number,
  ): Promise<unknown> {
    return this.call("copyMessage", {
      chat_id: chatId.toString(),
      from_chat_id: fromChatId.toString(),
      message_id: messageId,
    });
  }

  answerCallback(callbackId: string, text?: string): Promise<unknown> {
    return this.call("answerCallbackQuery", {
      callback_query_id: callbackId,
      ...(text ? { text } : {}),
    });
  }

  /** Прибрати кнопки під повідомленням, щоб на опитування не відповідали двічі. */
  clearButtons(chatId: string | number | bigint, messageId: number): Promise<unknown> {
    return this.call("editMessageReplyMarkup", {
      chat_id: chatId.toString(),
      message_id: messageId,
      reply_markup: { inline_keyboard: [] },
    });
  }

  sendVideoNote(chatId: string | number | bigint, fileId: string): Promise<unknown> {
    return this.call("sendVideoNote", { chat_id: chatId.toString(), video_note: fileId });
  }

  /**
   * Фото з підписом і кнопками-посиланнями (підпис без розмітки, посилання Telegram робить сам).
   * Картинку завантажуємо самі й передаємо файлом: за посиланням Telegram не завжди її бере
   * (наприклад, якщо сайт робить переадресацію). Повертає id поста або текст помилки Telegram.
   */
  async sendPhoto(
    chatId: string,
    photoUrl: string,
    caption: string,
    buttons: InlineButton[],
  ): Promise<{ message_id: number } | { error: string }> {
    const token = this.token();
    if (!token) return { error: "TELEGRAM_BOT_TOKEN is not set" };
    try {
      const image = await fetch(photoUrl, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!image.ok) return { error: `photo ${photoUrl} -> ${image.status}` };
      const form = new FormData();
      form.append("chat_id", chatId);
      form.append("caption", caption);
      form.append("reply_markup", JSON.stringify({ inline_keyboard: buttons.map((b) => [b]) }));
      form.append("photo", new Blob([await image.arrayBuffer()], { type: "image/jpeg" }), "navigation.jpg");
      const response = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(TIMEOUT_MS * 2),
      });
      const data = (await response.json().catch(() => null)) as {
        ok?: boolean;
        result?: { message_id?: number };
        description?: string;
      } | null;
      if (data?.ok && data.result?.message_id) return { message_id: data.result.message_id };
      return { error: `Telegram sendPhoto -> ${response.status} ${data?.description ?? ""}`.trim() };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }

  editCaption(
    chatId: string,
    messageId: number,
    caption: string,
    buttons: InlineButton[],
  ): Promise<unknown> {
    return this.call("editMessageCaption", {
      chat_id: chatId,
      message_id: messageId,
      caption,
      reply_markup: { inline_keyboard: buttons.map((b) => [b]) },
    });
  }

  pinMessage(chatId: string, messageId: number): Promise<unknown> {
    return this.call("pinChatMessage", {
      chat_id: chatId,
      message_id: messageId,
      disable_notification: true,
    });
  }

  /** Посилання, що відкриває кабінет (Mini App бота) прямо в Telegram, навіть з каналу. */
  appStartLink(tab?: string): string | null {
    const bot = this.botUsername();
    if (!bot) return null;
    return tab ? `https://t.me/${bot}?startapp=${encodeURIComponent(tab)}` : `https://t.me/${bot}?startapp`;
  }

  deleteMessage(chatId: string | number, messageId: number): Promise<unknown> {
    return this.call("deleteMessage", { chat_id: chatId.toString(), message_id: messageId });
  }

  /**
   * Посилання в групу із заявкою на вступ.
   *
   * Не одноразове посилання, а саме заявка: переслане чуже посилання нікого не впустить,
   * бо бот схвалює лише того, чий Telegram прив'язаний до оплати.
   */
  async createJoinRequestLink(name: string): Promise<string | null> {
    const chatId = this.clubChatId();
    if (!chatId) return null;
    const result = await this.call<{ invite_link?: string }>(
      "createChatInviteLink",
      {
        chat_id: chatId,
        name: name.slice(0, 32),
        creates_join_request: true,
        expire_date: Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60,
      },
    );
    return result?.invite_link ?? null;
  }

  approveJoinRequest(userId: bigint): Promise<unknown> {
    return this.call("approveChatJoinRequest", {
      chat_id: this.clubChatId(),
      user_id: userId.toString(),
    });
  }

  declineJoinRequest(userId: bigint): Promise<unknown> {
    return this.call("declineChatJoinRequest", {
      chat_id: this.clubChatId(),
      user_id: userId.toString(),
    });
  }

  /**
   * Прибрати з групи так, щоб людина могла повернутися після нової оплати.
   * Бан і одразу розбан - стандартний спосіб Bot API «вивести» учасника.
   */
  async removeFromClub(userId: bigint): Promise<boolean> {
    const chatId = this.clubChatId();
    if (!chatId) return false;
    const banned = await this.call("banChatMember", {
      chat_id: chatId,
      user_id: userId.toString(),
    });
    await this.call("unbanChatMember", {
      chat_id: chatId,
      user_id: userId.toString(),
      only_if_banned: true,
    });
    return banned !== null;
  }

  /** Зняти бан у каналі, якщо він є (людину прибрали вручну). Інших не чіпає. */
  async unbanFromClub(userId: bigint): Promise<void> {
    const chatId = this.clubChatId();
    if (!chatId) return;
    await this.call("unbanChatMember", {
      chat_id: chatId,
      user_id: userId.toString(),
      only_if_banned: true,
    });
  }

  /** Підписати бота на webhook. Викликається при старті, якщо все налаштовано. */
  setWebhook(url: string, secret: string): Promise<unknown> {
    return this.call("setWebhook", {
      url,
      secret_token: secret,
      allowed_updates: ["message", "chat_join_request", "my_chat_member", "callback_query"],
    });
  }

  /**
   * Кнопка «Кабінет» у меню бота: відкриває особистий кабінет (Mini App) прямо в Telegram.
   * Ставимо при старті, щоб не налаштовувати руками в BotFather.
   */
  /** Меню команд по кнопці «/». Без chatId - для всіх, з chatId - лише в чаті цієї людини. */
  setCommands(
    commands: { command: string; description: string }[],
    chatId?: string,
  ): Promise<unknown> {
    return this.call("setMyCommands", {
      commands,
      scope: chatId ? { type: "chat", chat_id: chatId } : { type: "all_private_chats" },
    });
  }

  setMenuButton(url: string): Promise<unknown> {
    return this.call("setChatMenuButton", {
      menu_button: { type: "web_app", text: "Кабінет", web_app: { url } },
    });
  }
}
