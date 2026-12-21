import React from 'react';
import { useTranslation } from 'react-i18next';
import { Star } from 'lucide-react';
import type { ClubCabinet } from '@/api/clubApi';
import { CARD, KICKER } from './styles';
import { Bar, SectionTitle } from './ui';

/**
 * «Драбина сміливості»: шість ступенів від «Слухача» до «Сцени» і окремо ⭐ місія.
 * Поточна ступінь підсвічена. Ступені відмічає Аня (/drabyna у боті).
 */
export const Ladder: React.FC<{ step: number; rewards: number[]; missionReward: number }> = ({
  step,
  rewards,
  missionReward,
}) => {
  const { t } = useTranslation();
  const names = t('clubCab.season.ladder', { returnObjects: true }) as string[];
  const what = t('clubCab.season.ladderWhat', { returnObjects: true }) as string[];
  return (
    <section>
      <SectionTitle>{t('clubCab.season.ladderTitle')}</SectionTitle>
      <div className={CARD}>
        <p className="mb-3 text-sm text-black/60">{t('clubCab.season.ladderHint')}</p>
        <ol className="flex flex-col-reverse gap-1.5">
          {names.map((name, index) => {
            const reached = index <= step;
            const current = index === step;
            return (
              <li
                key={name}
                className={`flex items-center gap-3 rounded-2xl px-3 py-2 ${
                  current
                    ? 'bg-[var(--color-cod-gray-base)] text-white'
                    : reached
                      ? 'bg-[#f5ede8]'
                      : 'bg-[#fffcfa] text-black/45'
                }`}
                style={{ marginLeft: `${(names.length - 1 - index) * 6}px` }}
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                    reached ? 'bg-[var(--color-accent-primary)] text-white' : 'bg-black/10'
                  }`}
                >
                  {index}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold">{name}</span>
                  <span className={`block text-xs ${current ? 'text-white/70' : 'text-black/50'}`}>
                    {what[index]}
                  </span>
                </span>
                {current ? (
                  <span className="rounded-full bg-[var(--color-accent-primary)] px-2 py-0.5 text-[11px] font-bold text-[var(--color-cod-gray-base)]">
                    {t('clubCab.season.you')}
                  </span>
                ) : (
                  <span className="text-xs font-semibold">🥨 {rewards[index]}</span>
                )}
              </li>
            );
          })}
        </ol>
        <p className="mt-2 flex items-center gap-2 rounded-2xl border border-dashed border-[var(--color-accent-primary)]/50 px-3 py-2 text-sm">
          <Star size={16} className="text-[var(--color-accent-primary)]" aria-hidden />
          <span className="flex-1 font-semibold">{t('clubCab.season.missionStar')}</span>
          <span className="text-xs font-semibold">🥨 {missionReward}</span>
        </p>
      </div>
    </section>
  );
};

/** «Прохідний бал сезону»: три шкали, усі повні = наступний місяць 0 €. */
export const SeasonPass: React.FC<{ pass: ClubCabinet['season']['pass'] }> = ({ pass }) => {
  const { t } = useTranslation();
  const rows = [
    { key: 'zoom', label: t('clubCab.season.passZoom') },
    { key: 'mission', label: t('clubCab.season.passMission') },
    { key: 'voice', label: t('clubCab.season.passVoice') },
  ] as const;
  const complete = rows.every((row) => pass[row.key].done >= pass[row.key].need);
  return (
    <section className={CARD}>
      <p className={KICKER}>{t('clubCab.season.passTitle')}</p>
      <p className="mt-1 text-sm text-black/60">
        {complete ? t('clubCab.season.passDone') : t('clubCab.season.passHint')}
      </p>
      <div className="mt-3 flex flex-col gap-3">
        {rows.map((row) => (
          <div key={row.key}>
            <div className="mb-1 flex justify-between text-sm">
              <span className="font-semibold">{row.label}</span>
              <span className="text-black/55">
                {t('clubCab.season.counter', {
                  done: Math.min(pass[row.key].done, pass[row.key].need),
                  total: pass[row.key].need,
                })}
              </span>
            </div>
            <Bar value={pass[row.key].done} max={pass[row.key].need} label={row.label} />
          </div>
        ))}
      </div>
    </section>
  );
};
