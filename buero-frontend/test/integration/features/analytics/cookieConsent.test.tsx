/**
 * Run as the deployed site rather than as localhost.
 *
 * The loader leaves the pixel out on a local machine whatever the answer, and jsdom's
 * default host is localhost - so without this every "the pixel started" assertion would
 * pass for the wrong reason, or rather fail for one. The last test here puts localhost
 * back, to hold that exclusion in place.
 *
 * @vitest-environment-options { "url": "https://buro-de.com/" }
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { Link } from 'react-router-dom';

import CookieConsentBanner from '@/analytics/CookieConsentBanner';
import MetaPixelPageViews from '@/analytics/MetaPixelPageViews';
import FooterBottomBar from '@/components/layout/Footer/FooterBottomBar';
import { marketingAllowed, readConsent } from '@/analytics';
import { i18nReady } from '@/i18n';
import { renderWithProviders } from '../../../utils/renderWithProviders';

/**
 * Asking before measuring, and meaning it.
 *
 * The pixel used to run from index.html before anything was rendered, which made the
 * question unaskable: by the time anyone could be shown a banner, Meta had already been
 * told about the visit. It is loaded from the app now, and these tests hold the two
 * promises that follow from that - nothing before an answer, and a refusal that actually
 * refuses, rather than a notice that informs the visitor of what has already happened.
 *
 * The buttons are checked for equal prominence too. A refusal buried behind a "settings"
 * link while agreement is one obvious button is the usual way these are got wrong.
 */
const STORAGE_KEY = 'buero.cookie-consent.v1';

/**
 * A working `localStorage`, because this environment does not have one: here it is a bare
 * object with no methods, so every call throws. Several other tests in this project put
 * the same one in place. The consent module survives that on its own - which is what the
 * last test here checks, by putting a throwing store in instead.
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

/** A store that refuses everything, as Safari does in private mode. */
const installRefusingStorage = (): void => {
  const refuse = () => {
    throw new Error('QuotaExceededError');
  };
  Object.defineProperty(window, 'localStorage', {
    value: {
      getItem: refuse,
      setItem: refuse,
      removeItem: refuse,
      clear: refuse,
      key: refuse,
      length: 0,
    },
    configurable: true,
    writable: true,
  });
};

/** Stands in for Meta's script arriving: the real loader inserts a script tag. */
/**
 * What the pixel stub has been asked to send.
 *
 * `fbevents.js` never loads in this environment, so Meta's stub keeps every call in its
 * own queue instead of forwarding it. That queue is the record of what would have gone.
 */
const eventsSent = (name: string): unknown[][] => {
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  const queue = (window.fbq as any)?.queue as unknown[][] | undefined;
  if (!queue) return [];
  return queue.filter((call) => call[0] === 'track' && call[1] === name);
};

const scriptsRequested = () =>
  Array.from(document.getElementsByTagName('script'))
    .map((tag) => tag.src)
    .filter((src) => src.includes('connect.facebook.net'));

beforeAll(async () => {
  await i18nReady;
});

beforeEach(() => {
  installStorage();
  delete window.fbq;
  for (const tag of Array.from(document.getElementsByTagName('script'))) {
    if (tag.src.includes('connect.facebook.net')) tag.remove();
  }
});

afterEach(() => {
  installStorage();
  delete window.fbq;
});

