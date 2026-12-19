import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, CalendarDays, Gift, GraduationCap, Lock } from 'lucide-react';
import { clubApi, type ClubAppProfile } from '@/api/clubApi';
import { getCoursePath } from '@/helpers/routes';
import {
  CLUB_BONUSES,
  CLUB_COURSE_A1_ID,
  CLUB_COURSE_A21_ID,
  CLUB_MEETINGS_DAY_KEY,
  CLUB_PATH_WEEKS,
} from '@/helpers/clubPath';

/** Мінімум того, що нам треба від Telegram.WebApp. */
type TelegramWebApp = {
  initData: string;
  ready: () => void;
  expand: () => void;
  openLink: (url: string) => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
};

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

const TELEGRAM_SCRIPT = 'https://telegram.org/js/telegram-web-app.js';
const SITE = 'https://www.buro-de.com';
const DONE_KEY = 'club_app_done_weeks';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** За скільки днів до кінця показувати кнопку «Продовжити» головною. */
const RENEW_SOON_DAYS = 14;

const loadTelegram = (): Promise<TelegramWebApp | null> =>
  new Promise((resolve) => {
    if (window.Telegram?.WebApp) return resolve(window.Telegram.WebApp);
    const script = document.createElement('script');
    script.src = TELEGRAM_SCRIPT;
    script.async = true;
    script.onload = () => resolve(window.Telegram?.WebApp ?? null);
    script.onerror = () => resolve(null);
    document.head.appendChild(script);
  });

const formatBerlinDate = (iso: string, locale: string) =>
  new Intl.DateTimeFormat(locale.startsWith('uk') ? 'uk-UA' : 'en-GB', {
    timeZone: 'Europe/Berlin',
    day: 'numeric',
    month: 'long',
  }).format(new Date(iso));

const readDone = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(DONE_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
};

/**
 * Особистий кабінет клубу - Telegram Mini App.
 *
 * Відкривається кнопкою «Кабінет» у боті. Людину впізнає сервер за підписаним initData,
 * тож логіна немає. Усе, що веде далі (уроки, продовження), відкриваємо через
 * WebApp.openLink: у браузері, а не всередині Telegram, щоб там працював вхід на платформу.
 */
const ClubAppPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const locale = i18n.language ?? 'uk';
  const [webApp, setWebApp] = useState<TelegramWebApp | null>(null);
  const [profile, setProfile] = useState<ClubAppProfile | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'outside' | 'error'>('loading');
  const [done, setDone] = useState<string[]>(readDone);
  /** Час відкриття кабінету: тижні й дні рахуємо від нього, а не на кожен рендер. */
  const [now] = useState(() => Date.now());

  useEffect(() => {
    let cancelled = false;
    void loadTelegram().then(async (app) => {
      if (cancelled) return;
      if (!app?.initData) {
        setState('outside');
        return;
      }
      app.ready();
      app.expand();
      app.setHeaderColor?.('#0a0a0a');
      app.setBackgroundColor?.('#0a0a0a');
      setWebApp(app);
      try {
        const result = await clubApi.getAppProfile(app.initData);
        if (!cancelled) {
          setProfile(result);
          setState('ready');
        }
      } catch {
        if (!cancelled) setState('error');
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const open = (url: string) => {
    const absolute = url.startsWith('http') ? url : `${SITE}${url}`;
    if (webApp) webApp.openLink(absolute);
    else window.open(absolute, '_blank', 'noopener');
  };

  const currentWeek = useMemo(() => {
    if (!profile?.member_since) return 1;
    const passed = Math.floor((now - new Date(profile.member_since).getTime()) / WEEK_MS);
    return Math.min(CLUB_PATH_WEEKS.length, Math.max(1, passed + 1));
  }, [profile, now]);

  const daysLeft = profile?.paid_until
    ? Math.ceil((new Date(profile.paid_until).getTime() - now) / (24 * 60 * 60 * 1000))
    : null;

  const toggleDone = (key: string) => {
    const next = done.includes(key) ? done.filter((k) => k !== key) : [...done, key];
    setDone(next);
    try {
      localStorage.setItem(DONE_KEY, JSON.stringify(next));
    } catch {
      void 0;
    }
  };

  const card = 'rounded-3xl border border-white/10 bg-[#151515] p-5';
  const button =
    'inline-flex w-full items-center justify-center rounded-full bg-[var(--color-accent-primary)] px-5 py-3 text-base font-semibold text-[var(--color-cod-gray-base)]';

  if (state !== 'ready' || !profile) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[var(--color-cod-gray-base)] px-6 text-center text-white">
        <img
          src="/images/club/buroschka-sit.webp"
          alt=""
          width={160}
          height={160}
          className="h-40 w-40 object-contain"
        />
        <p className="max-w-xs text-base text-white/80">
          {state === 'loading' ? t('clubApp.loading') : null}
          {state === 'outside' ? t('clubApp.outside') : null}
          {state === 'error' ? t('clubApp.error') : null}
        </p>
      </main>
    );
  }

  if (profile.status === 'unknown') {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-5 bg-[var(--color-cod-gray-base)] px-6 text-center text-white">
        <img
          src="/images/club/buroschka-sit.webp"
          alt=""
          width={160}
          height={160}
          className="h-40 w-40 object-contain"
        />
        <h1 className="text-2xl font-bold">{t('clubApp.unknownTitle')}</h1>
        <p className="max-w-xs text-white/75">{t('clubApp.unknownText')}</p>
        <button type="button" className={button} onClick={() => open(profile.club_url)}>
          {t('clubApp.join')}
        </button>
      </main>
    );
  }

  const expired = profile.status === 'expired';
  const renewSoon = expired || (daysLeft !== null && daysLeft <= RENEW_SOON_DAYS);

  return (
    <main className="min-h-screen bg-[var(--color-cod-gray-base)] px-4 pt-4 pb-10 text-white">
      <div className="mx-auto flex max-w-md flex-col gap-4">
        {/* Статус */}
        <section className={`${card} relative overflow-hidden`}>
          <img
            src="/images/club/buroschka-lean.webp"
            alt=""
            width={480}
            height={474}
            className="pointer-events-none absolute -right-3 -bottom-6 h-32 w-32 object-contain opacity-95"
          />
          <p className="text-xs font-bold tracking-[0.14em] text-[var(--color-accent-primary)] uppercase">
            Büro.de Klub
          </p>
          <h1 className="mt-2 pr-24 text-2xl leading-tight font-bold">
            {profile.first_name
              ? t('clubApp.hello', { name: profile.first_name })
              : t('clubApp.helloNoName')}
          </h1>
          <p className="mt-2 pr-24 text-sm text-white/75">
            {expired
              ? t('clubApp.expired')
              : profile.paid_until
                ? t('clubApp.until', { date: formatBerlinDate(profile.paid_until, locale) })
                : null}
          </p>
          {profile.founder ? (
            <span className="mt-3 inline-flex rounded-full bg-[var(--color-accent-primary)]/20 px-3 py-1 text-xs font-semibold text-[var(--color-accent-primary)]">
              {t('clubApp.founder')}
            </span>
          ) : null}
          {renewSoon ? (
            <button
              type="button"
              className={`${button} relative mt-4`}
              onClick={() => open(profile.renew_url)}
            >
              {t('clubApp.renew')}
            </button>
          ) : null}
        </section>

        {/* Шлях на 30 днів */}
        <section className={card}>
          <h2 className="text-lg font-bold">{t('clubApp.pathTitle')}</h2>
          <p className="mt-1 text-sm text-white/60">{t('clubApp.pathHint')}</p>
          <ol className="mt-4 flex flex-col gap-3">
            {CLUB_PATH_WEEKS.map((week, index) => {
              const number = index + 1;
              const locked = number > currentWeek;
              const isDone = done.includes(week.key);
              return (
                <li
                  key={week.key}
                  className={`rounded-2xl border p-4 ${
                    number === currentWeek
                      ? 'border-[var(--color-accent-primary)] bg-white/[0.05]'
                      : 'border-white/10'
                  } ${locked ? 'opacity-50' : ''}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-white/55 uppercase">
                        {t('clubApp.week', { number })}
                      </p>
                      <p className="font-semibold">{t(`clubApp.${week.key}.title`)}</p>
                    </div>
                    {locked ? (
                      <Lock
                        size={18}
                        className="mt-1 shrink-0 text-white/50"
                        aria-label={t('clubApp.locked')}
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => toggleDone(week.key)}
                        aria-pressed={isDone}
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold ${
                          isDone
                            ? 'border-[var(--color-accent-primary)] bg-[var(--color-accent-primary)] text-[var(--color-cod-gray-base)]'
                            : 'border-white/30 text-white/80'
                        }`}
                      >
                        {isDone ? <Check size={14} strokeWidth={3} aria-hidden /> : null}
                        {t(isDone ? 'clubApp.done' : 'clubApp.markDone')}
                      </button>
                    )}
                  </div>
                  {locked ? null : (
                    <>
                      <p className="mt-2 text-sm text-white/80">{t(`clubApp.${week.key}.task`)}</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {week.lessons.map((lesson) => (
                          <button
                            key={lesson.label}
                            type="button"
                            onClick={() => open(getCoursePath(lesson.courseId))}
                            className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3 py-1.5 text-xs font-semibold text-white/90"
                          >
                            <GraduationCap size={14} aria-hidden />
                            {lesson.label}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ol>
        </section>

        {/* Зустрічі */}
        <section className={`${card} flex items-start gap-3`}>
          <CalendarDays
            size={22}
            className="mt-0.5 shrink-0 text-[var(--color-accent-primary)]"
            aria-hidden
          />
          <div>
            <h2 className="font-bold">{t('clubApp.meetingsTitle')}</h2>
            <p className="mt-1 text-sm text-white/75">{t(`clubApp.${CLUB_MEETINGS_DAY_KEY}`)}</p>
          </div>
        </section>

        {/* Бонуси */}
        <section className={card}>
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <Gift size={20} className="text-[var(--color-accent-primary)]" aria-hidden />
            {t('clubApp.bonusesTitle')}
          </h2>
          <ul className="mt-3 flex flex-col gap-2">
            {CLUB_BONUSES.map((bonus) => (
              <li key={bonus.key} className="flex items-center justify-between gap-3 text-sm">
                <span className="text-white/85">{t(`clubApp.${bonus.key}`)}</span>
                {bonus.url ? (
                  <button
                    type="button"
                    onClick={() => open(bonus.url!)}
                    className="shrink-0 font-semibold text-[var(--color-accent-primary)]"
                  >
                    {t('clubApp.openBonus')}
                  </button>
                ) : (
                  <span className="shrink-0 text-white/45">{t('clubApp.soon')}</span>
                )}
              </li>
            ))}
            {profile.half_lesson_gift ? (
              <li className="text-sm text-white/85">{t('clubApp.halfGift')}</li>
            ) : null}
          </ul>
        </section>

        {/* Курси */}
        <section className={card}>
          <h2 className="text-lg font-bold">{t('clubApp.coursesTitle')}</h2>
          <p className="mt-1 text-sm text-white/65">{t('clubApp.coursesHint')}</p>
          <div className="mt-3 flex flex-col gap-2">
            <button
              type="button"
              className={button}
              onClick={() => open(getCoursePath(CLUB_COURSE_A1_ID))}
            >
              {t('clubApp.courseA1')}
            </button>
            <button
              type="button"
              className="inline-flex w-full items-center justify-center rounded-full border border-white/30 px-5 py-3 text-base font-semibold"
              onClick={() => open(getCoursePath(CLUB_COURSE_A21_ID))}
            >
              {t('clubApp.courseA21')}
            </button>
            <button
              type="button"
              className="mt-1 text-sm text-white/70 underline underline-offset-4"
              onClick={() => open('/courses')}
            >
              {t('clubApp.privateLesson')}
            </button>
          </div>
        </section>
      </div>
    </main>
  );
};

export default ClubAppPage;
