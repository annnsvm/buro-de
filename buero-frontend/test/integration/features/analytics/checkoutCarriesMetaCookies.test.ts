import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readMetaCookies } from '@/analytics/metaPixel';
import { forgetConsent, saveConsent } from '@/analytics/consent';
import { subscriptionApi } from '@/api/subscriptionApi';
import { TEST_API_BASE_URL } from '../../../constants';
import { server } from '../../../mocks/server';

/**
 * Meta's cookies have to be picked up before the student leaves for WayForPay.
 *
 * The confirmation of a payment does not come back from the student's browser, it comes
 * from WayForPay's servers, where `_fbp` and `_fbc` do not exist. So the only moment these
 * values can be collected is the request that starts the payment. Miss it and the server
 * has nothing to tell Meta who bought the course, which is most of the point of reporting
 * from the server at all.
 *
 * They are read in the api client rather than at the three buttons that begin a payment,
 * so none of them can be forgotten.
 */
/**
 * A working `localStorage`: this environment ships one with no methods at all. The
 * consent answer is read from it, and the checkout has to carry that answer along.
 */
const installStorage = (): void => {
  const data = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    value: {
      getItem: (k: string) => (data.has(k) ? (data.get(k) as string) : null),
      setItem: (k: string, v: string) => void data.set(k, String(v)),
      removeItem: (k: string) => void data.delete(k),
      clear: () => data.clear(),
      key: (i: number) => [...data.keys()][i] ?? null,
      get length() {
        return data.size;
      },
    },
    configurable: true,
    writable: true,
  });
};

const clearCookies = () => {
  for (const entry of document.cookie.split(';')) {
    const name = entry.split('=')[0]?.trim();
    if (name) document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
  }
};

describe('reading the cookies Meta set', () => {
  beforeEach(clearCookies);
  afterEach(clearCookies);

  it('finds both when the pixel has set them', () => {
    document.cookie = '_fbp=fb.1.1699999999999.1234567890';
    document.cookie = '_fbc=fb.1.1699999999999.IwAR2abc';

    expect(readMetaCookies()).toEqual({
      fbp: 'fb.1.1699999999999.1234567890',
      fbc: 'fb.1.1699999999999.IwAR2abc',
    });
  });

  /** Nobody who did not arrive from an ad has `_fbc`, and that is not a fault. */
  it('reports only what is there', () => {
    document.cookie = '_fbp=fb.1.1699999999999.1234567890';

    expect(readMetaCookies()).toEqual({ fbp: 'fb.1.1699999999999.1234567890' });
  });

  /** A blocked pixel sets neither. The purchase still has to go through. */
  it('reports nothing when the pixel never ran', () => {
    expect(readMetaCookies()).toEqual({});
  });

  /**
   * Other cookies live alongside these, including the session. A loose match on `fbp`
   * would pick up a name that merely ends in it.
   */
  it('does not confuse a cookie whose name merely ends the same way', () => {
    document.cookie = 'not_fbp=wrong-one';
    document.cookie = '_fbp=fb.1.1699999999999.1234567890';

    expect(readMetaCookies().fbp).toBe('fb.1.1699999999999.1234567890');
  });

  it('is not fooled by a cookie set before it in the list', () => {
    document.cookie = 'session=abc';
    document.cookie = 'theme=dark';
    document.cookie = '_fbc=fb.1.1699999999999.IwAR2abc';

    expect(readMetaCookies()).toEqual({ fbc: 'fb.1.1699999999999.IwAR2abc' });
  });

  /** An empty cookie is worth nothing to Meta and is better left out than sent blank. */
  it('leaves out a cookie that is present but empty', () => {
    document.cookie = '_fbp=';

    expect(readMetaCookies()).toEqual({});
  });
});

