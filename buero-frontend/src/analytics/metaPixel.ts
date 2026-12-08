/**
 * What this app tells Meta, and the one thing it is for.
 *
 * The pixel itself is installed by a snippet in index.html, where Meta's own instructions
 * put it: it loads before the bundle, so a visitor who leaves while React is still being
 * parsed is counted all the same. That snippet also sends the first page view.
 *
 * Every view after the first is this file's job, because the site is a single page. Going
 * from the landing page to the catalogue to a course never reloads the document, so on its
 * own the snippet would report one view per visit - always the page the visitor arrived on -
 * and a campaign pointed at the catalogue would look as if nobody ever got there.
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
