import React from 'react';
import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';
import { Container, Section, SectionTitle } from '@/components/layout';
import { WaitlistForm } from '@/features/waitlist';
import {
  CLUB_FOUNDER_PRICE_EUR,
  CLUB_FOUNDER_QUARTER_PRICE_EUR,
  CLUB_REGULAR_PRICE_EUR,
  CLUB_REGULAR_QUARTER_PRICE_EUR,
  CLUB_TELEGRAM_URL,
} from '@/helpers/clubLinks';
import Reveal from '../shared/Reveal';

/**
 * Логотип Telegram (Simple Icons, CC0). Клуб живе в Telegram, і людина має впізнати це
 * одним поглядом, ще до того як прочитає текст.
 */
const TelegramLogo: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden focusable="false">
    <circle cx="12" cy="12" r="12" fill="#229ED9" />
    <path
      fill="#fff"
      d="M5.43 11.87c3.5-1.52 5.83-2.53 7-3.01 3.33-1.39 4.02-1.63 4.47-1.64.1 0 .32.02.47.14.12.1.15.23.17.33.02.09.04.3.02.47-.18 1.9-.96 6.5-1.36 8.63-.17.9-.5 1.2-.82 1.23-.7.06-1.22-.46-1.9-.9-1.06-.7-1.65-1.13-2.68-1.8-1.18-.78-.42-1.21.26-1.91.18-.18 3.25-2.98 3.31-3.23 0-.03.01-.15-.06-.21-.07-.06-.17-.04-.25-.02-.1.02-1.79 1.14-5.06 3.35-.48.33-.91.49-1.3.48-.43-.01-1.25-.24-1.87-.44-.75-.24-1.35-.37-1.3-.79.03-.22.33-.44.9-.66z"
    />
  </svg>
);

const ITEM_KEYS = ['clubItemSpeaking', 'clubItemDaily', 'clubItemTopics', 'clubItemPeople'] as const;

const formatEur = (value: number, locale: string) =>
  new Intl.NumberFormat(locale.startsWith('uk') ? 'uk-UA' : 'en-GB', {
    style: 'currency',
    currency: 'EUR',
  }).format(value);

/**
 * Büro.de Klub на головній, поки клубу ще немає.
 *
 * Курс у записі пояснює, але не дає з ким говорити, а саме це головна біль, з якої
 * починається сторінка. Клуб її закриває, тому стоїть одразу після переваг платформи.
 * Платити поки нема за що: до старту блок збирає лист очікування - пошту тут і, коли
 * з'явиться, канал у Telegram.
 */
const Club: React.FC = () => {
  const { t, i18n } = useTranslation();
  const locale = i18n.language ?? 'uk';

  return (
    <Section id="club" className="bg-[var(--color-cod-gray-base)] py-16 text-white sm:py-20">
      <Container className="grid gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-center lg:gap-14">
        <Reveal className="flex flex-col gap-5">
          <SectionTitle label={t('landing.clubSection')} className="!text-[var(--color-accent-primary)]">
            {t('landing.clubSection')}
          </SectionTitle>
          <h3 className="font-[family-name:var(--font-heading)] text-[clamp(2rem,4.5vw,3.25rem)] leading-[1.05] font-bold tracking-[-0.04em]">
            {t('landing.clubTitle')}
          </h3>
          <p className="max-w-[38rem] text-[1.1rem] leading-[1.55] text-white/80">
            {t('landing.clubDescription')}
          </p>
          <ul className="flex flex-col gap-3" aria-label={t('landing.clubItemsAria')}>
            {ITEM_KEYS.map((key) => (
              <li key={key} className="flex items-start gap-3 text-[1rem] leading-[1.45] text-white/90">
                <Check
                  size={20}
                  strokeWidth={2.5}
                  className="mt-0.5 shrink-0 text-[var(--color-accent-primary)]"
                  aria-hidden
                />
                <span>{t(`landing.${key}`)}</span>
              </li>
            ))}
          </ul>
        </Reveal>

        <Reveal delayMs={120}>
          <div className="flex flex-col gap-5 rounded-[28px] border border-white/15 bg-white/[0.06] p-6 sm:p-8">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-bold tracking-[0.14em] text-white/60 uppercase">
                {t('landing.clubStart')}
              </p>
              <span className="inline-flex shrink-0 items-center gap-2 rounded-full bg-[#229ED9]/15 py-1.5 pr-3 pl-1.5 text-sm font-semibold text-white">
                <TelegramLogo className="h-6 w-6" />
                Telegram
              </span>
            </div>
            {CLUB_FOUNDER_QUARTER_PRICE_EUR !== null && CLUB_FOUNDER_PRICE_EUR !== null ? (
              <>
                <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-[family-name:var(--font-heading)] text-5xl font-bold tracking-[-0.04em]">
                    {formatEur(CLUB_FOUNDER_QUARTER_PRICE_EUR, locale)}
                  </span>
                  <span className="text-base text-white/70">{t('landing.clubPerQuarter')}</span>
                </p>
                <p className="text-base text-white/80">
                  {t('landing.clubMonthlyOption', {
                    price: formatEur(CLUB_FOUNDER_PRICE_EUR, locale),
                  })}
                </p>
                {CLUB_REGULAR_PRICE_EUR !== null && CLUB_REGULAR_QUARTER_PRICE_EUR !== null ? (
                  <p className="text-sm leading-relaxed text-white/70">
                    {t('landing.clubPriceNote', {
                      quarter: formatEur(CLUB_REGULAR_QUARTER_PRICE_EUR, locale),
                      regular: formatEur(CLUB_REGULAR_PRICE_EUR, locale),
                    })}
                  </p>
                ) : null}
              </>
            ) : (
              <p className="text-base leading-relaxed text-white/80">
                {t('landing.clubPricePending')}
              </p>
            )}
            <WaitlistForm topic="club" source="home-club" tone="dark" />
            {CLUB_TELEGRAM_URL ? (
              <a
                href={CLUB_TELEGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center rounded-full border border-white/40 px-6 py-3 text-base font-semibold text-white transition-colors hover:bg-white/10"
              >
                {t('landing.clubTelegram')}
              </a>
            ) : null}
          </div>
        </Reveal>
      </Container>
    </Section>
  );
};

export default Club;
