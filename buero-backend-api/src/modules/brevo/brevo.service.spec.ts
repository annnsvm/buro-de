import { Test } from "@nestjs/testing";
import { ConfigService } from "@nestjs/config";
import { BrevoService } from "./brevo.service";

/**
 * Головне, що тут перевіряється - не формат запиту, а те, що жоден збій на
 * боці Brevo не виривається назовні. Цей сервіс викликають з потоку
 * реєстрації, де людина вже ввела пароль і чекає: якщо чужий API впаде,
 * впасти має запит до нього, а не створення акаунта.
 */
describe("BrevoService", () => {
  let fetchMock: jest.Mock;
  const originalFetch = global.fetch;

  const build = async (env: Record<string, string | undefined>) => {
    const module = await Test.createTestingModule({
      providers: [
        BrevoService,
        {
          provide: ConfigService,
          useValue: { get: (k: string) => env[k] },
        },
      ],
    }).compile();
    return module.get(BrevoService);
  };

  beforeEach(() => {
    fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 204 });
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  const callOf = (i = 0) => {
    const [url, init] = fetchMock.mock.calls[i];
    /** У DELETE тіла немає, тож розбирати його можна лише коли воно є. */
    return {
      url,
      init,
      body: init.body === undefined ? undefined : JSON.parse(init.body),
    };
  };

  describe("без ключа", () => {
    it("нікуди не ходить і не падає", async () => {
      const service = await build({});

      expect(service.isConfigured()).toBe(false);
      await expect(
        service.upsertContact({ email: "a@b.com" }),
      ).resolves.toBe(false);
      await expect(
        service.trackEvent({ email: "a@b.com", name: "user_registered" }),
      ).resolves.toBe(false);
      await expect(service.deleteContact("a@b.com")).resolves.toBe(false);

      /**
       * Локально й у тестах ключа немає, і це нормальний стан. Якби сервіс
       * усе одно ходив у мережу, кожен запуск тестів стукав би в чужий API.
       */
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("з ключем", () => {
    const env = { BREVO_API_KEY: "xkeysib-test" };

    it("створює контакт як upsert, а не як створення", async () => {
      const service = await build(env);
      await service.upsertContact({
        email: "dima@example.com",
        attributes: { FIRSTNAME: "Діма", MARKETING_CONSENT: true },
        listIds: [3],
      });

      const { url, init, body } = callOf();
      expect(url).toBe("https://api.brevo.com/v3/contacts");
      expect(init.method).toBe("POST");
      expect(init.headers["api-key"]).toBe("xkeysib-test");
      /**
       * Без updateEnabled Brevo відповідає 400 на кожного, хто вже є в базі -
       * а "вже є" тут буде нормою, не винятком.
       */
      expect(body.updateEnabled).toBe(true);
      expect(body.email).toBe("dima@example.com");
      expect(body.attributes).toEqual({
        FIRSTNAME: "Діма",
        MARKETING_CONSENT: true,
      });
      expect(body.listIds).toEqual([3]);
    });

    it("не шле порожніх полів, яких не просили", async () => {
      const service = await build(env);
      await service.upsertContact({ email: "dima@example.com" });

      const { body } = callOf();
      expect(body).not.toHaveProperty("attributes");
      expect(body).not.toHaveProperty("listIds");
    });

    it("шле подію у формі, якої хоче v3", async () => {
      const service = await build(env);
      await service.trackEvent({
        email: "dima@example.com",
        name: "user_registered",
        properties: { source: "landing" },
        contactProperties: { FIRSTNAME: "Діма" },
      });

      const { url, body } = callOf();
      expect(url).toBe("https://api.brevo.com/v3/events");
      expect(body.event_name).toBe("user_registered");
      /** Саме identifiers.email_id, а не email: це v3, не старий трекер. */
      expect(body.identifiers).toEqual({ email_id: "dima@example.com" });
      expect(body.event_properties).toEqual({ source: "landing" });
      expect(body.contact_properties).toEqual({ FIRSTNAME: "Діма" });
    });

    it("екранує адресу при видаленні", async () => {
      const service = await build(env);
      await service.deleteContact("dima+test@example.com");

      const { url, init } = callOf();
      /**
       * Плюс у адресі - законний символ, і в сирому вигляді в шляху він
       * означає пробіл. Без екранування видалили б не того.
       */
      expect(url).toBe(
        "https://api.brevo.com/v3/contacts/dima%2Btest%40example.com",
      );
      expect(init.method).toBe("DELETE");
    });

    it("обмежує час очікування, щоб не тримати реєстрацію", async () => {
      const service = await build(env);
      await service.upsertContact({ email: "a@b.com" });

      expect(callOf().init.signal).toBeInstanceOf(AbortSignal);
    });

    it("повертає false на помилку Brevo, не кидаючи винятку", async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 400,
        text: async () => '{"code":"invalid_parameter"}',
      });
      const service = await build(env);

      await expect(service.upsertContact({ email: "a@b.com" })).resolves.toBe(
        false,
      );
    });

    it("повертає false, коли Brevo взагалі не відповів", async () => {
      fetchMock.mockRejectedValue(new Error("timeout"));
      const service = await build(env);

      /**
       * Саме цей випадок і є причиною, чому сервіс повертає true/false
       * замість того, щоб кидати: виняток звідси зупинив би реєстрацію.
       */
      await expect(
        service.trackEvent({ email: "a@b.com", name: "user_registered" }),
      ).resolves.toBe(false);
    });
  });
});
