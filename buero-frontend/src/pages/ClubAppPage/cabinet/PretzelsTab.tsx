import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, Gift, Lock, Send, Trophy } from 'lucide-react';
import type { ClubCabinet, ClubRequestType } from '@/api/clubApi';
import { CARD, DARK_CARD, KICKER, formatBerlin } from './styles';
import { SectionTitle } from './ui';

type Props = {
  cabinet: ClubCabinet;
  onRequest: (type: ClubRequestType, item: string) => Promise<number>;
  share: (url: string, text: string) => void;
};

/**
 * Брецелі 🥨: баланс, історія, запроси друга, рейтинг тижня, подарунки за продовження
 * (12 карток) і магазин. Обмін і подарунки йдуть заявкою, Аня підтверджує в боті.
 */
const PretzelsTab: React.FC<Props> = ({ cabinet, onRequest, share }) => {
  const { t, i18n } = useTranslation();
  const locale = i18n.language ?? 'uk';
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  /** Копіюємо посилання завжди: у Telegram на Mac вікно «Поділитися» відкривається не скрізь. */
  const copyInvite = async () => {
    const message = `${t('clubCab.pretzels.inviteMessage')}\n${cabinet.referral_link}`;
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const pending = cabinet.requests.filter((r) => r.status === 'pending');
  const reserved = pending.filter((r) => r.type === 'shop').reduce((sum, r) => sum + r.cost, 0);
  const available = cabinet.pretzels - reserved;

  const ask = async (type: ClubRequestType, item: string) => {
    setBusy(`${type}:${item}`);
    setNotice(null);
    try {
      const number = await onRequest(type, item);
      setNotice(t('clubCab.pretzels.requested', { n: number }));
    } catch (error) {
      const status = (error as { response?: { status?: number } })?.response?.status;
      setNotice(t(status === 409 ? 'clubCab.pretzels.monthLimit' : 'clubCab.errors.generic'));
    } finally {
      setBusy(null);
    }
  };

  const howList = t('clubCab.pretzels.howList', { returnObjects: true }) as string[];

  return (
    <div className="flex flex-col gap-6">
      <section className={`${DARK_CARD} relative overflow-hidden`}>
        <p className={KICKER}>{t('clubCab.pretzels.title')}</p>
        <p className="mt-1 font-[family-name:var(--font-heading)] text-5xl font-bold">
          {cabinet.pretzels} <span aria-hidden>🥨</span>
        </p>
        {pending.length ? (
          <div className="mt-3">
            <p className="text-xs font-semibold text-white/60">{t('clubCab.pretzels.pending')}</p>
            <ul className="mt-1 flex flex-col gap-1">
              {pending.map((r) => (
                <li key={r.number} className="flex justify-between gap-3 text-sm">
                  <span>
                    {t(`clubCab.pretzels.types.${r.type}`)}
                    {r.type === 'shop' ? `: ${t(`clubCab.pretzels.items.${r.item}`)}` : ''}
                  </span>
                  <span className="text-white/60">
                    {r.cost ? `${r.type === 'shop' ? '-' : '+'}${r.cost}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <details className="mt-3 text-sm text-white/80">
          <summary className="cursor-pointer font-semibold text-white">
            {t('clubCab.pretzels.how')}
          </summary>
          <ul className="mt-2 flex flex-col gap-1">
            {howList.map((line) => (
              <li key={line}>🥨 {line}</li>
            ))}
          </ul>
        </details>
      </section>

      {notice ? (
        <p role="status" className="rounded-2xl bg-[#f5ede8] px-4 py-3 text-sm font-semibold">
          {notice}
        </p>
      ) : null}

      {/* Запроси друга */}
      {cabinet.referral_link ? (
        <section className={CARD}>
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#f5ede8] text-[var(--color-accent-primary)]">
              <Gift size={22} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-base font-bold">{t('clubCab.pretzels.invite')}</p>
              <p className="text-xs text-black/55">{t('clubCab.pretzels.inviteText')}</p>
            </div>
          </div>
          <p className="mt-3 truncate rounded-2xl bg-[#f5ede8] px-3 py-2 text-xs font-semibold select-all">
            {cabinet.referral_link}
          </p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                void copyInvite();
                share(cabinet.referral_link!, t('clubCab.pretzels.inviteMessage'));
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--color-accent-primary)] px-3 py-2 text-sm font-semibold text-[var(--color-cod-gray-base)]"
            >
              <Send size={15} aria-hidden />
              {t('clubCab.pretzels.share')}
            </button>
            <button
              type="button"
              onClick={() => void copyInvite()}
              className="inline-flex items-center justify-center gap-1.5 rounded-full border border-black/15 px-3 py-2 text-sm font-semibold"
            >
              <Copy size={15} aria-hidden />
              {copied ? t('clubCab.pretzels.copied') : t('clubCab.pretzels.copy')}
            </button>
          </div>
        </section>
      ) : null}

      {/* Подарунки за продовження */}
      <section>
        <SectionTitle
          aside={
            <span className="text-sm font-semibold text-black/50">
              {cabinet.level}/{cabinet.levels.length}
            </span>
          }
        >
          {t('clubCab.pretzels.levelsTitle')}
        </SectionTitle>
        <ol className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none]">
          {cabinet.levels.map((level) => {
            const gift = level.secret
              ? null
              : t(`clubCab.levelGifts.${level.level}`, { defaultValue: '' });
            return (
              <li
                key={level.level}
                className={`w-[58%] shrink-0 snap-start rounded-3xl border p-4 ${
                  level.level === cabinet.level
                    ? 'border-[var(--color-accent-primary)] bg-white'
                    : level.open
                      ? 'border-black/10 bg-white'
                      : 'border-black/5 bg-white/60'
                }`}
              >
                <p className="text-xs font-bold text-black/45">{level.level}/12</p>
                <p className="mt-1 text-lg leading-tight font-bold">
                  {level.secret ? t('clubCab.levels.secret') : level.key}
                </p>
                {!level.secret ? (
                  <p className="text-xs text-black/50">{t(`clubCab.levels.${level.key}`)}</p>
                ) : null}
                <p className={`mt-2 min-h-[2.5rem] text-sm ${level.open ? '' : 'blur-[3px]'}`}>
                  {level.secret ? '🔒' : gift}
                </p>
                {level.open && !level.secret ? (
                  <button
                    type="button"
                    disabled={level.claimed || busy === `reward:${level.level}`}
                    onClick={() => void ask('reward', String(level.level))}
                    className="mt-2 w-full rounded-full bg-[var(--color-accent-primary)] px-3 py-2 text-sm font-semibold text-[var(--color-cod-gray-base)] disabled:bg-[#f5ede8] disabled:text-black/50"
                  >
                    {level.received
                      ? t('clubCab.pretzels.received')
                      : level.claimed
                        ? t('clubCab.pretzels.claimed')
                        : t('clubCab.pretzels.claim')}
                  </button>
                ) : (
                  <p className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-black/45">
                    <Lock size={12} aria-hidden />
                    {t('clubCab.pretzels.locked', { n: level.level })}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      {/* Магазин */}
      <section>
        <SectionTitle>{t('clubCab.pretzels.shop')}</SectionTitle>
        <p className="-mt-2 mb-3 px-1 text-sm text-black/55">{t('clubCab.pretzels.shopHint')}</p>
        <div className="grid grid-cols-2 gap-3">
          {cabinet.shop.map((item) => {
            const enough = available >= item.cost;
            return (
              <div key={item.key} className={`${CARD} flex flex-col`}>
                <p className="font-[family-name:var(--font-heading)] text-xl font-bold">
                  {item.cost.toLocaleString('uk-UA')} <span aria-hidden>🥨</span>
                </p>
                <p className="mt-1 flex-1 text-sm leading-snug">
                  {t(`clubCab.pretzels.items.${item.key}`)}
                </p>
                <button
                  type="button"
                  disabled={!enough || busy === `shop:${item.key}`}
                  onClick={() => void ask('shop', item.key)}
                  className="mt-3 rounded-full bg-[var(--color-accent-primary)] px-3 py-2 text-sm font-semibold text-[var(--color-cod-gray-base)] disabled:bg-[#f5ede8] disabled:text-black/50"
                >
                  {enough
                    ? t('clubCab.pretzels.exchange')
                    : t('clubCab.pretzels.notEnough', { n: item.cost - available })}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Рейтинг тижня */}
      <section>
        <SectionTitle>
          <span className="inline-flex items-center gap-2">
            <Trophy size={18} className="text-[var(--color-accent-primary)]" aria-hidden />
            {t('clubCab.pretzels.rating')}
          </span>
        </SectionTitle>
        <div className={CARD}>
          {cabinet.rating.length ? (
            <ol className="flex flex-col gap-1">
              {cabinet.rating.map((row) => (
                <li
                  key={row.place}
                  className={`flex items-center gap-3 rounded-2xl px-2 py-1.5 ${row.me ? 'bg-[#f5ede8]' : ''}`}
                >
                  <span className="w-6 text-center text-sm font-bold text-black/45">
                    {row.place}
                  </span>
                  <span className="flex-1 text-sm font-semibold">
                    {row.name ?? t('clubCab.pretzels.anonymous')}
                  </span>
                  <span className="text-sm font-bold">{row.pretzels} 🥨</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-black/55">{t('clubCab.pretzels.ratingEmpty')}</p>
          )}
        </div>
      </section>

      {/* Історія */}
      <section>
        <SectionTitle>{t('clubCab.pretzels.history')}</SectionTitle>
        <div className={CARD}>
          {cabinet.history.length ? (
            <ul className="flex flex-col divide-y divide-black/5">
              {cabinet.history.map((row, index) => (
                <li key={`${row.at}-${index}`} className="flex items-center gap-3 py-2">
                  <span className="flex-1 text-sm">{row.reason}</span>
                  <span className="text-xs text-black/45">
                    {formatBerlin(row.at, locale, { day: 'numeric', month: 'short' })}
                  </span>
                  <span
                    className={`w-14 text-right text-sm font-bold ${row.amount > 0 ? 'text-[var(--color-accent-primary)]' : ''}`}
                  >
                    {row.amount > 0 ? '+' : ''}
                    {row.amount}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-black/55">{t('clubCab.pretzels.historyEmpty')}</p>
          )}
        </div>
      </section>
    </div>
  );
};

export default PretzelsTab;