describe('starting a payment', () => {
  let bodies: Record<string, unknown>[] = [];

  beforeEach(() => {
    clearCookies();
    bodies = [];
    server.use(
      http.post(`${TEST_API_BASE_URL}/subscriptions/checkout`, async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({
          url: 'https://secure.wayforpay.com/page?vkh=test',
          order_reference: 'bd-1-abc',
        });
      }),
    );
  });

  afterEach(clearCookies);

  it('carries the cookies to the server', async () => {
    document.cookie = '_fbp=fb.1.1699999999999.1234567890';
    document.cookie = '_fbc=fb.1.1699999999999.IwAR2abc';

    await subscriptionApi.createCheckoutSession({ courseId: 'course-1' });

    expect(bodies[0]).toMatchObject({
      course_id: 'course-1',
      fbp: 'fb.1.1699999999999.1234567890',
      fbc: 'fb.1.1699999999999.IwAR2abc',
    });
  });

  /**
   * The backend rejects a body with fields it does not expect, so sending an empty or
   * null cookie would turn every payment into a refusal. Absent means absent.
   */
  it('sends no cookie fields at all when there are none', async () => {
    await subscriptionApi.createCheckoutSession({ courseId: 'course-1' });

    expect(bodies[0]).not.toHaveProperty('fbp');
    expect(bodies[0]).not.toHaveProperty('fbc');
  });

  it('still starts the payment when the pixel is blocked', async () => {
    const result = await subscriptionApi.createCheckoutSession({ courseId: 'course-1' });

    expect(result.url).toContain('wayforpay.com');
  });
});

/**
 * The answer to the banner has to travel with the payment.
 *
 * It is the only chance to record it against this order. The sale is confirmed later by
 * WayForPay's servers, where nothing of the student's browser exists - no cookies, no
 * localStorage, no way to ask again. If the answer is not written down here, the server
 * reporting the sale to Meta has no way to know whether it was allowed to, and a banner
 * that only stops the browser half is a banner that does not mean much.
 */
describe('telling the server what the student answered', () => {
  let bodies: Record<string, unknown>[] = [];

  beforeEach(() => {
    installStorage();
    forgetConsent();
    bodies = [];
    server.use(
      http.post(`${TEST_API_BASE_URL}/subscriptions/checkout`, async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({
          url: 'https://secure.wayforpay.com/page?vkh=test',
          order_reference: 'bd-1-abc',
        });
      }),
    );
  });

  it('says granted when the student agreed', async () => {
    saveConsent('granted');

    await subscriptionApi.createCheckoutSession({ courseId: 'course-1' });

    expect(bodies[0]).toMatchObject({ ads_consent: 'granted' });
  });

  it('says denied when the student refused', async () => {
    saveConsent('denied');

    await subscriptionApi.createCheckoutSession({ courseId: 'course-1' });

    expect(bodies[0]).toMatchObject({ ads_consent: 'denied' });
  });

  /**
   * Someone who bought without ever answering - the banner scrolled past, or a browser
   * that keeps nothing between pages.
   *
   * Reported as `unanswered`, not as a refusal. Both stop the event, so this changes
   * nothing about what is sent to Meta; what it changes is that afterwards these sales
   * can be counted apart from the ones somebody actually declined. The first group is a
   * banner problem worth fixing, the second is a decision to respect, and a boolean here
   * would have merged them for good.
   */
  it('says unanswered when the banner was never answered', async () => {
    await subscriptionApi.createCheckoutSession({ courseId: 'course-1' });

    expect(bodies[0]).toMatchObject({ ads_consent: 'unanswered' });
  });

  /** Not a refusal, and the distinction is the whole reason the field is not a boolean. */
  it('does not report an unanswered banner as a refusal', async () => {
    await subscriptionApi.createCheckoutSession({ courseId: 'course-1' });

    expect(bodies[0].ads_consent).not.toBe('denied');
    expect(bodies[0].ads_consent).not.toBe(false);
  });

  /** And junk left in storage by an older version counts as unanswered, not as a yes. */
  it('says unanswered when what was stored is not an answer', async () => {
    window.localStorage.setItem('buero.cookie-consent.v1', 'maybe');

    await subscriptionApi.createCheckoutSession({ courseId: 'course-1' });

    expect(bodies[0]).toMatchObject({ ads_consent: 'unanswered' });
  });

  /** And the payment itself is unaffected either way. */
  it('starts the payment whatever the answer was', async () => {
    saveConsent('denied');

    const result = await subscriptionApi.createCheckoutSession({ courseId: 'course-1' });

    expect(result.url).toContain('wayforpay.com');
  });
});
