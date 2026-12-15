import { ConfigService } from "@nestjs/config";
import { Test, TestingModule } from "@nestjs/testing";
import { MetaConversionsService } from "./meta-conversions.service";
import type { MetaPurchaseEvent } from "./meta-conversions.types";

/**
 * What leaves this server for Meta, and what never does.
 *
 * Two things are being watched. The first is correctness of the thing Meta reads: a wrong
 * field name or an unhashed address is not an error anybody sees, it is a sale that
 * quietly does not count, and nobody finds out until a campaign is judged on it.
 *
 * The second is the promise about the data. Anna chose to send the email as a hash, the
 * two Meta cookies, and the user agent - and no IP address. The raw email must not appear
 * anywhere in the request, and the tests say so by searching the whole body for it.
 */
const EMAIL = "student@example.com";
/**
 * Worked out separately rather than by calling the service, so this says what the hash
 * ought to be instead of agreeing with whatever the code produces.
 */
const EMAIL_SHA256 =
  "616bb35d31d0a6840d2d5adfeacde5979ea99a18ab5fa7bb633460029e20717e";

const ORDER = "bd-1755600000000-1a2b3c4d";

/**
 * When the money was confirmed: an hour ago, worked out as the test runs.
 *
 * A fixed date stood here, and it was a time bomb. The service refuses to send
 * anything older than seven days, because Meta rejects it - so the suite passed until
 * that date drifted out of the window, and from that afternoon on it failed every run,
 * on every branch at once, for a reason having nothing to do with the code anybody was
 * changing. The one test that is about the seven day rule already counted backwards
 * from now; this is the rest of the file doing the same.
 */
const PAID_AT = new Date(Date.now() - 60 * 60 * 1000);

