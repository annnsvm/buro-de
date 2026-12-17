/**
 * What this app tells Meta, when it has been allowed to.
 *
 * The pixel used to be a snippet in index.html, running before the bundle and counting the
 * visit before anyone was asked. It is loaded from here now, and only after a yes, which
 * is the whole point of the banner - a notice that cannot change what happens is not a
 * choice. The cost of the move is real and was accepted: a visitor who leaves while the
 * bundle is still being parsed is no longer counted.
 *
 * Nothing here ever throws when the pixel is absent. Absent is the normal state: before an
 * answer, after a refusal, on localhost, and wherever a blocker got there first.
 */

/** Sends a page view, and does nothing where the pixel was not installed. */
export const trackPageView = (): void => {
  window.fbq?.('track', 'PageView');
};

/**
 * Reports a completed purchase.
 *
 * Only ever called with what the server handed over, and the server hands it over once per
 * paid order: the page has no way to work out on its own that money moved, and the order
 * reference in the address bar is not evidence of it. Everything the marketer asked to
 * rule out - a refresh, a repeated callback, a cancelled or unfinished payment, the
 * success address opened by hand - is ruled out there rather than here.
 *
 * `eventID` is the order reference, so Meta would drop a second copy even if one reached
 * it by some route nobody foresaw.
 */
export const trackPurchase = (purchase: {
  value: number;
  currency: string;
  orderReference: string;
}): void => {
  window.fbq?.(
    'track',
    'Purchase',
    { value: purchase.value, currency: purchase.currency },
    { eventID: purchase.orderReference },
  );
};

/**
 * Reports a finished sign-up: the account exists and the email is confirmed.
 *
 * Sent after the code from the email is accepted, not when the form is submitted, because
 * an unconfirmed address is not a student yet and an ad optimised for form submissions
 * would learn to bring people who never open the letter. `eventID` is the account id, so
 * a second copy of the same registration is dropped by Meta.
 *
 * Like the rest of this file it does nothing without consent: the pixel is simply absent.
 */
export const trackCompleteRegistration = (registration: { userId?: string }): void => {
  window.fbq?.(
    'track',
    'CompleteRegistration',
    { status: true },
    registration.userId ? { eventID: `reg-${registration.userId}` } : undefined,
  );
};

/**
 * The two cookies Meta sets in the student's own browser.
 *
 * `_fbp` identifies the browser; `_fbc` carries the click that brought them from an ad.
 * They are read here and sent with the checkout request because this is the last moment
 * the student is talking to us: after that they are on WayForPay, and the confirmation
 * comes back from WayForPay's servers, where neither cookie exists.
 *
 * Both are Meta's own values and are passed through untouched - Meta states they must not
 * be hashed. Either or both may be missing: on a first visit that did not come from an ad,
 * or where the pixel never ran because it was blocked. Missing is not an error.
 */
export const readMetaCookies = (): { fbp?: string; fbc?: string } => {
  if (typeof document === 'undefined') return {};

  const read = (name: string): string | undefined => {
    const match = document.cookie.match(
      new RegExp(`(?:^|;\\s*)${name}=([^;]*)`),
    );
    if (!match) return undefined;
    const value = decodeURIComponent(match[1]).trim();
    return value || undefined;
  };

  const fbp = read('_fbp');
  const fbc = read('_fbc');

  return { ...(fbp && { fbp }), ...(fbc && { fbc }) };
};

/**
 * Hosts where the pixel is left out whatever the answer: a local machine is development,
 * not an audience, and its visits would otherwise land in the ad reports.
 */
const isLocalhost = (hostname: string): boolean =>
  /^(localhost|127\.0\.0\.1|\[::1\])$/.test(hostname);

const PIXEL_ID = '1734222881552943';
const PIXEL_SCRIPT = 'https://connect.facebook.net/en_US/fbevents.js';

/**
 * Installs Meta's pixel and counts the page being looked at now.
 *
 * This is Meta's own snippet, written out rather than pasted in: `fbq` is a queue that
 * accepts calls before the script has arrived, which is why the first page view can be
 * sent on the line after the script tag is inserted.
 *
 * Safe to call again. The queue installs itself once, and the guard means agreeing twice,
 * or agreeing and then navigating, does not count the same page twice.
 */
export const loadMetaPixel = (): void => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (isLocalhost(window.location.hostname)) return;
  if (window.fbq) return;

  /* eslint-disable @typescript-eslint/no-explicit-any */
  const w = window as any;
  const n: any = (w.fbq = function (...args: unknown[]) {
    /**
     * Before Meta's script lands, calls are queued; after it lands, `callMethod` exists
     * and they go straight through. Written as an if rather than Meta's one-line ternary
     * so it reads as what it is.
     */
    if (n.callMethod) {
      n.callMethod(...args);
    } else {
      n.queue.push(args);
    }
  });
  if (!w._fbq) w._fbq = n;
  n.push = n;
  n.loaded = true;
  n.version = '2.0';
  n.queue = [];

  const script = document.createElement('script');
  script.async = true;
  script.src = PIXEL_SCRIPT;

  /**
   * Meta's snippet inserts itself before the first script on the page and assumes there
   * is one, which was true while it lived in index.html. Loaded from the bundle that is
   * still usually true, but "usually" is not a reason to drop the pixel silently when it
   * is not - so there is somewhere to put it either way.
   */
  const first = document.getElementsByTagName('script')[0];
  if (first?.parentNode) {
    first.parentNode.insertBefore(script, first);
  } else {
    (document.head ?? document.documentElement).appendChild(script);
  }

  /**
   * Called on the queue directly rather than through `window.fbq`, which the early return
   * above has already narrowed to undefined. It is the same function either way, and this
   * is the order Meta's own snippet uses: init, then the page being looked at now.
   */
  n('init', PIXEL_ID);
  n('track', 'PageView');
  /* eslint-enable @typescript-eslint/no-explicit-any */
};
