import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash } from "crypto";
import type {
  MetaEventsResponse,
  MetaPurchaseEvent,
} from "./meta-conversions.types";

/**
 * Graph API version used for the Conversions API endpoint.
 *
 * Meta keeps a version alive for roughly two years and then removes it, after which calls
 * start failing. Overridable with META_GRAPH_API_VERSION so the version can be moved on
 * without a deploy of new code - which matters, because the symptom of an expired version
 * is purchases quietly going missing from the ad reports rather than anything visibly
 * breaking on the site.
 */
const DEFAULT_GRAPH_API_VERSION = "v26.0";

/** Meta rejects events older than seven days. */
const MAX_EVENT_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Sends purchases to Meta from the server, through the Conversions API.
 *
 * The pixel in the browser already reports a purchase, and this does not replace it: Meta
 * asks for both and keeps one, matching them on `event_id`, which is the order reference
 * in each. The pair exists because each half fails differently. The browser event carries
 * the freshest cookies but is lost whenever the student closes the tab before the success
 * page settles, or runs an ad blocker, or is on an iPhone where Safari throws the cookies
 * away. The server event cannot be blocked, because it does not go near the student's
 * browser - it leaves from here, the moment WayForPay confirms the money.
 *
 * What identifies the buyer is deliberately narrow: the email as a SHA-256 hash, Meta's
 * own two cookies, and the user agent. No IP address, by Anna's decision. The raw email
 * never leaves this process.
 */
@Injectable()
export class MetaConversionsService {
  private readonly logger = new Logger(MetaConversionsService.name);

  constructor(private readonly configService: ConfigService) {}

  /**
   * Whether anything can be sent at all.
   *
   * Both halves are needed, and neither has a sensible default: without them this does
   * nothing and says so once, rather than failing on every purchase. That is also what
   * keeps local development and the tests quiet.
   */
  isConfigured(): boolean {
    return Boolean(this.getPixelId() && this.getAccessToken());
  }

  private getPixelId(): string | undefined {
    return this.configService.get<string>("META_PIXEL_ID") || undefined;
  }

  private getAccessToken(): string | undefined {
    return this.configService.get<string>("META_CAPI_ACCESS_TOKEN") || undefined;
  }

  /**
   * Lets the marketer see events in the Events Manager "Test events" tab without them
   * counting towards any campaign. Left unset in production.
   */
  private getTestEventCode(): string | undefined {
    return (
      this.configService.get<string>("META_CAPI_TEST_EVENT_CODE") || undefined
    );
  }

  private getGraphApiVersion(): string {
    return (
      this.configService.get<string>("META_GRAPH_API_VERSION") ||
      DEFAULT_GRAPH_API_VERSION
    );
  }

  private getSiteUrl(): string {
    const configured =
      this.configService.get<string>("SITE_URL") ||
      this.configService.get<string>("CORS_ORIGIN")?.split(",")[0]?.trim();
    return (configured || "https://buro-de.com").replace(/\/$/, "");
  }

  /**
   * Meta wants the email lower cased and trimmed before hashing, so that the same address
   * written two ways hashes alike and matches the account it belongs to.
   */
  private hashEmail(email: string): string {
    return createHash("sha256")
      .update(email.trim().toLowerCase(), "utf8")
      .digest("hex");
  }

  /** The event body, as Meta's server-event reference describes it. */
  buildPurchasePayload(event: MetaPurchaseEvent): Record<string, unknown> {
    const userData: Record<string, unknown> = {
      em: [this.hashEmail(event.email)],
    };

    /** Cookies and the user agent go as they are: Meta states these must not be hashed. */
    if (event.fbp) userData.fbp = event.fbp;
    if (event.fbc) userData.fbc = event.fbc;
    if (event.clientUserAgent) userData.client_user_agent = event.clientUserAgent;

    const customData: Record<string, unknown> = {
      value: event.value,
      currency: event.currency.toUpperCase(),
    };

    /** Lets the marketer break the reports down by course rather than by total. */
    if (event.courseId) {
      customData.content_type = "product";
      customData.content_ids = [event.courseId];
    }
    if (event.courseTitle) customData.content_name = event.courseTitle;

    return {
      data: [
        {
          event_name: "Purchase",
          event_time: Math.floor(event.paidAt.getTime() / 1000),
          /** The same id the browser sends, so the two are one sale and not two. */
          event_id: event.orderReference,
          event_source_url: `${this.getSiteUrl()}/purchase/success?orderReference=${encodeURIComponent(
            event.orderReference,
          )}`,
          action_source: "website",
          user_data: userData,
          custom_data: customData,
        },
      ],
      ...(this.getTestEventCode() && {
        test_event_code: this.getTestEventCode(),
      }),
    };
  }

  /**
   * Sends one purchase. Returns whether Meta accepted it.
   *
   * Never throws. The caller is fulfilling a payment, and a sale that Meta did not hear
   * about is a reporting problem; a sale that failed to unlock a course because an ad
   * platform was unreachable would be a real one.
   */
  async sendPurchase(event: MetaPurchaseEvent): Promise<boolean> {
    if (!this.isConfigured()) {
      this.logger.debug(
        "Meta Conversions API is not configured, purchase not reported",
      );
      return false;
    }

    const age = Date.now() - event.paidAt.getTime();
    if (age > MAX_EVENT_AGE_MS) {
      this.logger.warn(
        `Purchase ${event.orderReference} is ${Math.round(
          age / 86_400_000,
        )} days old; Meta would reject it, not sending`,
      );
      return false;
    }

    const url = `https://graph.facebook.com/${this.getGraphApiVersion()}/${this.getPixelId()}/events`;

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...this.buildPurchasePayload(event),
          access_token: this.getAccessToken(),
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      const raw = await response.text();

      if (!response.ok) {
        /**
         * The body is logged because Meta explains the refusal there and the status alone
         * does not. It holds no address or cookie: what we sent was already a hash.
         */
        this.logger.error(
          `Meta refused purchase ${event.orderReference}: ${response.status} ${raw}`,
        );
        return false;
      }

      const body = JSON.parse(raw) as MetaEventsResponse;

      if (body.events_received !== 1) {
        this.logger.warn(
          `Meta accepted the request for ${event.orderReference} but received ${
            body.events_received ?? 0
          } events: ${raw}`,
        );
        return false;
      }

      this.logger.log(
        `Purchase ${event.orderReference} reported to Meta (${event.value} ${event.currency})`,
      );
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `Could not reach Meta for purchase ${event.orderReference}: ${msg}`,
      );
      return false;
    }
  }
}
