import { screen } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';

import CourseCard from '@/features/courses-catalog/CourseCard';
import ModalProvider from '@/components/modal/context/ModalProvider';
import { i18nReady } from '@/i18n';
import { renderWithProviders } from '../../../utils/renderWithProviders';
import type { CourseCardProps } from '@/types/features/courses-catalog/CourseCard.types';

/**
 * Картка каталогу показує суть, а не все підряд.
 *
 * Опис із неї пішов: два речення, обрізані на півслові, нічого не вирішували, а повний
 * опис відкриває модалка. Факти переїхали на обкладинку, а підвал у всіх карток
 * однаковий - саме через це «Повідомити, коли вийде» більше не стоїть вище за «Купити».
 */
beforeAll(async () => {
  await i18nReady;
});

const card = (overrides: Partial<CourseCardProps> = {}): CourseCardProps => ({
  id: 'course-1',
  title: 'Deutsch A1',
  category: 'Language',
  levelLabel: 'A1',
  imageUrl: '',
  description: 'Курс для тих, хто починає з нуля і хоче заговорити',
  price: '69',
  lessonsCount: 108,
  durationHours: 12,
  isPublished: true,
  ...overrides,
});

const renderCard = (props: CourseCardProps) =>
  renderWithProviders(
    <ModalProvider>
      <CourseCard {...props} />
    </ModalProvider>,
  );

describe('форма картки в каталозі', () => {
  it('факти показує, опис - ні', () => {
    renderCard(card({ variant: 'catalog' }));

    expect(screen.getByText('A1')).toBeVisible();
    expect(screen.getByText('108 уроків')).toBeVisible();
    expect(screen.getByText('12h')).toBeVisible();
    expect(
      screen.queryByText('Курс для тих, хто починає з нуля і хоче заговорити'),
    ).toBeNull();
  });

  it('курс, якого ще немає, має ті самі слоти, що й курс у продажу', () => {
    const { container } = renderCard(
      card({ variant: 'catalog', lessonsCount: 0 }),
    );

    expect(screen.getByText('Готуємо цей курс')).toBeVisible();
    expect(screen.getByText('Напишемо в день відкриття')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Повідомити, коли вийде' })).toBeVisible();
    /** Порожній слот другої кнопки лишається на місці, інакше картка з'їжджає вгору. */
    expect(container.querySelectorAll('.min-h-12').length).toBeGreaterThan(0);
  });

  it('ціни й кількості уроків на порожньому курсі немає', () => {
    renderCard(card({ variant: 'catalog', lessonsCount: 0 }));

    expect(screen.queryByText('€69.00')).toBeNull();
    expect(screen.queryByText('0 уроків')).toBeNull();
  });
});
