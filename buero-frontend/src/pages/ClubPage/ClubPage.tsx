import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { Container, Section } from '@/components/layout';
import { Icon } from '@/components/ui';
import { ICON_NAMES } from '@/helpers/iconNames';
import { ROUTES } from '@/helpers/routes';
import { CLUB_TELEGRAM_URL } from '@/helpers/clubLinks';
import { clubApi, type ClubOffer, type ClubPlan } from '@/api/clubApi';
import { WaitlistDialog } from '@/features/waitlist';

/** Номер оплати живе тут, поки людина на WayForPay: той не гарантує, що поверне його в адресі. */
export const CLUB_ORDER_KEY = 'club_order_reference';

const ITEM_KEYS = ['clubItemSpeaking', 'clubItemDaily', 'clubItemTopics', 'clubItemPeople'] as const;

const formatEur = (value: number, locale: string) =>
  new Intl.NumberFormat(locale.startsWith('uk') ? 'uk-UA' : 'en-GB', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
  }).format(value);

const formatBerlinDate = (iso: string, locale: string) =>
  new Intl.DateTimeFormat(locale.startsWith('uk') ? 'uk-UA' : 'en-GB', {
    timeZone: 'Europe/Berlin',
    day: 'numeric',
    month: 'long',
  }).format(new Date(iso));

/**
 * Сторінка оплати клубу.
 *
 * Акаунт не потрібен: пошта, тариф і на WayForPay. Після оплати людина повертається на
 * /club/welcome, де бот дає їй вхід у групу. Поки продажі не відкриті, сторінка збирає
 * лист очікування, щоб посилання на неї можна було роздавати заздалегідь.
 */
const ClubPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const locale = i18n.language ?? 'uk';
  const [offer, setOffer] = useState<ClubOffer | null>(null);
  const [offerFailed, setOfferFailed] = useState(false);
  const [email, setEmail] = useState('');
  const [plan, setPlan] = useState<ClubPlan>('quarter');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    clubApi
      .getOffer()
      .then(setOffer)
      .catch(() => setOfferFailed(true));
  }, []);

  const pay = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const { url, order_reference } = await clubApi.checkout({ email: email.trim(), plan });
      try {
        sessionStorage.setItem(CLUB_ORDER_KEY, order_reference);
      } catch {
        void 0;
      }
      window.location.assign(url);
    } catch {
      setError(t('clubPage.checkoutError'));
      setSubmitting(false);
    }
  };

  return (
    <Section className="bg-[var(--color-cod-gray-base)] pt-32 pb-20 text-white">
      <Container className="grid gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-start lg:gap-14">
        <div className="flex flex-col gap-5">
          <p className="text-xs font-bold tracking-[0.14em] text-[var(--color-accent-primary)] uppercase">
            Büro.de Klub
          </p>
          <h1 className="font-[family-name:var(--font-heading)] text-[clamp(2rem,4.5vw,3.25rem)] leading-[1.05] font-bold tracking-[-0.04em]">
            {t('landing.clubTitle')}
          </h1>
          <p className="max-w-[38rem] text-[1.1rem] leading-[1.55] text-white/80">
            {t('landing.clubDescription')}
          </p>
          <ul className="flex flex-col gap-3">
            {ITEM_KEYS.map((key) => (
              <li key={key} className="flex items-start gap-3 text-[1rem] leading-[1.45] text-white/90">
                <Check size={20} strokeWidth={2.5} className="mt-0.5 shrink-0 text-[var(--color-accent-primary)]" aria-hidden />
                <span>{t(`landing.${key}`)}</span>
              </li>
            ))}
          </ul>
          <p className="max-w-[38rem] text-[0.95rem] leading-[1.5] text-white/65">{t('clubPage.how')}</p>

          {/* Десктоп: Бюрошка з піднятими лапами кличе в клуб, по центру під текстом */}
          <div className="mt-2 hidden items-center justify-center gap-5 lg:flex" aria-hidden>
            <img
              src="/images/club/buroschka-hurra.webp"
              alt=""
              width={400}
              height={600}
              loading="lazy"
              className="club-hurra h-auto w-[10rem] shrink-0"
            />
            <div className="club-bubble relative rounded-2xl rounded-bl-sm bg-[#fffcfa] px-4 py-2.5 text-[var(--color-cod-gray-base)] shadow-lg">
              <p className="text-base leading-tight font-bold">{t('clubPage.mascotDe')}</p>
              <p className="text-sm leading-tight text-black/55">{t('clubPage.mascotUk')}</p>
            </div>
          </div>
        </div>

        <div className="relative mt-32 flex flex-col gap-5 rounded-[28px] border border-white/15 bg-[#151515] p-6 sm:p-8 lg:mt-0">
          {/* Телефон: Бюрошка визирає з-за картки з цінами */}
          <div className="pointer-events-none absolute -top-[8.5rem] right-6 flex items-end gap-2 sm:right-10 lg:hidden" aria-hidden>
            <div className="club-bubble relative mb-16 rounded-2xl rounded-br-sm bg-[#fffcfa] px-3.5 py-2 text-[var(--color-cod-gray-base)] shadow-lg">
              <p className="text-sm leading-tight font-bold">{t('clubPage.mascotDe')}</p>
              <p className="text-xs leading-tight text-black/55">{t('clubPage.mascotUk')}</p>
            </div>
            <div className="h-[8.5rem] w-[8.5rem] overflow-hidden">
              <img
                src="/images/club/buroschka-peek.webp"
                alt=""
                width={332}
                height={498}
                loading="lazy"
                className="club-peek h-auto w-full"
              />
            </div>
          </div>
          {!offer && !offerFailed ? (
            <p className="text-white/70">{t('clubPage.loading')}</p>
          ) : null}

          {offerFailed ? <p className="text-white/80">{t('clubPage.offerError')}</p> : null}

          {offer && !offer.sales_open ? (
            <>
              <p className="text-lg font-semibold">
                {t('clubPage.opensOn', { date: formatBerlinDate(offer.sales_open_at, locale) })}
              </p>
              <p className="text-white/80">
                {t('clubPage.founderPreview', {
                  quarter: formatEur(offer.prices.quarter, locale),
                  month: formatEur(offer.prices.month, locale),
                })}
              </p>
              <WaitlistDialog
                topic="club"
                source="club-page"
                label={t('landing.clubNotify')}
                buttonClassName="inline-flex w-full items-center justify-center rounded-full bg-[var(--color-accent-primary)] px-6 py-3 text-base font-semibold text-[var(--color-cod-gray-base)] transition-colors hover:brightness-110"
                title={t('waitlist.clubTitle')}
              />
              {CLUB_TELEGRAM_URL ? (
                <a
                  href={CLUB_TELEGRAM_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-white/40 px-6 py-3 text-base font-semibold text-white transition-colors hover:bg-white/10"
                >
                  <Icon name={ICON_NAMES.TELEGRAM} size={20} className="shrink-0" />
                  {t('landing.clubTelegram')}
                </a>
              ) : null}
            </>
          ) : null}

          {offer && offer.sales_open ? (
            <form className="flex flex-col gap-4" onSubmit={pay}>
              {offer.founder ? (
                <p className="text-sm text-[var(--color-accent-primary)]">
                  {t('clubPage.founderUntil', {
                    date: formatBerlinDate(offer.founder_deadline, locale),
                  })}
                </p>
              ) : null}

              {(['quarter', 'month'] as const).map((key) => (
                <label
                  key={key}
                  className={`flex cursor-pointer items-center justify-between gap-3 rounded-2xl border px-4 py-4 transition-colors ${
                    plan === key ? 'border-[var(--color-accent-primary)] bg-white/[0.08]' : 'border-white/20'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <input
                      type="radio"
                      name="plan"
                      value={key}
                      checked={plan === key}
                      onChange={() => setPlan(key)}
                      className="accent-[var(--color-accent-primary)]"
                    />
                    <span className="flex flex-col">
                      <span className="font-semibold">{t(`clubPage.plan_${key}`)}</span>
                      {key === 'quarter' ? (
                        <span className="text-sm text-white/60">{t('clubPage.quarterHint')}</span>
                      ) : null}
                    </span>
                  </span>
                  <span className="flex flex-col items-end">
                    <span className="font-[family-name:var(--font-heading)] text-2xl font-bold">
                      {formatEur(offer.prices[key], locale)}
                    </span>
                    {offer.founder ? (
                      <s className="text-sm text-white/50">{formatEur(offer.regular_prices[key], locale)}</s>
                    ) : null}
                  </span>
                </label>
              ))}

              <label className="flex flex-col gap-2 text-sm text-white/80">
                {t('clubPage.emailLabel')}
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t('waitlist.emailPlaceholder')}
                  className="rounded-full border border-white/25 bg-white/[0.06] px-5 py-3 text-base text-white placeholder:text-white/40 focus:border-[var(--color-accent-primary)] focus:outline-none"
                />
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex w-full items-center justify-center rounded-full bg-[var(--color-accent-primary)] px-6 py-3 text-base font-semibold text-[var(--color-cod-gray-base)] transition-colors hover:brightness-110 disabled:opacity-60"
              >
                {submitting
                  ? t('clubPage.redirecting')
                  : t('clubPage.pay', { price: formatEur(offer.prices[plan], locale) })}
              </button>

              {error ? <p className="text-sm text-red-300">{error}</p> : null}

              <p className="text-xs leading-relaxed text-white/55">
                {t('clubPage.legalPrefix')}{' '}
                <Link to={ROUTES.OFFER} className="underline">
                  {t('clubPage.legalOffer')}
                </Link>
                . {t('clubPage.noAutoRenew')}
              </p>
            </form>
          ) : null}
        </div>
      </Container>
    </Section>
  );
};

export default ClubPage;
