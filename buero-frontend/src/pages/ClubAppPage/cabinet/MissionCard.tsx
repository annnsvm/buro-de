import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarClock, Check, Hourglass, Star } from 'lucide-react';
import type { ClubCabinet } from '@/api/clubApi';
import { BUTTON, CARD, KICKER, formatBerlin } from './styles';

type MissionProps = {
  mission: ClubCabinet['mission'];
  /** Завдання тижня з шляху: показуємо, поки Аня не задала свою місію в боті. */
  fallbackTask: string;
  onSend: (text: string) => Promise<void>;
};

/** Місія тижня: справа в реальній Німеччині, звіт у 1–2 речення, 🥨 після перевірки Ані. */
export const MissionCard: React.FC<MissionProps> = ({ mission, fallbackTask, onSend }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(false);

  const send = async () => {
    setSending(true);
    setError(false);
    try {
      await onSend(text.trim());
      setOpen(false);
    } catch {
      setError(true);
    } finally {
      setSending(false);
    }
  };

  const status = mission.status ?? (mission.sent ? 'pending' : 'none');

  return (
    <section className={`${CARD} relative overflow-hidden`}>
      <div className="flex items-center justify-between gap-3">
        <p className={`${KICKER} inline-flex items-center gap-1.5`}>
          <Star size={14} aria-hidden />
          {t('clubCab.mission.title')}
        </p>
        <span className="rounded-full bg-[#f5ede8] px-2.5 py-0.5 text-xs font-bold text-[var(--color-accent-primary)]">
          {t('clubCab.mission.reward', { reward: mission.reward })}
        </span>
      </div>
      <p className="mt-2 text-base leading-snug whitespace-pre-line">
        {mission.text ?? fallbackTask}
      </p>

      {status === 'done' ? (
        <p className="mt-3 inline-flex items-center gap-2 rounded-2xl bg-[#e6f4ea] px-3 py-2 text-sm font-semibold">
          <Check size={16} strokeWidth={3} className="text-[#2e7d4f]" aria-hidden />
          {t('clubCab.mission.done', { reward: mission.reward })}
        </p>
      ) : status === 'pending' ? (
        <p className="mt-3 inline-flex items-center gap-2 rounded-2xl bg-[#f5ede8] px-3 py-2 text-sm font-semibold">
          <Hourglass
            size={16}
            strokeWidth={2.5}
            className="shrink-0 text-[var(--color-accent-primary)]"
            aria-hidden
          />
          {t('clubCab.mission.sent', { reward: mission.reward })}
        </p>
      ) : open ? (
        <div className="mt-3">
          <label className="text-sm font-semibold" htmlFor="mission-report">
            {t('clubCab.mission.formTitle')}
          </label>
          <p className="mt-0.5 text-xs text-black/55">
            {t('clubCab.mission.formHint', { reward: mission.reward })}
          </p>
          <textarea
            id="mission-report"
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={600}
            rows={3}
            placeholder={t('clubCab.mission.placeholder')}
            className="mt-2 w-full rounded-2xl border border-black/15 bg-[#fffcfa] px-3 py-2 text-base outline-none focus:border-[var(--color-accent-primary)]"
          />
          {error ? (
            <p className="mt-1 text-sm text-red-600">{t('clubCab.errors.generic')}</p>
          ) : null}
          <button
            type="button"
            disabled={sending || text.trim().length < 3}
            onClick={() => void send()}
            className={`${BUTTON} mt-2`}
          >
            {t('clubCab.mission.send')}
          </button>
        </div>
      ) : (
        <>
          {status === 'rejected' ? (
            <p className="mt-3 rounded-2xl bg-[#fdecea] px-3 py-2 text-sm font-semibold">
              {t('clubCab.mission.rejected')}
            </p>
          ) : null}
          <button type="button" onClick={() => setOpen(true)} className={`${BUTTON} mt-3`}>
            {t(status === 'rejected' ? 'clubCab.mission.again' : 'clubCab.mission.doneButton')}
          </button>
        </>
      )}
    </section>
  );
};

/** Найближча зустріч у Zoom. Дату ставить Аня командою /zustrich у боті. */
export const MeetingCard: React.FC<{ at: string | null }> = ({ at }) => {
  const { t, i18n } = useTranslation();
  const locale = i18n.language ?? 'uk';
  return (
    <section className={`${CARD} flex items-center gap-3`}>
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#f5ede8] text-[var(--color-accent-primary)]">
        <CalendarClock size={22} aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="text-xs font-semibold text-black/50">{t('clubCab.meeting.title')}</p>
        <p className="text-base leading-tight font-bold">
          {at
            ? t('clubCab.meeting.when', {
                date: formatBerlin(at, locale, { weekday: 'long', day: 'numeric', month: 'long' }),
                time: formatBerlin(at, locale, { hour: '2-digit', minute: '2-digit' }),
              })
            : t('clubCab.meeting.default')}
        </p>
        <p className="mt-0.5 text-xs text-black/55">{t('clubCab.meeting.link')}</p>
      </div>
    </section>
  );
};
