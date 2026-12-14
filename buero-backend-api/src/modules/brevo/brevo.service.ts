import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

const API_BASE = "https://api.brevo.com/v3";

/**
 * Скільки чекати на Brevo, перш ніж здатися.
 *
 * Реєстрація не має права стояти через чужий сервіс. П'ять секунд - це вже
 * надовго для людини, яка дивиться на кнопку, і цілком достатньо для API,
 * яке зазвичай відповідає за частку секунди.
 */
const TIMEOUT_MS = 5000;

/** Атрибути контакту. Імена великими літерами - так їх називає сам Brevo. */
export type BrevoAttributes = Record<string, string | number | boolean | null>;

export type BrevoEvent = {
  email: string;
  /** Лише літери, цифри, дефіс і підкреслення - обмеження Brevo. */
  name: string;
  properties?: Record<string, unknown>;
  /** Атрибути контакту, які варто оновити разом із подією. */
  contactProperties?: BrevoAttributes;
};

@Injectable()
export class BrevoService {
  private readonly logger = new Logger(BrevoService.name);
  /** Щоб не писати в лог однакове попередження на кожну реєстрацію. */
  private warnedNotConfigured = false;

  constructor(private readonly config: ConfigService) {}

  private apiKey(): string | null {
    return this.config.get<string>("BREVO_API_KEY") ?? null;
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey());
  }

  /**
   * У тестах і локально ключа немає, і це нормальний стан, а не помилка:
   * реєстрація мусить працювати на машині, де Brevo ніколи не налаштовували.
   */
  private skip(): boolean {
    if (this.isConfigured()) return false;
    if (!this.warnedNotConfigured) {
      this.warnedNotConfigured = true;
      this.logger.warn(
        "BREVO_API_KEY не задано - контакти й події в Brevo не йдуть. " +
          "Решта застосунку працює як звичайно.",
      );
    }
    return true;
  }

  /**
   * Запит до Brevo, який ніколи не кидає виняток назовні.
   *
   * Викликають це з потоку реєстрації, і провал на боці Brevo не сміє
   * завалити створення акаунта: людина вже ввела пароль і чекає. Тому тут
   * усе гаситься в лог, а назовні йде лише true/false.
   */
  private async call(
    path: string,
    init: { method: string; body?: unknown },
  ): Promise<boolean> {
    const key = this.apiKey();
    if (!key) return false;

    try {
      const response = await fetch(`${API_BASE}${path}`, {
        method: init.method,
        headers: {
          "api-key": key,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });

      if (response.ok) return true;

      /**
       * 400 "Contact already exist" - не помилка з нашого боку, а гонка:
       * той самий контакт створили паралельно. Логуємо тихіше.
       */
      const text = await response.text().catch(() => "");
      this.logger.error(
        `Brevo ${init.method} ${path} -> ${response.status} ${text.slice(0, 200)}`,
      );
      return false;
    } catch (error) {
      this.logger.error(`Brevo ${init.method} ${path} не відповів`, error);
      return false;
    }
  }

  /**
   * Створити або оновити контакт.
   *
   * `updateEnabled: true` робить з цього upsert: без нього Brevo відповідає
   * 400 на кожного, хто вже є, а "вже є" тут буде нормою - людина могла
   * потрапити в список раніше, через імпорт чи іншу форму.
   */
  async upsertContact(params: {
    email: string;
    attributes?: BrevoAttributes;
    listIds?: number[];
  }): Promise<boolean> {
    if (this.skip()) return false;

    return this.call("/contacts", {
      method: "POST",
      body: {
        email: params.email,
        updateEnabled: true,
        ...(params.attributes ? { attributes: params.attributes } : {}),
        ...(params.listIds?.length ? { listIds: params.listIds } : {}),
      },
    });
  }

  /**
   * Надіслати подію, на яку в Brevo навішується автоматизація.
   *
   * Перевірено на живому акаунті 11.12.2026: після першої ж події
   * user_registered вона з'явилася серед тригерів Custom event, а всі три
   * властивості з event_properties - серед фільтрів. Brevo сам підписує той
   * список словами "Only events that have been received at least once in
   * Brevo will appear here", тож це саме наші події, а не збіг назв.
   *
   * Документація цього ніде не стверджує, тому запис тут: інакше наступного
   * разу хтось знову витратить вечір, щоб дійти до того самого висновку.
   * Запасний варіант, якби не спрацювало, - ендпойнт
   * in-automate.brevo.com/api/v2/trackEvent з окремим ma-key.
   */
  async trackEvent(event: BrevoEvent): Promise<boolean> {
    if (this.skip()) return false;

    return this.call("/events", {
      method: "POST",
      body: {
        event_name: event.name,
        identifiers: { email_id: event.email },
        ...(event.contactProperties
          ? { contact_properties: event.contactProperties }
          : {}),
        ...(event.properties ? { event_properties: event.properties } : {}),
      },
    });
  }

  /**
   * Надіслати один службовий лист: код підтвердження, відновлення пароля.
   *
   * Повертає true/false, а не кидає, як і решта методів тут. Але поводитися з
   * відповіддю треба інакше, ніж із контактами: лист із кодом - це не фонова
   * синхронізація, без нього людина просто не зареєструється. Тому той, хто
   * викликає, зобов'язаний перевірити результат і сказати про невдачу вголос.
   *
   * Brevo відповідає 201, а не 200 - call() дивиться на response.ok, тож це
   * однаково вважається успіхом.
   */
  async sendTransactional(params: {
    to: string;
    toName?: string | null;
    subject: string;
    html: string;
    text: string;
    senderEmail: string;
    senderName: string;
    replyTo?: string;
  }): Promise<boolean> {
    if (this.skip()) return false;

    return this.call("/smtp/email", {
      method: "POST",
      body: {
        sender: { email: params.senderEmail, name: params.senderName },
        to: [
          {
            email: params.to,
            ...(params.toName ? { name: params.toName } : {}),
          },
        ],
        subject: params.subject,
        htmlContent: params.html,
        textContent: params.text,
        ...(params.replyTo ? { replyTo: { email: params.replyTo } } : {}),
      },
    });
  }

  /**
   * Видалити контакт - коли людина видаляє акаунт.
   *
   * Окремий метод, а не "оновити з прапорцем": ТЗ вимагає саме видалення, і
   * лишати адресу в чужому сервісі після видалення акаунта не можна.
   */
  async deleteContact(email: string): Promise<boolean> {
    if (this.skip()) return false;
    return this.call(`/contacts/${encodeURIComponent(email)}`, {
      method: "DELETE",
    });
  }
}
