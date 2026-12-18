import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BookOpenCheck,
  Clapperboard,
  CornerLeftDown,
  ListChecks,
  Mic,
  PenLine,
} from 'lucide-react';
import { Container, Section, SectionTitle, Text, Title } from '@/components/layout';
import Reveal from '../shared/Reveal';
import { usePrefersReducedMotion } from '../shared/useInView';
import { STEP_PREVIEWS, type StepKey } from './StepPreviews';

const STEPS = [
  { key: 'watch', Icon: Clapperboard, titleKey: 'loopWatchTitle', descKey: 'loopWatchDesc' },
  { key: 'practise', Icon: ListChecks, titleKey: 'loopPractiseTitle', descKey: 'loopPractiseDesc' },
  { key: 'speak', Icon: Mic, titleKey: 'loopSpeakTitle', descKey: 'loopSpeakDesc' },
  { key: 'write', Icon: PenLine, titleKey: 'loopWriteTitle', descKey: 'loopWriteDesc' },
  { key: 'review', Icon: BookOpenCheck, titleKey: 'loopReviewTitle', descKey: 'loopReviewDesc' },
] as const satisfies readonly { key: StepKey; [k: string]: unknown }[];

/**
 * «Як це працює»: кроки ліворуч, екран платформи праворуч.
 *
 * Раніше тут лежало п'ять карток із описами, і блок виріс так, що його гортали, а не
 * читали. Показати екран коротше, ніж його переказати: людина натискає крок і бачить те
 * саме, що побачить усередині курсу.
 *
 * Вкладки справжні, з ролями і стрілками на клавіатурі: це перемикач, і для того, хто
 * ходить сторінкою з клавіатури, він має поводитися як перемикач, а не як п'ять кнопок.
 */
