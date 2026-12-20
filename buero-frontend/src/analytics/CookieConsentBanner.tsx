import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

import { ROUTES } from '@/helpers/routes';
import {
  loadMetaPixel,
  type ConsentDecision,
  onConsentChange,
  readConsent,
  saveConsent,
} from './index';

/**
 * Asks before anything optional runs, and starts it the moment the answer is yes.
 *
 * Shown until it is answered, and not again afterwards. It does not block the page: a
 * visitor can read the whole site and never answer, in which case nothing optional ever
 * runs, which is the correct outcome rather than a problem to nag about.
 *
 * The two buttons are the same size, the same shape and equally easy to hit. A refusal
 * that is harder to find than an agreement is the usual way these are got wrong, and it is
 * the part regulators actually look at.
 *
 * Mounted above the whole route tree rather than inside the shared layout, because that
 * layout is deliberately absent from the course player and the editor, and a visitor who
 * lands straight in a lesson has to be asked too.
 */
const CookieConsentBanner = () => {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => {
    const sync = () => {
      const decision = readConsent();
      setAsking(decision === null);
      /** A yes from an earlier visit starts the pixel without asking again. */
      if (decision === 'granted') loadMetaPixel();
    };

    sync();
    return onConsentChange(sync);
  }, []);

  const answer = useCallback((decision: ConsentDecision) => {
    saveConsent(decision);
    setAsking(false);
    if (decision === 'granted') loadMetaPixel();
  }, []);

  /** Кабінет клубу живе в Telegram: там пікселя немає, і банер лише закрив би екран. */
  if (!asking || pathname.startsWith(ROUTES.CLUB_APP)) return null;

  return (
    <div
      role="dialog"
      aria-label={t('cookies.label')}
      className="fixed inset-x-0 bottom-0 z-[60] border-t border-[var(--opacity-neutral-darkest-15)] bg-[var(--color-surface-overlay)] shadow-[0_-4px_24px_rgba(0,0,0,0.08)]"
    >
      <div className="mx-auto flex max-w-[1200px] flex-col gap-4 px-4 py-5 sm:px-6 lg:flex-row lg:items-center lg:gap-8 lg:px-10">
        <div className="min-w-0 flex-1">
          <p className="text-[1rem] font-semibold text-[var(--color-neutral-darkest)]">
            {t('cookies.title')}
          </p>
          <p className="mt-1 text-[0.875rem] leading-[1.5] text-[var(--color-text-primary)]">
            {t('cookies.body')}{' '}
            <Link
              to={ROUTES.COOKIES}
              className="underline transition-colors hover:text-[var(--color-primary)]"
            >
              {t('cookies.readMore')}
            </Link>
          </p>
        </div>

        {/* Same width, same shape, same weight. Neither answer is the easy one. */}
        <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => answer('denied')}
            className="inline-flex min-w-[11rem] items-center justify-center rounded-full border border-[var(--color-neutral-dark)] px-6 py-2.5 text-base font-semibold text-[var(--color-neutral-darkest)] transition-colors hover:bg-[var(--color-neutral-lightest)]"
          >
            {t('cookies.decline')}
          </button>
          <button
            type="button"
            onClick={() => answer('granted')}
            className="inline-flex min-w-[11rem] items-center justify-center rounded-full bg-[var(--color-primary)] px-6 py-2.5 text-base font-semibold text-[var(--color-text-on-accent)] transition-colors hover:bg-[var(--color-primary-hover)]"
          >
            {t('cookies.accept')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default CookieConsentBanner;
