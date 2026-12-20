import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { EmailSpamHint, Icon } from '@/components/ui';
import { ICON_NAMES } from '@/helpers/iconNames';
import Confetti from './Confetti';

type Props = {
  paidUntil: string | null;
  joinUrl: string | null;
  onClose: () => void;
};

const STEPS = ['step1', 'step2', 'step3'] as const;

/**
 * Перше, що людина бачить після оплати: конфеті, Бюрошка й одна дія - відкрити бота.
 * Закрите вікно лишає під собою звичайну сторінку з тією ж кнопкою.
 */
const WelcomeCelebration: React.FC<Props> = ({ paidUntil, joinUrl, onClose }) => {
  const { t } = useTranslation();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="club-celebration-title"
      className="fixed inset-0 z-[60] overflow-y-auto overscroll-contain bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <Confetti />
      {/* Обгортка min-h-full: якщо картка вища за екран (iPhone), вікно гортається, а верх не ховається */}
      <div className="flex min-h-full items-end justify-center px-4 pt-[7.5rem] pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:items-center sm:pt-40 sm:pb-10">
        <div
          className="club-pop-in relative w-full max-w-[28rem] rounded-[2rem] bg-[#fffcfa] px-5 pt-14 pb-6 text-[var(--color-cod-gray-base)] shadow-2xl sm:px-8 sm:pt-20 sm:pb-7"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Бюрошка сидить на краю картки й бовтає ногами */}
          <img
            src="/images/club/buroschka-sit.webp"
            alt=""
            width={399}
            height={600}
            className="club-mascot pointer-events-none absolute -top-[6.5rem] left-1/2 h-auto w-[6.5rem] -translate-x-1/2 sm:-top-[8.5rem] sm:w-[8.5rem]"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label={t('clubWelcome.close')}
            className="absolute top-4 right-4 flex h-9 w-9 items-center justify-center rounded-full text-black/50 transition-colors hover:bg-black/5 hover:text-black"
          >
            <X size={20} />
          </button>

          <p className="text-center text-sm font-bold tracking-[0.14em] text-[var(--color-accent-primary)] uppercase">
            Büro.de Klub
          </p>
          <h2
            id="club-celebration-title"
            className="mt-2 text-center font-[family-name:var(--font-heading)] text-[1.7rem] leading-[1.1] font-bold tracking-[-0.03em] sm:text-[1.9rem]"
          >
            {t('clubWelcome.celebrateTitle')}
          </h2>
          <p className="mt-3 text-center text-[1.05rem] leading-[1.5] text-black/70">
            {t('clubWelcome.celebrateText')}
          </p>
          {paidUntil ? (
            <p className="mx-auto mt-4 w-fit rounded-full bg-[#f5ede8] px-4 py-1.5 text-sm font-semibold">
              {t('clubWelcome.paidUntil', { date: paidUntil })}
            </p>
          ) : null}

          <ol className="mt-5 flex flex-col gap-2.5 sm:mt-6 sm:gap-3">
            {STEPS.map((key, i) => (
              <li key={key} className="flex items-start gap-3 text-[0.98rem] leading-[1.4]">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--color-accent-primary)] text-sm font-bold text-white">
                  {i + 1}
                </span>
                <span className="pt-0.5">{t(`clubWelcome.${key}`)}</span>
              </li>
            ))}
          </ol>

          {joinUrl ? (
            <a
              href={joinUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-6 flex w-full items-center justify-center gap-2 rounded-full bg-[var(--color-accent-primary)] px-6 py-4 text-base font-semibold text-white shadow-[0_10px_30px_-10px_rgba(231,110,80,0.8)] transition-transform hover:scale-[1.02]"
            >
              <Icon name={ICON_NAMES.TELEGRAM} size={20} className="shrink-0" />
              {t('clubWelcome.join')}
            </a>
          ) : (
            <p className="mt-6 text-center text-sm text-black/70">{t('clubWelcome.linkByEmail')}</p>
          )}
          <p className="mt-3 text-center text-sm text-black/50">{t('clubWelcome.emailCopy')}</p>
          <EmailSpamHint tone="light" className="mt-3" />
        </div>
      </div>
    </div>
  );
};

export default WelcomeCelebration;
