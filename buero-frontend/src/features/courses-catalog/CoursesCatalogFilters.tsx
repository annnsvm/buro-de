import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Container } from '@/components/layout';
import type { CoursesCatalogFiltersProps } from '@/types/features/courses-catalog/CoursesCatalogFilters.types';

/**
 * The bar that narrows the catalogue.
 *
 * Two controls, on the two questions a visitor actually has: what kind of course, and at
 * what level. They are different kinds of choice, so they look different - the kind is a
 * segmented switch where exactly one option is always on, the level a row of chips that
 * can be cleared by pressing the one already chosen.
 *
 * Only levels some course covers are offered. A chip that empties the page is worse than
 * no chip: the visitor reads it as "this shop is empty", not "nothing at B2 yet".
 */
const CoursesCatalogFilters = ({
  filters,
  activeFilterId,
  onFilterChange,
  totalCount,
  isResultsCountPending = false,
  besideCountSlot,
  levels = [],
  activeLevel = null,
  onLevelChange,
  searchSlot,
  sticky = false,
}: CoursesCatalogFiltersProps) => {
  const { t } = useTranslation();

  /**
   * Прокручена сторінка піднімає смугу над собою.
   *
   * Поки сторінка вгорі, смуга лежить у потоці й не кричить. Щойно під неї поїхали
   * картки, вона підбирається й відкидає глибшу тінь: інакше напівпрозора пігулка
   * з'їдається тим, що проїжджає під нею.
   */
  const [isRaised, setIsRaised] = useState(false);
  useEffect(() => {
    if (!sticky) return;
    const onScroll = () => setIsRaised(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [sticky]);

  /** Shown as soon as anything can be narrowed by level at all. */
  const showLevels =
    levels.some((entry) => entry.available) && Boolean(onLevelChange);

  return (
    <section
      className={[
        'transition-colors duration-200',
        isRaised
          ? 'bg-[var(--color-soapstone-base)]/80 backdrop-blur-md'
          : 'bg-transparent',
        sticky ? 'sticky top-0 z-20' : '',
      ].join(' ')}
    >
      <Container>
        {/**
         * Смуга фільтрів як окрема «пігулка», а не як ще одна лінійка через усю сторінку.
         *
         * Мобільний вигляд - базовий: усе в стовпчик, перемикач на всю ширину, рівні
         * прокручуються вбік. Горизонтальний рядок вмикається лише з sm: вгору, бо на
         * телефоні він ламався на три поверхи з лічильником окремим рядком.
         */}
        <div
          className={[
            'flex flex-col gap-3 rounded-3xl border border-[var(--opacity-neutral-darkest-15)] bg-gradient-to-b from-white to-[var(--color-soapstone-base)] p-3 transition-all duration-200',
            'sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4 sm:rounded-full sm:py-2 sm:pr-5 sm:pl-2',
            /** Внутрішній світлий кант згори і м'яка тінь знизу - через це пігулка лежить над сторінкою, а не в ній. */
            isRaised
              ? 'my-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_2px_6px_rgba(10,10,10,0.08),0_18px_40px_-14px_rgba(10,10,10,0.45)]'
              : 'my-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_1px_3px_rgba(10,10,10,0.06),0_12px_26px_-14px_rgba(10,10,10,0.3)] sm:my-4',
          ].join(' ')}
        >
          {/**
           * Притиснута до верху смуга на телефоні скидає пошук і лічильник.
           *
           * Розгорнутою вона з'їдала чверть екрана й закривала верх картки, повз яку
           * людина саме гортає. На ширших екранах місця вистачає, тож там нічого не
           * ховається.
           */}
          {searchSlot ? (
            <div
              className={`${isRaised ? 'hidden sm:block ' : ''}w-full min-w-0 sm:w-[240px] sm:shrink-0`}
            >
              {searchSlot}
            </div>
          ) : null}

          {/* One of these is always on, so it reads as a switch rather than as toggles. */}
          <div
            className="grid w-full grid-flow-col auto-cols-fr gap-0.5 rounded-full bg-[var(--color-surface-section)] p-1 sm:flex sm:w-auto"
            role="group"
            aria-label={t('courses.filterByKind')}
          >
            {filters.map((filter) => {
              const isActive = filter.id === activeFilterId;
              return (
                <button
                  key={filter.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => onFilterChange(filter.id)}
                  className={[
                    'rounded-full px-3 py-2 text-sm font-bold whitespace-nowrap transition-colors sm:px-4',
                    isActive
                      ? 'bg-[var(--color-cod-gray-base)] text-[var(--color-text-on-accent)]'
                      : 'text-[var(--color-text-primary)] hover:text-[var(--color-neutral-darkest)]',
                  ].join(' ')}
                >
                  {filter.label}
                </button>
              );
            })}
          </div>

          {showLevels ? (
            /**
             * Рівні без підпису «РІВЕНЬ»: самі «A1» і «A2» не потребують пояснення, а
             * «Усі» на початку робить видимим вихід назад. Раніше скинути рівень можна
             * було лише повторним натисканням обраної плашки, про що ніде не написано.
             */
            <div
              className="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              role="group"
              aria-label={t('courses.level')}
            >
              <button
                type="button"
                aria-pressed={activeLevel === null}
                onClick={() => onLevelChange?.(null)}
                className={[
                  'h-9 shrink-0 rounded-full border px-3.5 text-xs font-bold whitespace-nowrap transition-colors',
                  activeLevel === null
                    ? 'border-[var(--color-neutral-darkest)] bg-[var(--color-neutral-darkest)] text-[var(--color-text-on-accent)]'
                    : 'border-[var(--color-border-default)] bg-[var(--color-neutral-white)] text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)]',
                ].join(' ')}
              >
                {t('courses.allLevels')}
              </button>
              {/**
               * Лише рівні, на яких є курс. Неактивні B1-C1 обіцяли сходи, яких на сайті
               * поки немає.
               */}
              {levels.filter((entry) => entry.available).map(({ level, available }) => {
                const isActive = level === activeLevel;
                return (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={isActive}
                    /**
                     * A level nothing covers is shown but cannot be pressed, so the ladder
                     * reads whole while an empty result stays unreachable.
                     */
                    disabled={!available}
                    title={available ? undefined : t('courses.levelHasNoCourses')}
                    /** Pressing the chosen level clears it, so there is a way back to all. */
                    onClick={() => onLevelChange?.(isActive ? null : level)}
                    className={[
                      'h-9 min-w-9 shrink-0 rounded-full border px-3 text-xs font-bold transition-colors',
                      !available
                        ? 'cursor-not-allowed border-[var(--color-border-subtle)] bg-transparent text-[var(--color-dawn-pink-dark)]'
                        : isActive
                          ? 'border-[var(--color-accent-primary)] bg-[var(--color-accent-primary)] text-[var(--color-neutral-darkest)]'
                          : 'border-[var(--color-border-default)] bg-[var(--color-neutral-white)] text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)]',
                    ].join(' ')}
                  >
                    {level}
                  </button>
                );
              })}
            </div>
          ) : null}

          {besideCountSlot ? (
            <div className="min-w-0 sm:max-w-[min(100%,320px)]">{besideCountSlot}</div>
          ) : null}

          <p
            className={`${isRaised ? 'hidden sm:block ' : ''}shrink-0 text-sm font-semibold whitespace-nowrap text-[var(--color-text-secondary)] sm:ml-auto`}
            aria-live="polite"
            aria-busy={isResultsCountPending}
          >
            {isResultsCountPending
              ? t('courses.loadingResults')
              : t('courses.courseFound', { count: totalCount })}
          </p>
        </div>
      </Container>
    </section>
  );
};

export default CoursesCatalogFilters;
