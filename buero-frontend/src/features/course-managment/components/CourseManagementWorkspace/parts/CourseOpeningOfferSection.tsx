import React from 'react';
import { Input } from '@/components/ui';
import type { CourseOpeningOfferSectionProps } from '@/types/features/courseManagment/CourseOpeningOfferSection.types';

/**
 * Ціна відкриття і місця за нею - єдина знижка, яку сайт має право показати.
 *
 * Перекреслена ціна на картці - це обіцянка, за яку магазин відповідає, тому знижка мусить
 * бути справжньою: поки місця є, каса бере ціну відкриття; щойно вони скінчилися, і картка,
 * і каса повертаються до звичайної ціни самі, без жодної правки тут.
 *
 * Обидва поля порожні - знижки немає. Так її й прибирають.
 */
const CourseOpeningOfferSection: React.FC<CourseOpeningOfferSectionProps> = ({
  openingPrice,
  openingSeats,
  currencySymbol,
  priceError,
  seatsError,
  disabled,
  onChangeOpeningPrice,
  onChangeOpeningSeats,
}) => {
  return (
    <section
      className="rounded-2xl bg-[var(--color-surface-background)] p-6"
      aria-label="Ціна відкриття"
    >
      <p className="text-sm font-semibold text-[var(--color-text-primary)]">
        Ціна відкриття
      </p>
      <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
        Поки місця є, курс продається за цією ціною, а на картці видно, скільки їх
        лишилося. Коли вони закінчаться, ціна сама стане звичайною. Залиште обидва поля
        порожніми, щоб знижки не було.
      </p>

      <div className="mt-4 flex flex-col gap-4 sm:flex-row">
        <label className="flex w-full flex-col gap-1.5 sm:w-1/2">
          <span className="text-sm text-[var(--color-text-secondary)]">
            Ціна зі знижкою, {currencySymbol}
          </span>
          <Input
            type="number"
            min={0}
            step={0.01}
            placeholder="49.00"
            value={openingPrice}
            onChange={(e) => onChangeOpeningPrice(e.target.value)}
            aria-label="Ціна відкриття"
            disabled={disabled}
          />
          {priceError ? (
            <span role="alert" className="text-sm text-[var(--color-error)]">
              {priceError}
            </span>
          ) : null}
        </label>

        <label className="flex w-full flex-col gap-1.5 sm:w-1/2">
          <span className="text-sm text-[var(--color-text-secondary)]">
            Скільки місць за нею
          </span>
          <Input
            type="number"
            min={0}
            step={1}
            placeholder="50"
            value={openingSeats}
            onChange={(e) => onChangeOpeningSeats(e.target.value)}
            aria-label="Кількість місць за ціною відкриття"
            disabled={disabled}
          />
          {seatsError ? (
            <span role="alert" className="text-sm text-[var(--color-error)]">
              {seatsError}
            </span>
          ) : null}
        </label>
      </div>
    </section>
  );
};

export default CourseOpeningOfferSection;
