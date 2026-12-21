import { beforeAll, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';

import TrialSidebarBlurTail from '@/features/course-learning/CourseLearningSidebar/TrialSidebarBlurTail';
import { i18nReady } from '@/i18n';
import { renderWithProviders } from '../../../utils/renderWithProviders';

/**
 * Ціна під кнопкою «Відкрити весь курс» - це та, яку візьме каса.
 *
 * Студент на trial купує курс саме звідси, і доти тут стояв `course.price`. Поки діє
 * ціна відкриття, каса бере її, тож сторінка називала суму більшу за ту, яку справді
 * спишуть. Перекреслена повна ціна лишається поруч: знижка, видима в каталозі й
 * невидима на кнопці купівлі, читається як обман.
 */
vi.mock('@/features/subscriptions/components/CheckoutButton', () => ({
  default: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));

beforeAll(async () => {
  await i18nReady;
});

describe('the price under the unlock button', () => {
  it('is the opening price, with the full one struck through', async () => {
    renderWithProviders(
      <TrialSidebarBlurTail
        courseId="c1"
        price={69}
        openingOffer={{ price: 49, fullPrice: 69, seats: 50, seatsLeft: 12 }}
      />,
    );

    expect(await screen.findByText('€49.00')).toBeInTheDocument();
    const struck = screen.getByText('€69.00');
    expect(struck.tagName).toBe('S');
  });

  it('is the plain price when there is no offer', async () => {
    renderWithProviders(<TrialSidebarBlurTail courseId="c1" price={69} />);

    expect(await screen.findByText('€69.00')).toBeInTheDocument();
    expect(screen.queryByText('€49.00')).not.toBeInTheDocument();
  });
});
