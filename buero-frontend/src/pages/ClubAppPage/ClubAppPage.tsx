import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  Check,
  FolderOpen,
  GraduationCap,
  House,
  Lock,
  PlayCircle,
  Route,
  Users,
  X,
} from 'lucide-react';
import {
  clubApi,
  type ClubAppProfile,
  type ClubCabinet,
  type ClubCabinetProfile,
  type ClubRequestType,
} from '@/api/clubApi';
import type { ClubRouteAnswers } from '@/helpers/clubRoute';
import RouteTest from './cabinet/RouteTest';
import { MeetingCard, MissionCard } from './cabinet/MissionCard';
import { Ladder, SeasonPass } from './cabinet/SeasonExtras';
import PeopleTab from './cabinet/PeopleTab';
import PretzelsTab from './cabinet/PretzelsTab';
import { SectionTitle } from './cabinet/ui';
import { getCoursePath } from '@/helpers/routes';
import {
  CLUB_BONUSES,
  CLUB_COURSE_A1_ID,
  CLUB_COURSE_A21_ID,
  CLUB_MEETINGS_DAY_KEY,
  CLUB_PATH_WEEKS,
  getClubLessonPath,
} from '@/helpers/clubPath';

/** Мінімум того, що нам треба від Telegram.WebApp. */
type TelegramWebApp = {
  initData: string;
  /** start_param - вкладка з посилання бота t.me/<бот>?startapp=people. */
  initDataUnsafe?: { start_param?: string };
  ready: () => void;
  expand: () => void;
  openLink: (url: string) => void;
  openTelegramLink?: (url: string) => void;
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
const TAB_KEY = 'club_app_tab';
const TABS = ['home', 'season', 'people', 'library', 'pretzels'] as const;
type Tab = (typeof TABS)[number];
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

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
  /** Відкрита шторка: тиждень (week1…) або плитка бібліотеки. */
  const [sheet, setSheet] = useState<string | null>(null);
  /** Остання ссилка, яку людина відкривала: запасний варіант, якщо Telegram її не відкрив. */
  const [linkHelp, setLinkHelp] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  /** Кабінет v3: брецелі, рівні, місія. Якщо сервер ще старий, лишаються старі розділи. */
  const [cabinet, setCabinet] = useState<ClubCabinet | null>(null);
  const [tab, setTab] = useState<Tab>(() => {
    const saved = sessionStorage.getItem(TAB_KEY) as Tab | null;
    return saved && TABS.includes(saved) ? saved : 'home';
  });

  const chooseTab = (next: Tab) => {
    setTab(next);
    sessionStorage.setItem(TAB_KEY, next);
    window.scrollTo({ top: 0 });
  };

  const reloadCabinet = useCallback(async () => {
    if (!webApp?.initData) return;
    try {
      setCabinet(await clubApi.getCabinet(webApp.initData));
    } catch {
      void 0;
    }
  }, [webApp]);

  /** Кабінет відкритий у фоні, поки Аня перевіряє місію: повернулись - підтягуємо свіже. */
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void reloadCabinet();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [reloadCabinet]);

  const loadDirectory = useCallback(
    () => (webApp?.initData ? clubApi.directory(webApp.initData) : Promise.resolve([])),
    [webApp],
  );

  useEffect(() => {
    if (!sheet) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSheet(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheet]);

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
      app.setHeaderColor?.('#fffcfa');
      app.setBackgroundColor?.('#fffcfa');
      setWebApp(app);
      try {
        const result = await clubApi.getAppProfile(app.initData);
        /** Кабінет v3 вантажимо разом: якщо сервер ще старий, лишаються старі розділи. */
        const extra =
          result.status === 'unknown'
            ? null
            : await clubApi.getCabinet(app.initData).catch(() => null);
        if (!cancelled) {
          setProfile(result);
          setCabinet(extra);
          const linked = app.initDataUnsafe?.start_param as Tab | undefined;
          if (extra && linked && TABS.includes(linked)) setTab(linked);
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

  /**
   * Telegram відкриває посилання не в усіх застосунках однаково, а буває й мовчки ігнорує.
   * Тому після натискання ще кілька секунд показуємо плашку «Відкрити тут»: звичайний
   * перехід усередині кабінету, який працює завжди.
   */
  const open = (url: string) => {
    const absolute = url.startsWith('http') ? url : `${SITE}${url}`;
    /**
     * Наш сайт відкриваємо просто тут, у кабінеті: у Telegram openLink для нього мовчки не
     * спрацьовує, а звичайний перехід працює завжди. Чужі сайти (Cal.com, Zoom) - як раніше.
     */
    if (webApp && /^https:\/\/(www\.)?buro-de\.com\//.test(absolute)) {
      window.location.assign(absolute.replace('://www.', '://'));
      return;
    }
    setLinkHelp(absolute);
    setLinkCopied(false);
    try {
      if (webApp) webApp.openLink(absolute);
      else window.open(absolute, '_blank', 'noopener');
    } catch {
      void 0;
    }
  };

  /** Посилання t.me відкриваємо всередині Telegram, а не в браузері. */
  const openTelegram = (url: string) => {
    if (!webApp?.openTelegramLink) {
      open(url);
      return;
    }
    setLinkHelp(url);
    setLinkCopied(false);
    try {
      webApp.openTelegramLink(url);
    } catch {
      void 0;
    }
  };

  useEffect(() => {
    if (!linkHelp) return;
    const timer = window.setTimeout(() => setLinkHelp(null), 12000);
    /** Посилання відкрилось і Telegram сховав кабінет: плашка вже не потрібна. */
    const onHidden = () => {
      if (document.visibilityState === 'hidden') setLinkHelp(null);
    };
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onHidden);
    };
  }, [linkHelp]);

  const copyLink = async () => {
    if (!linkHelp) return;
    try {
      await navigator.clipboard.writeText(linkHelp);
      setLinkCopied(true);
    } catch {
      setLinkCopied(false);
    }
  };

  const share = (url: string, text: string) =>
    openTelegram(
      `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`,
    );

  const initData = webApp?.initData ?? '';
  const saveRoute = async (answers: ClubRouteAnswers) => {
    await clubApi.saveRoute(initData, answers);
    await reloadCabinet();
  };
  const saveProfile = async (next: ClubCabinetProfile) => {
    await clubApi.saveProfile(initData, next);
    await reloadCabinet();
  };
  const sendRequest = async (type: ClubRequestType, item?: string, text?: string) => {
    const result = await clubApi.request(initData, { type, item, text });
    await reloadCabinet();
    return result.number;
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
    'inline-flex w-full items-center justify-center gap-2 rounded-full bg-[var(--color-accent-primary)] px-5 py-3 text-base font-semibold text-[var(--color-cod-gray-base)]';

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
        <button type="button" className={button} onClick={() => open('/club')}>
          {t('clubApp.join')}
        </button>
      </main>
    );
  }

  const expired = profile.status === 'expired';
  const periodMs =
    profile.paid_until && profile.period_start
      ? new Date(profile.paid_until).getTime() - new Date(profile.period_start).getTime()
      : 30 * 24 * 60 * 60 * 1000;
  const leftShare = profile.paid_until
    ? Math.min(1, Math.max(0, (new Date(profile.paid_until).getTime() - now) / periodMs))
    : 0;
  const memberSince = profile.member_since ? new Date(profile.member_since).getTime() : now;
  const daysUntilWeek = (number: number) =>
    Math.max(1, Math.ceil((memberSince + (number - 1) * WEEK_MS - now) / (24 * 60 * 60 * 1000)));
  const doneCount = CLUB_PATH_WEEKS.filter((week) => done.includes(week.key)).length;
  const current = CLUB_PATH_WEEKS[currentWeek - 1];
  const sheetWeekIndex = CLUB_PATH_WEEKS.findIndex((week) => week.key === sheet);
  const sheetWeek = sheetWeekIndex >= 0 ? CLUB_PATH_WEEKS[sheetWeekIndex] : null;

  const tiles = [
    {
      key: 'meetings',
      title: t('clubApp.tileMeetings'),
      hint: t('clubApp.tileMeetingsHint'),
      image: '/images/club/app/tile-meetings.webp',
      scene: '/images/club/app/meetings.webp',
      tone: 'from-[#ffd9c9] to-[#ffeee6]',
    },
    {
      key: 'bonuses',
      title: t('clubApp.tileBonuses'),
      hint: t('clubApp.tileBonusesHint'),
      image: '/images/club/app/tile-bonuses.webp',
      scene: '/images/club/app/bonuses.webp',
      tone: 'from-[#d7efe4] to-[#f0faf5]',
    },
    {
      key: 'courses',
      title: t('clubApp.tileCourses'),
      hint: t('clubApp.tileCoursesHint'),
      image: '/images/club/app/tile-courses.webp',
      scene: '/images/club/app/courses.webp',
      tone: 'from-[#fde7c2] to-[#fff6e6]',
    },
    {
      key: 'lesson',
      title: t('clubApp.tileLesson'),
      hint: t('clubApp.tileLessonHint'),
      image: '/images/club/app/tile-lesson.webp',
      scene: '/images/club/app/lesson.webp',
      tone: 'from-[#e3e0fb] to-[#f5f3ff]',
    },
  ];

  const sheetTile = tiles.find((tile) => tile.key === sheet) ?? null;

  /** badge - короткий значок курсу (A1), без крапок-роздільників у тексті. */
  const lessonButtons = (
    lessons: { key: string; badge?: string; title: string; url: string }[],
  ) => (
    <div className="flex flex-col gap-2">
      {lessons.map((lesson) => (
        <button
          key={lesson.key}
          type="button"
          onClick={() => open(lesson.url)}
          className="flex items-center gap-3 rounded-2xl border border-black/10 bg-white px-4 py-3 text-left text-sm font-semibold text-[var(--color-cod-gray-base)]"
        >
          {lesson.badge ? (
            <span className="flex h-8 min-w-8 shrink-0 items-center justify-center rounded-full bg-[#f5ede8] px-2 text-xs font-bold text-[var(--color-accent-primary)]">
              {lesson.badge}
            </span>
          ) : (
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#f5ede8] text-[var(--color-accent-primary)]">
              <GraduationCap size={16} aria-hidden />
            </span>
          )}
          <span className="flex-1">{lesson.title}</span>
          <ArrowRight size={16} className="text-black/40" aria-hidden />
        </button>
      ))}
    </div>
  );

  return (
    <main
      className="relative min-h-screen overflow-hidden bg-[#fffcfa] pb-28 text-[var(--color-cod-gray-base)]"
      style={{
        backgroundImage:
          'linear-gradient(rgba(10,10,10,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(10,10,10,0.05) 1px, transparent 1px)',
        backgroundSize: '28px 28px',
      }}
    >
      {/* Розмиті плями, як в Instagram Büro.de */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -top-16 -left-20 h-64 w-64 rounded-full bg-[#e76e50]/30 blur-3xl" />
        <div className="absolute top-[38%] -right-24 h-72 w-72 rounded-full bg-[#ffc9a8]/50 blur-3xl" />
        <div className="absolute bottom-10 -left-16 h-64 w-64 rounded-full bg-[#b9e6d3]/50 blur-3xl" />
      </div>

      <div className="relative mx-auto flex max-w-md flex-col gap-6 px-4 pt-4">
        {tab === 'home' ? (
          <>
            {/* Статус */}
            <section
              className={`${card} relative overflow-hidden text-white shadow-[0_18px_40px_-20px_rgba(10,10,10,0.6)]`}
            >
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
              <div className="mt-2 flex flex-wrap gap-1.5 pr-24">
                {cabinet ? (
                  <>
                    <span className="inline-flex rounded-full bg-white px-3 py-1 text-xs font-bold text-[var(--color-cod-gray-base)]">
                      {cabinet.level_key}
                    </span>
                    <span className="inline-flex rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-white/80">
                      {t('clubCab.levelOf', { level: cabinet.level })}
                    </span>
                    <button
                      type="button"
                      onClick={() => chooseTab('pretzels')}
                      className="inline-flex rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-white"
                    >
                      {cabinet.pretzels} 🥨
                    </button>
                  </>
                ) : null}
                {profile.founder ? (
                  <span className="inline-flex rounded-full bg-[var(--color-accent-primary)]/20 px-3 py-1 text-xs font-semibold text-[var(--color-accent-primary)]">
                    {t('clubApp.founder')}
                  </span>
                ) : null}
              </div>

              {/* Скільки лишилось до кінця доступу */}
              <div className="relative mt-4">
                {expired ? (
                  <p className="pr-24 text-sm text-white/75">{t('clubApp.expired')}</p>
                ) : daysLeft !== null ? (
                  <>
                    <div className="flex items-baseline justify-between gap-3 pr-24">
                      <p className="text-base font-bold">
                        {daysLeft <= 0
                          ? t('clubApp.lastDay')
                          : t('clubApp.daysLeft', { count: daysLeft })}
                      </p>
                    </div>
                    <div
                      className="mt-2 h-2.5 w-[calc(100%-6rem)] overflow-hidden rounded-full bg-white/10"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(leftShare * 100)}
                    >
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[var(--color-accent-primary)] to-[#ffb08f]"
                        style={{ width: `${Math.max(4, leftShare * 100)}%` }}
                      />
                    </div>
                    <p className="mt-1.5 pr-24 text-xs text-white/55">
                      {profile.paid_until
                        ? t('clubApp.untilShort', {
                            date: formatBerlinDate(profile.paid_until, locale),
                          })
                        : null}
                    </p>
                  </>
                ) : null}
              </div>
            </section>

            {cabinet ? (
              <>
                <RouteTest answers={cabinet.route_answers} onSave={saveRoute} open={open} />
                {!expired ? (
                  <MissionCard
                    mission={cabinet.mission}
                    fallbackTask={t(`clubApp.${current.key}.task`)}
                    onSend={async (text) => {
                      await sendRequest('mission', undefined, text);
                    }}
                  />
                ) : null}
                <MeetingCard at={cabinet.next_meeting_at} />
              </>
            ) : null}
          </>
        ) : null}

        {tab === 'season' || (!cabinet && tab === 'home') ? (
          <>
            {/* Шлях: поточний тиждень великою карткою */}
            <section>
              {cabinet ? (
                <div className="mb-4 rounded-3xl bg-[var(--color-cod-gray-base)] p-5 text-white">
                  <p className="text-xs font-bold tracking-[0.14em] text-[var(--color-accent-primary)] uppercase">
                    Büro.de Klub
                  </p>
                  <h1 className="mt-1 font-[family-name:var(--font-heading)] text-2xl leading-tight font-bold">
                    {t('clubCab.season.title', { n: cabinet.season.number })}
                  </h1>
                  <div className="mt-3 flex items-center justify-between gap-3 text-sm">
                    <span className="text-white/75">
                      {cabinet.season.week === 0
                        ? t('clubCab.season.notStarted')
                        : cabinet.season.week > 4
                          ? t('clubCab.season.finale')
                          : t('clubCab.season.weekOf', { week: cabinet.season.week })}
                    </span>
                    <span className="rounded-full bg-white/10 px-3 py-1 font-bold">
                      {t('clubCab.season.counter', { done: doneCount, total: 5 })}
                    </span>
                  </div>
                  <div className="mt-2 flex gap-1.5" aria-hidden>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <span
                        key={n}
                        className={`h-1.5 flex-1 rounded-full ${n <= doneCount ? 'bg-[var(--color-accent-primary)]' : 'bg-white/15'}`}
                      />
                    ))}
                  </div>
                </div>
              ) : (
                <SectionTitle>{t('clubApp.pathTitle')}</SectionTitle>
              )}
              <button
                type="button"
                onClick={() => setSheet(current.key)}
                className="group block w-full overflow-hidden rounded-[28px] border border-black/10 bg-white text-left shadow-[0_20px_40px_-24px_rgba(231,110,80,0.7)]"
              >
                <div className="relative aspect-video">
                  <img
                    src={current.image}
                    alt=""
                    width={960}
                    height={540}
                    className="h-full w-full object-cover"
                  />
                  <span className="absolute top-3 left-3 rounded-full bg-[var(--color-cod-gray-base)] px-3 py-1 text-[11px] font-bold tracking-[0.08em] text-white uppercase">
                    {t('clubApp.nowWeek', { number: currentWeek })}
                  </span>
                  <span className="absolute right-3 bottom-2 -rotate-3 rounded-lg bg-white/90 px-2.5 py-0.5 font-[family-name:var(--font-hand)] text-2xl text-[var(--color-accent-primary)]">
                    {current.phrase}
                  </span>
                </div>
                <div className="p-4">
                  <p className="text-lg leading-snug font-bold">
                    {t(`clubApp.${current.key}.title`)}
                  </p>
                  <p className="mt-1 text-sm text-black/60">{t(`clubApp.${current.key}.task`)}</p>
                  <div className="mt-3 flex items-center gap-3">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#f5ede8]">
                      <div
                        className="h-full rounded-full bg-[var(--color-accent-primary)]"
                        style={{ width: `${(doneCount / CLUB_PATH_WEEKS.length) * 100}%` }}
                      />
                    </div>
                    <span className="shrink-0 text-xs font-semibold text-black/55">
                      {t('clubApp.progress', { done: doneCount, total: CLUB_PATH_WEEKS.length })}
                    </span>
                  </div>
                  <span className={`${button} mt-4`}>
                    {t('clubApp.openWeek')}
                    <ArrowRight size={18} aria-hidden />
                  </span>
                </div>
              </button>

              {/* Усі тижні: картки-картинки */}
              <p className="mt-4 mb-2 px-1 text-sm text-black/55">{t('clubApp.pathHint')}</p>
              <ol className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none]">
                {CLUB_PATH_WEEKS.map((week, index) => {
                  const number = index + 1;
                  const locked = number > currentWeek;
                  const isDone = done.includes(week.key);
                  return (
                    <li key={week.key} className="w-[62%] shrink-0 snap-start">
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => setSheet(week.key)}
                        className={`block w-full overflow-hidden rounded-3xl border bg-white text-left ${
                          number === currentWeek
                            ? 'border-[var(--color-accent-primary)]'
                            : 'border-black/10'
                        }`}
                      >
                        <div className="relative aspect-video">
                          <img
                            src={week.image}
                            alt=""
                            width={960}
                            height={540}
                            loading="lazy"
                            className={`h-full w-full object-cover ${locked ? 'scale-110 blur-md' : ''}`}
                          />
                          <span className="absolute top-2 left-2 flex h-7 w-7 items-center justify-center rounded-full bg-white text-sm font-bold shadow">
                            {number}
                          </span>
                          {isDone ? (
                            <span className="absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-full bg-[var(--color-accent-primary)] text-white shadow">
                              <Check size={16} strokeWidth={3} aria-label={t('clubApp.done')} />
                            </span>
                          ) : null}
                          {locked ? (
                            <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-white/30 text-xs font-semibold text-black/70">
                              <Lock size={20} aria-label={t('clubApp.locked')} />
                              {t('clubApp.opensIn', { days: daysUntilWeek(number) })}
                            </span>
                          ) : null}
                        </div>
                        <div className="px-3 py-2.5">
                          <p className="text-[11px] font-semibold text-black/45 uppercase">
                            {t('clubApp.week', { number })}
                          </p>
                          <p className="text-sm leading-snug font-semibold">
                            {t(`clubApp.${week.key}.title`)}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>
            {cabinet ? (
              <>
                <Ladder
                  step={cabinet.ladder_step}
                  rewards={cabinet.ladder_rewards}
                  missionReward={cabinet.mission.reward}
                />
                <SeasonPass pass={cabinet.season.pass} />
              </>
            ) : null}
          </>
        ) : null}

        {tab === 'people' && cabinet ? (
          <PeopleTab
            profile={cabinet.profile}
            firstName={profile.first_name}
            loadDirectory={loadDirectory}
            onSaveProfile={saveProfile}
            openTelegram={openTelegram}
          />
        ) : null}

        {tab === 'pretzels' && cabinet ? (
          <PretzelsTab
            cabinet={cabinet}
            onRequest={(type, item) => sendRequest(type, item)}
            share={share}
          />
        ) : null}

        {tab === 'library' || (!cabinet && tab === 'home') ? (
          /* Бібліотека: плитки-папки */
          <section>
            <h2 className="mb-3 px-1 font-[family-name:var(--font-heading)] text-xl font-semibold">
              {t('clubApp.libraryTitle')}
            </h2>
            <div className="grid grid-cols-2 gap-3">
              {tiles.map((tile) => (
                <button
                  key={tile.key}
                  type="button"
                  onClick={() => setSheet(tile.key)}
                  className="relative pt-3 text-left"
                >
                  {/* Вушко папки */}
                  <span
                    aria-hidden
                    className={`absolute top-0 left-0 h-5 w-16 rounded-t-xl bg-gradient-to-b ${tile.tone}`}
                  />
                  <span
                    className={`relative block overflow-hidden rounded-2xl rounded-tl-none border border-black/5 bg-gradient-to-br shadow-[0_12px_24px_-18px_rgba(10,10,10,0.5)] ${tile.tone}`}
                  >
                    <img
                      src={tile.image}
                      alt=""
                      width={640}
                      height={480}
                      loading="lazy"
                      className="aspect-[4/3] w-full object-cover"
                    />
                    <span className="block px-3 pt-2 pb-3">
                      <span className="block text-base leading-tight font-bold">{tile.title}</span>
                      <span className="mt-0.5 block text-xs text-black/55">{tile.hint}</span>
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        ) : null}
      </div>

      {/* Нижнє меню, як у кабінеті Кэш'ю */}
      {cabinet ? (
        <nav
          aria-label="Büro.de Klub"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-black/10 bg-[#fffcfa]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
        >
          <ul className="mx-auto grid max-w-md grid-cols-5">
            {TABS.map((key) => {
              const Icon = {
                home: House,
                season: Route,
                people: Users,
                library: FolderOpen,
                pretzels: null,
              }[key];
              const active = tab === key;
              return (
                <li key={key}>
                  <button
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => chooseTab(key)}
                    className={`flex w-full flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${
                      active ? 'text-[var(--color-accent-primary)]' : 'text-black/50'
                    }`}
                  >
                    {Icon ? (
                      <Icon size={22} strokeWidth={active ? 2.5 : 2} aria-hidden />
                    ) : (
                      <span aria-hidden className="text-[20px] leading-[22px]">
                        🥨
                      </span>
                    )}
                    {t(`clubCab.tabs.${key}`)}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      ) : null}

      {/* Шторка знизу */}
      {sheet ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center">
          <button
            type="button"
            aria-label={t('clubApp.close')}
            className="absolute inset-0 bg-black/40"
            onClick={() => setSheet(null)}
          />
          <div
            role="dialog"
            aria-modal="true"
            className="relative max-h-[88vh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-[#fffcfa] p-5 pb-8 shadow-2xl"
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-black/15" />
            <button
              type="button"
              onClick={() => setSheet(null)}
              aria-label={t('clubApp.close')}
              className="absolute top-4 right-4 flex h-9 w-9 items-center justify-center rounded-full bg-black/5"
            >
              <X size={18} aria-hidden />
            </button>

            {sheetWeek ? (
              <>
                <img
                  src={sheetWeek.image}
                  alt=""
                  width={960}
                  height={540}
                  className="aspect-video w-full rounded-2xl object-cover"
                />
                <p className="mt-4 text-xs font-bold tracking-[0.1em] text-[var(--color-accent-primary)] uppercase">
                  {t('clubApp.week', { number: sheetWeekIndex + 1 })}
                </p>
                <h3 className="mt-1 text-2xl font-bold">{t(`clubApp.${sheetWeek.key}.title`)}</h3>
                <p className="mt-2 text-base text-black/75">{t(`clubApp.${sheetWeek.key}.task`)}</p>
                <p className="mt-5 mb-2 text-sm font-semibold text-black/55">
                  {t('clubApp.lessonsTitle')}
                </p>
                {lessonButtons(
                  sheetWeek.lessons.map((lesson) => ({
                    key: lesson.materialId,
                    badge: lesson.course,
                    title: lesson.title,
                    url: getClubLessonPath(lesson),
                  })),
                )}
                {cabinet?.recordings[sheetWeekIndex] ? (
                  <button
                    type="button"
                    onClick={() => open(cabinet.recordings[sheetWeekIndex]!)}
                    className="mt-3 flex w-full items-center gap-3 rounded-2xl border border-black/10 bg-white px-4 py-3 text-left text-sm font-semibold"
                  >
                    <PlayCircle
                      size={20}
                      className="text-[var(--color-accent-primary)]"
                      aria-hidden
                    />
                    <span className="flex-1">{t('clubCab.season.recording')}</span>
                    <ArrowRight size={16} className="text-black/40" aria-hidden />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => toggleDone(sheetWeek.key)}
                  aria-pressed={done.includes(sheetWeek.key)}
                  className={`mt-5 inline-flex w-full items-center justify-center gap-2 rounded-full px-5 py-3 text-base font-semibold ${
                    done.includes(sheetWeek.key)
                      ? 'bg-[var(--color-accent-primary)] text-[var(--color-cod-gray-base)]'
                      : 'border border-black/20 bg-white'
                  }`}
                >
                  {done.includes(sheetWeek.key) ? (
                    <Check size={18} strokeWidth={3} aria-hidden />
                  ) : null}
                  {t(done.includes(sheetWeek.key) ? 'clubApp.done' : 'clubApp.markDone')}
                </button>
              </>
            ) : null}

            {sheetTile ? (
              <img
                src={sheetTile.scene}
                alt=""
                width={960}
                height={540}
                className="mb-4 aspect-video w-full rounded-2xl object-cover"
              />
            ) : null}

            {sheet === 'meetings' ? (
              <>
                <h3 className="text-2xl font-bold">{t('clubApp.meetingsTitle')}</h3>
                <p className="mt-2 text-base text-black/75">
                  {t(`clubApp.${CLUB_MEETINGS_DAY_KEY}`)}
                </p>
              </>
            ) : null}

            {sheet === 'bonuses' ? (
              <>
                <h3 className="text-2xl font-bold">{t('clubApp.bonusesTitle')}</h3>
                <ul className="mt-4 flex flex-col gap-2">
                  {CLUB_BONUSES.map((bonus) => (
                    <li key={bonus.key}>
                      <button
                        type="button"
                        disabled={!bonus.url}
                        onClick={() => bonus.url && open(bonus.url)}
                        className="flex w-full items-center gap-3 rounded-2xl border border-black/10 bg-white px-4 py-3 text-left text-sm font-semibold"
                      >
                        <span className="flex-1">{t(`clubApp.${bonus.key}`)}</span>
                        <span className="shrink-0 text-[var(--color-accent-primary)]">
                          {bonus.url ? t('clubApp.openBonus') : t('clubApp.soon')}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {profile.half_lesson_gift ? (
                  <p className="mt-3 rounded-2xl bg-[#f5ede8] px-4 py-3 text-sm">
                    {t('clubApp.halfGift')}
                  </p>
                ) : null}
              </>
            ) : null}

            {sheet === 'courses' ? (
              <>
                <h3 className="text-2xl font-bold">{t('clubApp.coursesTitle')}</h3>
                <p className="mt-2 text-base text-black/70">{t('clubApp.coursesHint')}</p>
                <div className="mt-4">
                  {lessonButtons([
                    {
                      key: 'a1',
                      title: t('clubApp.courseA1'),
                      url: `${getCoursePath(CLUB_COURSE_A1_ID)}?from=club`,
                    },
                    {
                      key: 'a21',
                      title: t('clubApp.courseA21'),
                      url: `${getCoursePath(CLUB_COURSE_A21_ID)}?from=club`,
                    },
                  ])}
                </div>
              </>
            ) : null}

            {sheet === 'lesson' ? (
              <>
                <h3 className="text-2xl font-bold">{t('clubApp.tileLesson')}</h3>
                {profile.half_lesson_gift ? (
                  <p className="mt-2 text-base text-black/75">{t('clubApp.halfGift')}</p>
                ) : null}
                <button
                  type="button"
                  className={`${button} mt-4`}
                  onClick={() => open(profile.private_lesson_url ?? '/courses')}
                >
                  {t('clubApp.privateLesson')}
                </button>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
      {linkHelp ? (
        <div className="fixed inset-x-3 bottom-24 z-[60] mx-auto max-w-md rounded-3xl bg-[var(--color-cod-gray-base)] p-4 text-white shadow-2xl">
          <p className="text-sm">{t('clubApp.linkHelp')}</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <a
              href={linkHelp}
              className="rounded-full bg-[var(--color-accent-primary)] px-3 py-2 text-center text-sm font-semibold text-[var(--color-cod-gray-base)]"
            >
              {t('clubApp.linkOpenHere')}
            </a>
            <button
              type="button"
              onClick={() => void copyLink()}
              className="rounded-full border border-white/30 px-3 py-2 text-sm font-semibold"
            >
              {linkCopied ? t('clubApp.linkCopied') : t('clubApp.linkCopy')}
            </button>
          </div>
        </div>
      ) : null}
    </main>
  );
};

export default ClubAppPage;