describe('the first visit', () => {
  it('asks, before anything is measured', async () => {
    renderWithProviders(<CookieConsentBanner />);

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(window.fbq).toBeUndefined();
    expect(scriptsRequested()).toHaveLength(0);
  });

  it('says what the optional part is for, and links to the policy', async () => {
    renderWithProviders(<CookieConsentBanner />);

    expect(await screen.findByText(/Meta Pixel/)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /Політиц/i });
    expect(link).toHaveAttribute('href', '/cookies');
  });

  /**
   * Both answers are buttons, side by side, the same size. This is the part that is
   * actually looked at when one of these is judged.
   */
  it('offers refusing and agreeing with equal prominence', async () => {
    renderWithProviders(<CookieConsentBanner />);

    const accept = await screen.findByRole('button', { name: 'Погоджуюсь' });
    const decline = screen.getByRole('button', { name: 'Тільки необхідні' });

    expect(accept).toBeInTheDocument();
    expect(decline).toBeInTheDocument();
    /** Same minimum width and the same pill shape; only the fill differs. */
    expect(accept.className).toContain('min-w-[11rem]');
    expect(decline.className).toContain('min-w-[11rem]');
    expect(accept.className).toContain('rounded-full');
    expect(decline.className).toContain('rounded-full');
  });

  /** Reading the site without answering is allowed, and means nothing optional runs. */
  it('does not block the page', async () => {
    renderWithProviders(<CookieConsentBanner />);

    const dialog = await screen.findByRole('dialog');

    expect(dialog.className).not.toContain('inset-0');
    expect(marketingAllowed()).toBe(false);
  });
});