describe("MetaConversionsService", () => {
  let service: MetaConversionsService;
  let config: Record<string, string | undefined>;
  let fetchMock: jest.Mock;

  const purchase = (over: Partial<MetaPurchaseEvent> = {}): MetaPurchaseEvent => ({
    orderReference: ORDER,
    paidAt: PAID_AT,
    value: 49.9,
    currency: "eur",
    email: EMAIL,
    fbp: "fb.1.1699999999999.1234567890",
    fbc: "fb.1.1699999999999.IwAR2abc",
    clientUserAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)",
    courseId: "22222222-2222-2222-2222-222222222222",
    courseTitle: "Deutsch A1",
    ...over,
  });

  /** The body that actually went over the wire. */
  const sentBody = (): Record<string, unknown> =>
    JSON.parse(fetchMock.mock.calls[0][1].body as string);

  const sentEvent = (): Record<string, any> =>
    (sentBody().data as Record<string, any>[])[0];

  beforeEach(async () => {
    config = {
      META_PIXEL_ID: "1734222881552943",
      META_CAPI_ACCESS_TOKEN: "test-token",
      SITE_URL: "https://buro-de.com",
    };

    fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ events_received: 1 }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const mod: TestingModule = await Test.createTestingModule({
      providers: [
        MetaConversionsService,
        {
          provide: ConfigService,
          useValue: { get: (key: string) => config[key] },
        },
      ],
    }).compile();

    service = mod.get(MetaConversionsService);
  });

  describe("the address", () => {
    it("posts to the pixel's events endpoint on the configured api version", async () => {
      config.META_GRAPH_API_VERSION = "v26.0";

      await service.sendPurchase(purchase());

      expect(fetchMock.mock.calls[0][0]).toBe(
        "https://graph.facebook.com/v26.0/1734222881552943/events",
      );
    });

    /**
     * Meta removes a version roughly two years after release, and the symptom is sales
     * going missing rather than anything breaking, so the version has to be changeable
     * without a code change.
     */
    it("takes the api version from configuration", async () => {
      config.META_GRAPH_API_VERSION = "v30.0";

      await service.sendPurchase(purchase());

      expect(fetchMock.mock.calls[0][0]).toContain("/v30.0/");
    });
  });

  describe("who bought it", () => {
    it("sends the email only as a sha-256 hash", async () => {
      await service.sendPurchase(purchase());

      expect(sentEvent().user_data.em).toEqual([EMAIL_SHA256]);
    });

    /** The whole request, searched: the address itself must be nowhere in it. */
    it("never sends the address itself", async () => {
      await service.sendPurchase(purchase());

      expect(JSON.stringify(sentBody())).not.toContain(EMAIL);
      expect(JSON.stringify(sentBody())).not.toContain("student");
    });

    /** So the same address written two ways still matches one person. */
    it("hashes the address the same however it was typed", async () => {
      await service.sendPurchase(purchase({ email: "  Student@Example.COM  " }));

      expect(sentEvent().user_data.em).toEqual([EMAIL_SHA256]);
    });

    /** Meta states these two must be passed through unhashed. */
    it("passes Meta's own cookies through untouched", async () => {
      await service.sendPurchase(purchase());

      expect(sentEvent().user_data.fbp).toBe("fb.1.1699999999999.1234567890");
      expect(sentEvent().user_data.fbc).toBe("fb.1.1699999999999.IwAR2abc");
    });

    it("sends the user agent, which Meta requires for website events", async () => {
      await service.sendPurchase(purchase());

      expect(sentEvent().user_data.client_user_agent).toContain("iPhone");
    });

    /** Anna's decision, held here so a later change has to argue with a test. */
    it("sends no ip address", async () => {
      await service.sendPurchase(purchase());

      expect(sentEvent().user_data).not.toHaveProperty("client_ip_address");
    });

    /**
     * A first visit that did not come from an ad has no cookies, and a blocked pixel
     * never set them. The event still goes, carrying the hash.
     */
    it("leaves out cookies that do not exist rather than sending empty ones", async () => {
      await service.sendPurchase(purchase({ fbp: null, fbc: null }));

      expect(sentEvent().user_data).not.toHaveProperty("fbp");
      expect(sentEvent().user_data).not.toHaveProperty("fbc");
      expect(sentEvent().user_data.em).toEqual([EMAIL_SHA256]);
    });
  });

  describe("the sale", () => {
    it("names the event Purchase, as the browser does", async () => {
      await service.sendPurchase(purchase());

      expect(sentEvent().event_name).toBe("Purchase");
    });

    /**
     * The whole reason both halves can be sent. Meta keeps one sale when the event name
     * and this id match the browser's, and the browser sends the order reference too.
     */
    it("carries the order reference as the event id", async () => {
      await service.sendPurchase(purchase());

      expect(sentEvent().event_id).toBe(ORDER);
    });

    it("sends the sum and the currency in upper case", async () => {
      await service.sendPurchase(purchase());

      expect(sentEvent().custom_data).toMatchObject({
        value: 49.9,
        currency: "EUR",
      });
    });

    it("says when the money was confirmed, in whole seconds", async () => {
      await service.sendPurchase(purchase());

      expect(sentEvent().event_time).toBe(
        Math.floor(PAID_AT.getTime() / 1000),
      );
    });

    it("marks the sale as coming from the website", async () => {
      await service.sendPurchase(purchase());

      expect(sentEvent().action_source).toBe("website");
      expect(sentEvent().event_source_url).toContain("/purchase/success");
    });

    /** Lets the reports be broken down by course instead of one lump of revenue. */
    it("names the course that was bought", async () => {
      await service.sendPurchase(purchase());

      expect(sentEvent().custom_data).toMatchObject({
        content_type: "product",
        content_ids: ["22222222-2222-2222-2222-222222222222"],
        content_name: "Deutsch A1",
      });
    });
  });

  describe("the test events tab", () => {
    it("tags the event when a test code is configured", async () => {
      config.META_CAPI_TEST_EVENT_CODE = "TEST12345";

      await service.sendPurchase(purchase());

      expect(sentBody().test_event_code).toBe("TEST12345");
    });

    /** Left in by accident on production, this would keep sales out of the campaigns. */
    it("sends no test code when none is configured", async () => {
      await service.sendPurchase(purchase());

      expect(sentBody()).not.toHaveProperty("test_event_code");
    });
  });

  describe("when it cannot or should not send", () => {
    it("does nothing without an access token", async () => {
      config.META_CAPI_ACCESS_TOKEN = undefined;

      expect(await service.sendPurchase(purchase())).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("does nothing without a pixel id", async () => {
      config.META_PIXEL_ID = undefined;

      expect(await service.sendPurchase(purchase())).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    /** Meta refuses events older than seven days; sending one wastes a round trip. */
    it("does not send a purchase Meta would refuse as too old", async () => {
      const nineDaysAgo = new Date(Date.now() - 9 * 24 * 60 * 60 * 1000);

      expect(await service.sendPurchase(purchase({ paidAt: nineDaysAgo }))).toBe(
        false,
      );
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("reports failure when Meta refuses the request", async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 400,
        text: async () => '{"error":{"message":"Invalid parameter"}}',
      });

      expect(await service.sendPurchase(purchase())).toBe(false);
    });

    /**
     * A 200 that accepted nothing. Meta answers this way for an event it discarded, and
     * treating it as success would record the sale as reported when it was not.
     */
    it("reports failure when Meta accepted no events", async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ events_received: 0 }),
      });

      expect(await service.sendPurchase(purchase())).toBe(false);
    });

    /** A payment must never fail because an ad platform was unreachable. */
    it("does not throw when Meta cannot be reached", async () => {
      fetchMock.mockRejectedValue(new Error("ETIMEDOUT"));

      await expect(service.sendPurchase(purchase())).resolves.toBe(false);
    });

    it("does not throw on an answer that is not json", async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => "<html>gateway timeout</html>",
      });

      await expect(service.sendPurchase(purchase())).resolves.toBe(false);
    });
  });

  it("says so when it is configured", () => {
    expect(service.isConfigured()).toBe(true);
  });
});
