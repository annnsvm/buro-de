/**
 * Whether the visitor agreed to be measured, and nothing else.
 *
 * One decision covers everything optional on this site, because there is exactly one
 * optional thing: Meta, in both its halves - the pixel in the browser and the purchase
 * this server reports afterwards. Offering a row of category switches over a single tool
 * would be theatre. The Cookie Policy describes the same two choices, "погодитися з
 * використанням усіх Cookie" and "відмовитися від необов'язкових Cookie", and when a
 * second tool arrives this file is where the categories go.
 *
 * What never asks is the part that keeps a student logged in. A session cookie is what
 * they requested by signing in, and it is exempt - so refusing here costs nobody their
 * place in a course.
 */
export type ConsentDecision = 'granted' | 'denied';

/**
 * Versioned, so that changing what is being asked for asks again rather than quietly
 * reusing an answer given to a different question.
 */
const STORAGE_KEY = 'buero.cookie-consent.v1';

const CHANGE_EVENT = 'buero:cookie-consent';

/**
 * Every call is wrapped, not just the lookup.
 *
 * Safari in private mode hands over a storage object whose methods then throw, and an
 * embedded webview may do the same, so reaching `window.localStorage` successfully proves
 * nothing about `getItem` working. Guarding only the lookup is a bug this had: the throw
 * came out of the component that asks the question, and the banner never drew at all -
 * which would have left those visitors with no way to answer and the site looking broken.
 */
const withStorage = <T,>(read: (storage: Storage) => T, fallback: T): T => {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    return read(window.localStorage);
  } catch {
    return fallback;
  }
};

export const readConsent = (): ConsentDecision | null => {
  const stored = withStorage<string | null>(
    (storage) => storage.getItem(STORAGE_KEY),
    null,
  );
  return stored === 'granted' || stored === 'denied' ? stored : null;
};

/** True only on a recorded yes. No answer means no. */
export const marketingAllowed = (): boolean => readConsent() === 'granted';

/**
 * What to tell the server alongside a payment.
 *
 * Three values rather than a yes/no, because the server records this against the order
 * and it is the only moment it can be recorded: the sale is confirmed later by WayForPay,
 * from their machines, where nothing of this browser exists. A refusal and an unanswered
 * banner are treated identically - neither sends anything to Meta - but they are not the
 * same fact. One is a decision that is settled; the other is a sale lost to a banner that
 * was easy to scroll past, which is a thing that can be fixed. Collapsing them into
 * `false` would make the difference unknowable afterwards.
 */
export type CheckoutConsent = 'granted' | 'denied' | 'unanswered';

export const consentForCheckout = (): CheckoutConsent =>
  readConsent() ?? 'unanswered';

export const saveConsent = (decision: ConsentDecision): void => {
  /** Nothing can be remembered, so the banner returns next time. Still honoured now. */
  withStorage((storage) => storage.setItem(STORAGE_KEY, decision), undefined);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: decision }));
  }
};

/** Lets the visitor be asked again, from the footer. */
export const forgetConsent = (): void => {
  withStorage((storage) => storage.removeItem(STORAGE_KEY), undefined);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: null }));
  }
};

/**
 * Tells the rest of the app the moment the answer changes, so that agreeing starts the
 * pixel there and then rather than on the next page load.
 */
export const onConsentChange = (listener: () => void): (() => void) => {
  if (typeof window === 'undefined') return () => undefined;
  window.addEventListener(CHANGE_EVENT, listener);
  return () => window.removeEventListener(CHANGE_EVENT, listener);
};