const LearningLoop = () => {
  const { t } = useTranslation();
  const [active, setActive] = useState(0);
  const tabsRef = useRef<(HTMLButtonElement | null)[]>([]);
  const stripRef = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();

  const focusTab = (index: number) => {
    const next = (index + STEPS.length) % STEPS.length;
    setActive(next);
    tabsRef.current[next]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      event.preventDefault();
      focusTab(index + 1);
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      event.preventDefault();
      focusTab(index - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusTab(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusTab(STEPS.length - 1);
    }
  };

  /**
   * Коли стрічка вперше потрапляє в кадр, вона сама смикається вправо і вертається.
   *
   * П'ять карток у рядку виглядають як список, а не як те, що гортають, і підпис про це
   * був ще одним написом у шапці, де їх і так три. Рух каже те саме без слів: видно, що
   * стрічка їде, і що праворуч є ще.
   *
   * Один раз і лише тоді, коли це правда: якщо гортати нікуди або людина вже зрушила
   * стрічку сама, нічого не відбувається. При ввімкненому «менше руху» - теж нічого.
   */
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip || reduced || typeof strip.scrollTo !== 'function') return;

    const timers: number[] = [];
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        observer.disconnect();
        if (strip.scrollWidth - strip.clientWidth < 24 || strip.scrollLeft > 0) return;

        /*
         * Прилипання доводиться вимкнути на час руху: з `scroll-snap: mandatory`
         * браузер повертає стрічку на найближчу картку тієї ж миті, і смикання просто
         * не видно. Після повернення прилипання вмикається назад.
         */
        strip.style.scrollSnapType = 'none';
        strip.scrollTo({ left: 56, behavior: 'smooth' });
        timers.push(
          window.setTimeout(() => strip.scrollTo({ left: 0, behavior: 'smooth' }), 560),
          window.setTimeout(() => {
            strip.style.scrollSnapType = '';
          }, 1200),
        );
      },
      { threshold: 0.6 },
    );

    observer.observe(strip);
    return () => {
      observer.disconnect();
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [reduced]);

  const current = STEPS[active];
  const Preview = STEP_PREVIEWS[current.key];

  return (
    <Section className="bg-[var(--color-surface-section)] py-16 sm:py-20">
      <Container>
        <Reveal className="max-w-3xl">
          <SectionTitle label={t('landing.loopSection')} className="mb-4">
            {t('landing.loopSection')}
          </SectionTitle>
          <Title className="mb-4">{t('landing.loopTitle')}</Title>
          <Text label={t('landing.practiceLiveTitle')} className="mb-5 max-w-[640px]">
            {t('landing.practiceLiveTitle')}
          </Text>
        </Reveal>

        <p className="mb-6 hidden items-start gap-2 text-[var(--color-accent-primary)] lg:flex">
          <CornerLeftDown
            size={20}
            strokeWidth={2.25}
            className="buero-nudge-down mt-1 shrink-0"
            aria-hidden
          />
          <span className="font-[family-name:var(--font-hand)] text-[1.4rem] leading-[1.15]">
            {t('landing.loopSubtitle')}
          </span>
        </p>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)] lg:gap-8">
          {/*
           * На телефоні кроки лежать стрічкою, яку гортають великим пальцем: п'ять карток
           * стовпчиком відсунули б саме те прев'ю, заради якого сюди й натискають.
           *
           * Стрічка живе всередині контейнера, а не виходить під край екрана: обрізана
           * по краю колонки картка читається як «тут гортають», а та сама картка, що
           * вилізла з-під заголовка, читається як «сторінку перекосило».
           */}
          <div className="relative min-w-0 lg:h-full">
            <div
              ref={stripRef}
              role="tablist"
              aria-orientation="vertical"
              aria-label={t('landing.loopStepsAria')}
              className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 lg:h-full lg:flex-col lg:overflow-visible lg:pb-0"
            >
              {STEPS.map(({ key, Icon, titleKey, descKey }, index) => {
                const selected = index === active;

                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    id={`loop-tab-${key}`}
                    aria-selected={selected}
                    aria-controls={`loop-panel-${key}`}
                    tabIndex={selected ? 0 : -1}
                    ref={(node) => {
                      tabsRef.current[index] = node;
                    }}
                    onClick={() => setActive(index)}
                    onKeyDown={(event) => onKeyDown(event, index)}
                    className={[
                      'flex w-[15rem] shrink-0 snap-start items-start gap-3 rounded-2xl border p-4 text-left transition-colors duration-200',
                      'focus-visible:ring-2 focus-visible:ring-[var(--color-burnt-siena-base)] focus-visible:outline-none',
                      'lg:w-auto lg:flex-1 lg:shrink',
                      selected
                        ? 'border-transparent bg-[var(--color-cod-gray-base)] text-white'
                        : 'border-[var(--opacity-neutral-darkest-15)] bg-[var(--color-neutral-white)] text-[var(--color-cod-gray-base)] hover:border-[var(--color-burnt-siena-base)]/40',
                    ].join(' ')}
                  >
                    <span
                      className={[
                        'mt-0.5 text-[0.75rem] font-bold tracking-[0.1em]',
                        selected ? 'text-white/50' : 'text-[var(--color-text-secondary)]',
                      ].join(' ')}
                    >
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span className="min-w-0">
                      <span className="flex items-center gap-2 font-[family-name:var(--font-heading)] text-[1.05rem] font-semibold">
                        <Icon
                          size={17}
                          strokeWidth={2.25}
                          className={
                            selected
                              ? 'shrink-0 text-[var(--color-accent-primary)]'
                              : 'shrink-0 text-[var(--color-burnt-siena-dark)]'
                          }
                          aria-hidden
                        />
                        {t(`landing.${titleKey}`)}
                      </span>
                      <span
                        className={[
                          'mt-1 block text-[0.85rem] leading-[1.45]',
                          selected ? 'text-white/70' : 'text-[var(--color-text-secondary)]',
                        ].join(' ')}
                      >
                        {t(`landing.${descKey}`)}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div
            role="tabpanel"
            id={`loop-panel-${current.key}`}
            aria-labelledby={`loop-tab-${current.key}`}
            tabIndex={0}
            className="flex flex-col rounded-[28px] border border-[var(--opacity-neutral-darkest-15)] bg-gradient-to-b from-[var(--color-neutral-white)] to-[var(--color-soapstone-base)] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_18px_40px_-28px_rgba(10,10,10,0.4)] sm:p-6 lg:min-h-[32rem]"
          >
            <p className="mb-4 flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[var(--color-surface-section)] px-3 py-1 text-[0.7rem] font-bold tracking-[0.12em] text-[var(--color-text-secondary)] uppercase">
                {t('landing.loopStepNumber', { number: active + 1 })}
              </span>
              <span className="font-[family-name:var(--font-heading)] text-[1.05rem] font-semibold text-[var(--color-cod-gray-base)]">
                {t(`landing.${current.titleKey}`)}
              </span>
            </p>

            {/*
             * key на кроці: кожне перемикання - це нова поява, а не підміна тексту на місці.
             * Коротший крок стоїть посередині панелі, а не притиснутий до верху з дірою під
             * ним: панель однакова для всіх п'яти, і порожнеча має виглядати як поле, а не
             * як місце, де щось не завантажилось.
             */}
            <div
              key={current.key}
              className="buero-fade-up buero-fade-up--visible flex flex-1 flex-col justify-center"
            >
              <Preview
                onNextStep={() => setActive((index) => Math.min(index + 1, STEPS.length - 1))}
              />
            </div>
          </div>
        </div>
      </Container>
    </Section>
  );
};

export default LearningLoop;