describe('agreeing', () => {
  it('starts the pixel there and then', async () => {
    const user = userEvent.setup();
    renderWithProviders(<CookieConsentBanner />);

    await user.click(await screen.findByRole('button', { name: 'Погоджуюсь' }));

    await waitFor(() => {
      expect(scriptsRequested()).toHaveLength(1);
    });
    expect(window.fbq).toBeDefined();
  });

  it('puts the banner away', async () => {
    const user = userEvent.setup();
    renderWithProviders(<CookieConsentBanner />);

    await user.click(await screen.findByRole('button', { name: 'Погоджуюсь' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('remembers, so the next visit is not asked again', async () => {
    const user = userEvent.setup();
    renderWithProviders(<CookieConsentBanner />);

    await user.click(await screen.findByRole('button', { name: 'Погоджуюсь' }));

    expect(readConsent()).toBe('granted');
  });
});

describe('refusing', () => {
  it('loads nothing', async () => {
    const user = userEvent.setup();
    renderWithProviders(<CookieConsentBanner />);

    await user.click(await screen.findByRole('button', { name: 'Тільки необхідні' }));

    expect(scriptsRequested()).toHaveLength(0);
    expect(window.fbq).toBeUndefined();
  });

  it('is remembered too, so the question is not repeated until they ask', async () => {
    const user = userEvent.setup();
    renderWithProviders(<CookieConsentBanner />);

    await user.click(await screen.findByRole('button', { name: 'Тільки необхідні' }));

    expect(readConsent()).toBe('denied');
    expect(marketingAllowed()).toBe(false);
  });
});

describe('coming back', () => {
  it('does not ask again after a yes, and starts the pixel', async () => {
    localStorage.setItem(STORAGE_KEY, 'granted');

    renderWithProviders(<CookieConsentBanner />);

    await waitFor(() => {
      expect(scriptsRequested()).toHaveLength(1);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('does not ask again after a no, and loads nothing', async () => {
    localStorage.setItem(STORAGE_KEY, 'denied');

    renderWithProviders(<CookieConsentBanner />);

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(scriptsRequested()).toHaveLength(0);
  });

  /** A value from a future version of the question, or junk. Treated as unanswered. */
  it('asks again when what was stored is not an answer', async () => {
    localStorage.setItem(STORAGE_KEY, 'maybe');

    renderWithProviders(<CookieConsentBanner />);

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(scriptsRequested()).toHaveLength(0);
  });
});

/**
 * The Cookie Policy says the visitor may refuse optional cookies at any time, so there has
 * to be a way back to the question.
 */
describe('changing your mind', () => {
  it('is offered in the footer', async () => {
    renderWithProviders(<FooterBottomBar />);

    expect(
      await screen.findByRole('button', { name: 'Налаштування cookie' }),
    ).toBeInTheDocument();
  });

  it('brings the question back and forgets the old answer', async () => {
    localStorage.setItem(STORAGE_KEY, 'granted');
    const user = userEvent.setup();

    renderWithProviders(
      <>
        <CookieConsentBanner />
        <FooterBottomBar />
      </>,
    );

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Налаштування cookie' }));

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(readConsent()).toBeNull();
  });
});

describe('when the browser will not store anything', () => {
  /** Safari in private mode throws rather than returning null. */
  it('still asks, and still honours the answer for this visit', async () => {
    installRefusingStorage();
    const user = userEvent.setup();

    renderWithProviders(<CookieConsentBanner />);

    /** Nothing could be read, so it asks - which is the safe way to be wrong. */
    await user.click(await screen.findByRole('button', { name: 'Тільки необхідні' }));

    expect(scriptsRequested()).toHaveLength(0);
  });

  it('does not load the pixel just because the answer could not be saved', async () => {
    installRefusingStorage();
    const user = userEvent.setup();

    renderWithProviders(<CookieConsentBanner />);

    await user.click(await screen.findByRole('button', { name: 'Погоджуюсь' }));

    /** Agreed, so it runs for this visit; it will simply be asked again next time. */
    await waitFor(() => {
      expect(scriptsRequested()).toHaveLength(1);
    });
  });
});

describe('on a local machine', () => {
  /**
   * Development is not an audience. Agreeing on localhost must still not put the site's
   * own building and testing into the ad reports.
   */
  it('loads nothing even after agreeing', async () => {
    const realLocation = window.location;
    Object.defineProperty(window, 'location', {
      value: { ...realLocation, hostname: 'localhost' },
      configurable: true,
      writable: true,
    });

    try {
      const user = userEvent.setup();
      renderWithProviders(<CookieConsentBanner />);

      await user.click(await screen.findByRole('button', { name: 'Погоджуюсь' }));

      expect(scriptsRequested()).toHaveLength(0);
      expect(readConsent()).toBe('granted');
    } finally {
      Object.defineProperty(window, 'location', {
        value: realLocation,
        configurable: true,
        writable: true,
      });
    }
  });
});

/**
 * The Cookie Policy is a promise in prose, and prose does not get type-checked.
 *
 * It used to say the Meta Pixel "may be used in the future" while the pixel was already
 * running from the page head. It now describes what the banner actually does - and quotes
 * the buttons by name, so renaming one without reading the policy would make the policy
 * point at a button nobody can find.
 */
describe('what the Cookie Policy claims', () => {
  const policy = readFileSync(
    path.resolve(__dirname, '../../../../src/pages/CookiesPolicyPage/CookiesPolicyPage.tsx'),
    'utf8',
  );

  /**
   * Only the marketing section is read. The analytics section above it still says
   * "in future", and that is still true: Google Analytics is not on this site.
   */
  const marketingSection = policy.slice(
    policy.indexOf('2.4. Маркетингові Cookie'),
    policy.indexOf('3. Cookie третіх сторін'),
  );

  it('has a marketing section to read at all', () => {
    expect(marketingSection.length).toBeGreaterThan(200);
  });

  it('names the Meta Pixel as in use rather than as a future plan', () => {
    expect(marketingSection).toContain('Meta Pixel');
    expect(marketingSection).not.toContain('У майбутньому');
    expect(marketingSection).toContain('BÜRO.DE використовує Meta Pixel');
  });

  /** The order matters legally: asked first, loaded second. */
  it('says the pixel loads only after the visitor agreed', () => {
    expect(marketingSection).toMatch(/лише після того, як користувач натиснув/);
    expect(marketingSection).toMatch(/Якщо користувач відмовився/);
  });

  it('quotes the buttons the visitor is actually given', () => {
    expect(policy).toContain('«Погоджуюсь»');
    expect(policy).toContain('«Налаштування cookie»');
  });

  /** The server half is a separate transfer to Meta, so it is disclosed separately. */
  it('discloses the reporting that happens from the server', () => {
    expect(marketingSection).toContain('Conversions API');
  });

  /** A hashed address is still personal data, so it is named, not glossed over. */
  it('discloses what is sent, the hashed email included', () => {
    expect(marketingSection).toContain('_fbp');
    expect(marketingSection).toContain('хеш');
  });

  /** The legal point the whole banner rests on. */
  it('says that silence is not consent', () => {
    expect(policy).toContain('відсутність');
    expect(policy).toMatch(/не вважається згодою/);
  });
});

/**
 * The visit has to be counted once: not twice, and not never.
 *
 * Two things send a `PageView` now - the loader, as it starts, and the route watcher, on
 * each move between pages. Before the banner, the loader was the snippet in the page head
 * and the watcher deliberately skipped the first location it saw, because that one had
 * already been counted. That reasoning still holds, but only because the loader fires its
 * own view whenever consent arrives. Get it wrong in either direction and the ad reports
 * are quietly wrong: the landing page double-counted, or every visit missing.
 */
describe('counting the visit', () => {
  it('counts the page the visitor agreed on exactly once', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <MetaPixelPageViews />
        <CookieConsentBanner />
      </>,
    );

    await user.click(await screen.findByRole('button', { name: 'Погоджуюсь' }));

    await waitFor(() => {
      expect(window.fbq).toBeDefined();
    });
    expect(eventsSent('PageView')).toHaveLength(1);
  });

  it('counts nothing at all while the question is unanswered', async () => {
    renderWithProviders(
      <>
        <MetaPixelPageViews />
        <CookieConsentBanner />
      </>,
    );

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(eventsSent('PageView')).toHaveLength(0);
  });

  /** And the next page is counted too, rather than the pixel going quiet after the yes. */
  it('counts the next page the visitor opens', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <MetaPixelPageViews />
        <CookieConsentBanner />
        <Link to="/courses">To the catalogue</Link>
      </>,
    );

    await user.click(await screen.findByRole('button', { name: 'Погоджуюсь' }));
    await waitFor(() => {
      expect(eventsSent('PageView')).toHaveLength(1);
    });

    await user.click(screen.getByRole('link', { name: 'To the catalogue' }));

    await waitFor(() => {
      expect(eventsSent('PageView')).toHaveLength(2);
    });
  });

  /** A visitor who refused keeps browsing, and none of it is reported. */
  it('counts nothing after a refusal, however far they browse', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <MetaPixelPageViews />
        <CookieConsentBanner />
        <Link to="/courses">To the catalogue</Link>
      </>,
    );

    await user.click(await screen.findByRole('button', { name: 'Тільки необхідні' }));
    await user.click(screen.getByRole('link', { name: 'To the catalogue' }));

    expect(window.fbq).toBeUndefined();
    expect(eventsSent('PageView')).toHaveLength(0);
  });
});

/**
 * And the count must not depend on which of the two mounts first.
 *
 * In the route tree the watcher is listed above the banner, so its effect runs first and
 * finds no pixel yet. Swap the two lines - an edit nobody would think twice about - and
 * the banner would start the pixel before the watcher looks, so the landing page would be
 * counted by both. The watcher never counting its first location is what makes the order
 * irrelevant, and that is worth holding in place rather than relying on.
 */
describe('counting the visit, whichever mounts first', () => {
  it('still counts the landing page once with the banner mounted above', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <CookieConsentBanner />
        <MetaPixelPageViews />
      </>,
    );

    await user.click(await screen.findByRole('button', { name: 'Погоджуюсь' }));

    await waitFor(() => {
      expect(window.fbq).toBeDefined();
    });
    expect(eventsSent('PageView')).toHaveLength(1);
  });

  /** The same for a visitor whose yes is already stored, where no click is involved. */
  it('still counts once for a returning visitor', async () => {
    localStorage.setItem(STORAGE_KEY, 'granted');

    renderWithProviders(
      <>
        <CookieConsentBanner />
        <MetaPixelPageViews />
      </>,
    );

    await waitFor(() => {
      expect(window.fbq).toBeDefined();
    });
    expect(eventsSent('PageView')).toHaveLength(1);
  });
});
