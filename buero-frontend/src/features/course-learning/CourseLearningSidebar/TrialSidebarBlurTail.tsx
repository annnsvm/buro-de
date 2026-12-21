import React from 'react';
import { useTranslation } from 'react-i18next';
import Icon from '@/components/ui/Icon';
import CheckoutButton from '@/features/subscriptions/components/CheckoutButton';
import { ICON_NAMES } from '@/helpers/iconNames';
import { TrialSidebarBlurTailProps } from '@/types/features/courseManagment';

const TrialSidebarBlurTail: React.FC<TrialSidebarBlurTailProps> = ({
  courseId,
  previewModule = null,
  moduleNumber = 2,
  price = null,
  openingOffer = null,
}) => {
  const { t } = useTranslation();

  const asEuro = (value: number) =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency: 'EUR' }).format(value);

  /**
   * A trial no longer expires, so the only thing that moves someone to buy is knowing
   * what the rest of the course costs. Without this the price is visible in the
   * catalog only, and is forgotten within days of starting the trial.
   *
   * Поки діє ціна відкриття, тут стоїть саме вона, бо саме її візьме каса. Повна
   * ціна лишається поруч перекресленою: студент, який бачив знижку в каталозі, має
   * бачити її й на кнопці, якою курс купують.
   */
  const payNow = openingOffer ? openingOffer.price : price;
  const priceLabel =
    typeof payNow === 'number' && Number.isFinite(payNow) ? asEuro(payNow) : null;
  const moduleTitle = previewModule?.title ?? t('coursePage.lockedModuleFallback');
  const completedTotal = previewModule != null ? String(previewModule.materialCount) : '?';

  return (
    <div className="relative mt-6 flex min-h-[300px] w-full flex-1 flex-col lg:min-h-[340px]">
      <div
        className="flex w-full items-center justify-between px-2 py-1 text-left opacity-75"
        aria-hidden
      >
        <div className="flex flex-col">
          <span className="text-[0.7rem] font-bold tracking-[0.14em] text-[var(--color-neutral-dark)] uppercase">
            {t('courses.structure.module')} {moduleNumber}
          </span>
          <span className="mt-0.5 text-base leading-tight font-semibold text-[var(--color-neutral-darkest)]">
            {moduleTitle}
          </span>
          <span className="mt-0.5 text-sm text-[var(--color-neutral-dark)] opacity-50">
            {t('courses.structure.completed', { completed: 0, total: completedTotal })}
          </span>
        </div>
        <Icon
          name={ICON_NAMES.CHEVRON_UP}
          size={20}
          className="shrink-0 text-[var(--color-neutral-darkest)]"
        />
      </div>

      <div className="mt-3 flex min-h-[220px] flex-1 flex-col">
        <div className="relative min-h-0 flex-1">
          <div className="pointer-events-none space-y-3 pl-2" aria-hidden>
            <div className="flex w-full min-w-0 items-center gap-3 rounded-lg p-2 text-left opacity-40">
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--color-primary)]"
                aria-hidden
              >
                <Icon name={ICON_NAMES.PLAY_ARROW} size={18} color="var(--color-white)" />
              </span>
              <div className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-semibold text-[var(--color-neutral-darkest)]">
                  {t('coursePage.lockedLesson')}
                </span>
                <span className="text-xs text-[var(--color-neutral-dark)]">15:35</span>
              </div>
            </div>
            <div className="flex w-full min-w-0 items-center gap-3 rounded-lg p-2 text-left opacity-30">
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--color-primary)]"
                aria-hidden
              >
                <Icon name={ICON_NAMES.PLAY_ARROW} size={18} color="var(--color-white)" />
              </span>
              <div className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-semibold text-[var(--color-neutral-darkest)]">
                  {t('coursePage.lockedLesson')}
                </span>
                <span className="text-xs text-[var(--color-neutral-dark)]">12:56</span>
              </div>
            </div>
            <div className="flex w-full min-w-0 items-center gap-3 rounded-lg p-2 text-left opacity-20">
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--color-primary)]"
                aria-hidden
              >
                <Icon name={ICON_NAMES.HELP} size={18} color="var(--color-white)" />
              </span>
              <div className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-semibold text-[var(--color-neutral-darkest)]">
                  {t('coursePage.lockedQuiz')}
                </span>
              </div>
            </div>
          </div>

          <div
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent from-[0%] via-[var(--color-neutral-white)]/45 via-[38%] to-[var(--color-neutral-white)] to-[100%]"
            aria-hidden
          />
        </div>

        <div className="absolute top-30 right-[50%] z-10 flex shrink-0 translate-x-[50%] justify-center px-2 pt-10 pb-6">
          <div className="flex w-full flex-col items-center gap-1.5">
            <CheckoutButton
              courseId={courseId}
              label={t('coursePage.unlockCourse')}
              className="pointer-events-auto w-full max-w-[260px] min-w-[180px] rounded-full bg-[var(--color-primary)] px-5 py-2.5 text-sm font-medium text-[var(--color-text-on-accent)] shadow-md hover:bg-[var(--color-primary-hover)] sm:text-base"
            />
            {priceLabel ? (
              <span className="flex items-baseline gap-1.5 text-sm font-semibold text-[var(--color-neutral-darkest)]">
                {priceLabel}
                {openingOffer ? (
                  <>
                    <span className="sr-only">{t('courses.openingInsteadOf')}</span>
                    {/** Червона риска: саме вона читається як знижка, як і на картці. */}
                    <s className="text-xs font-normal text-[var(--color-text-secondary)] [text-decoration-color:var(--color-primary)] [text-decoration-thickness:2px]">
                      {asEuro(openingOffer.fullPrice)}
                    </s>
                  </>
                ) : null}
              </span>
            ) : null}
            {openingOffer ? (
              <span className="text-xs font-semibold text-[var(--color-primary)]">
                {t('courses.openingSeatsLeft', {
                  count: openingOffer.seatsLeft,
                  seats: openingOffer.seats,
                })}
              </span>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};

export default TrialSidebarBlurTail;
