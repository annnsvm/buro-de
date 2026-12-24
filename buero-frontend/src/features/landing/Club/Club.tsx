import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, CornerRightUp } from 'lucide-react';
import { Container, Section, SectionTitle } from '@/components/layout';
import { Icon } from '@/components/ui';
import { ICON_NAMES } from '@/helpers/iconNames';
import { Link } from 'react-router-dom';
import { WaitlistDialog } from '@/features/waitlist';
import { ROUTES } from '@/helpers/routes';
import {
  CLUB_FOUNDER_PRICE_EUR,
  CLUB_FOUNDER_QUARTER_PRICE_EUR,
  CLUB_REGULAR_PRICE_EUR,
  CLUB_REGULAR_QUARTER_PRICE_EUR,
  CLUB_EARLY_ACCESS_HOURS,
  CLUB_TELEGRAM_URL,
} from '@/helpers/clubLinks';
import { clubApi } from '@/api/clubApi';
import Reveal from '../shared/Reveal';

const ITEM_KEYS = ['clubItemSpeaking', 'clubItemDaily', 'clubItemTopics', 'clubItemPeople'] as const;

/**
 * Скільки місяців у квартальному тарифі.
 *
 * Перекреслена сума поруч із ціною - це не «стара ціна», якої ніколи не було, а справжня
 * вартість тих самих трьох місяців для того, хто платить щомісяця. Тому вона й рахується
 * з помісячної ціни, а не пишеться руками: інакше одного дня ціну змінять в одному місці,
 * і сайт почне обіцяти економію, якої немає.
 */
const MONTHS_IN_QUARTER = 3;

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
  /**
   * Чи вести на оплату, вирішує сервер: дата відкриття живе в Render, не в коді. Перші
   * 48 годин після відкриття головна ще збирає лист очікування, бо це пріоритет для своїх.
   */
  const [salesOpen, setSalesOpen] = useState(false);
  useEffect(() => {
    let cancelled = false;
    clubApi
      .getOffer()
      .then((offer) => {
        if (cancelled || !offer.sales_open || !offer.sales_open_at) return;
        const publicFrom =
          new Date(offer.sales_open_at).getTime() + CLUB_EARLY_ACCESS_HOURS * 60 * 60 * 1000;
        setSalesOpen(Date.now() >= publicFrom);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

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
          <p className="inline-flex items-center gap-2 self-start rounded-full border border-white/20 bg-white/[0.06] px-4 py-2 text-sm font-semibold text-white/90">
            <Icon
              name={ICON_NAMES.TELEGRAM}
              size={18}
              className="shrink-0 text-[var(--color-accent-primary)]"
            />
            {t('landing.clubBadge')}
          </p>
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
          <p className="max-w-[38rem] text-[0.95rem] leading-[1.5] text-white/65">
            {t('landing.clubWhere')}
          </p>
        </Reveal>

        <Reveal delayMs={120}>
          <div className="flex flex-col gap-5 rounded-[28px] border border-white/15 bg-white/[0.06] p-6 sm:p-8">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-bold tracking-[0.14em] text-white/60 uppercase">
                {t('landing.clubStart')}
              </p>
              <span className="inline-flex shrink-0 items-center gap-2 rounded-full bg-[#229ED9]/15 py-1.5 pr-3 pl-1.5 text-sm font-semibold text-white">
                <Icon name={ICON_NAMES.TELEGRAM} size={24} className="shrink-0" />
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
                <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
                  <span className="sr-only">{t('landing.clubInsteadOf')}</span>
                  <s className="text-white/50">
                    {formatEur(CLUB_FOUNDER_PRICE_EUR * MONTHS_IN_QUARTER, locale)}
                  </s>
                  <span className="rounded-full bg-[var(--color-accent-primary)]/20 px-2.5 py-0.5 font-semibold text-[var(--color-accent-primary)]">
                    {t('landing.clubSaving', {
                      saving: formatEur(
                        CLUB_FOUNDER_PRICE_EUR * MONTHS_IN_QUARTER - CLUB_FOUNDER_QUARTER_PRICE_EUR,
                        locale,
                      ),
                    })}
                  </span>
                  <span className="text-white/60">{t('landing.clubSavingWhy')}</span>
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
            {salesOpen ? (
              <Link
                to={ROUTES.CLUB}
                className="inline-flex w-full items-center justify-center rounded-full bg-[var(--color-accent-primary)] px-6 py-3 text-base font-semibold text-[var(--color-cod-gray-base)] transition-colors hover:brightness-110"
              >
                {t('landing.clubJoin')}
              </Link>
            ) : (
              <WaitlistDialog
                topic="club"
                source="home-club"
                label={t('landing.clubNotify')}
                buttonClassName="inline-flex w-full items-center justify-center rounded-full bg-[var(--color-accent-primary)] px-6 py-3 text-base font-semibold text-[var(--color-cod-gray-base)] transition-colors hover:brightness-110"
                title={t('waitlist.clubTitle')}
              />
            )}
            {/*
             * Приписка від руки, і єдина на сайті.
             *
             * Подарунок - це те, що людина отримує за пошту просто зараз, а не в день
             * відкриття, і сказати про нього треба біля кнопки, а не в листі, який прийде
             * потім. Рукописний рядок навмисне випадає зі стилю сторінки: око чіпляється
             * саме за нього, бо воно не схоже на решту написів.
             */}
            <p className="-mt-2 flex items-start gap-2 text-[var(--color-accent-primary)]">
              <CornerRightUp size={20} strokeWidth={2.25} className="mt-1 shrink-0" aria-hidden />
              <span className="font-[family-name:var(--font-hand)] text-[1.4rem] leading-[1.15]">
                {t('landing.clubGift')}
              </span>
            </p>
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
          </div>
        </Reveal>
      </Container>
    </Section>
  );
};

export default Club;
