import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { Container, Section } from '@/components/layout';
import { EmailSpamHint, Icon } from '@/components/ui';
import { ICON_NAMES } from '@/helpers/iconNames';
import { ROUTES } from '@/helpers/routes';
import { clubApi, type ClubCheckoutStatus } from '@/api/clubApi';
import { CLUB_ORDER_KEY } from '../ClubPage/ClubPage';
import WelcomeCelebration from './WelcomeCelebration';

/** WayForPay може підтвердити оплату пізніше, ніж людина повернеться на сайт. */
const RETRY_DELAY_MS = 3000;
const MAX_ATTEMPTS = 6;

const readStoredOrder = (): string | null => {
  try {
    return sessionStorage.getItem(CLUB_ORDER_KEY);
  } catch {
    return null;
  }
};

const formatBerlinDate = (iso: string, locale: string) =>
  new Intl.DateTimeFormat(locale.startsWith('uk') ? 'uk-UA' : 'en-GB', {
    timeZone: 'Europe/Berlin',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(iso));

/**
 * Сюди WayForPay повертає після оплати клубу.
 *
 * Головне на сторінці - одна кнопка в бота: він прив'яже Telegram до оплати й дасть вхід у
 * групу. Те саме посилання йде листом, тож закрита вкладка нічого не ламає.
 */
const ClubWelcomePage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const locale = i18n.language ?? 'uk';
  const [searchParams] = useSearchParams();
  const [orderReference] = useState(
    () => searchParams.get('orderReference') ?? readStoredOrder(),
  );
  const [state, setState] = useState<ClubCheckoutStatus | null>(null);
  const [unknown, setUnknown] = useState(!orderReference);
  const [celebrationClosed, setCelebrationClosed] = useState(false);
  const closeCelebration = useCallback(() => setCelebrationClosed(true), []);

  useEffect(() => {
    if (!orderReference) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    const run = async (attempt: number) => {
      try {
        const result = await clubApi.status(orderReference);
        if (cancelled) return;
        if (result.status === 'pending' && attempt < MAX_ATTEMPTS) {
          timer = setTimeout(() => void run(attempt + 1), RETRY_DELAY_MS);
          return;
        }
        setState(result);
      } catch {
        if (!cancelled) setUnknown(true);
      }
    };
    void run(1);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [orderReference]);

  let body: React.ReactNode;
  if (unknown || state?.status === 'pending') {
    body = (
      <>
        <h1 className="text-3xl font-bold">{t('clubWelcome.pendingTitle')}</h1>
        <p className="text-white/80">{t('clubWelcome.pendingText')}</p>
        <EmailSpamHint />
      </>
    );
  } else if (!state) {
    body = <p className="text-white/70">{t('clubWelcome.checking')}</p>;
  } else if (state.status === 'failed') {
    body = (
      <>
        <h1 className="text-3xl font-bold">{t('clubWelcome.failedTitle')}</h1>
        <p className="text-white/80">{t('clubWelcome.failedText')}</p>
        <Link
          to={ROUTES.CLUB}
          className="inline-flex items-center justify-center rounded-full bg-[var(--color-accent-primary)] px-6 py-3 font-semibold text-[var(--color-cod-gray-base)]"
        >
          {t('clubWelcome.tryAgain')}
        </Link>
      </>
    );
  } else {
    body = (
      <>
        <h1 className="text-3xl font-bold">{t('clubWelcome.paidTitle')}</h1>
        {state.paid_until ? (
          <p className="text-white/80">
            {t('clubWelcome.paidUntil', { date: formatBerlinDate(state.paid_until, locale) })}
          </p>
        ) : null}
        {state.join_url ? (
          <>
            <p className="text-white/80">{t('clubWelcome.howToJoin')}</p>
            <a
              href={state.join_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--color-accent-primary)] px-6 py-3 text-base font-semibold text-[var(--color-cod-gray-base)] transition-colors hover:brightness-110"
            >
              <Icon name={ICON_NAMES.TELEGRAM} size={20} className="shrink-0" />
              {t('clubWelcome.join')}
            </a>
          </>
        ) : (
          <p className="text-white/80">{t('clubWelcome.linkByEmail')}</p>
        )}
        <p className="text-sm text-white/60">{t('clubWelcome.emailCopy')}</p>
        <EmailSpamHint />
      </>
    );
  }

  return (
    <Section className="bg-[var(--color-cod-gray-base)] pt-24 pb-24 text-white sm:pt-32">
      <Container className="flex max-w-[40rem] flex-col gap-5">{body}</Container>
      {state?.status === 'paid' && !unknown && !celebrationClosed ? (
        <WelcomeCelebration
          paidUntil={state.paid_until ? formatBerlinDate(state.paid_until, locale) : null}
          joinUrl={state.join_url}
          onClose={closeCelebration}
        />
      ) : null}
    </Section>
  );
};

export default ClubWelcomePage;
