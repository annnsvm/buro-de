import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';

import CourseCard from '@/features/courses-catalog/CourseCard';
import ModalProvider from '@/components/modal/context/ModalProvider';
import { mapApiCourseToCourseCard } from '@/api/myLearningCourses';
import { i18nReady } from '@/i18n';
import { renderWithProviders } from '../../../utils/renderWithProviders';
import type { CourseCardProps } from '@/types/features/courses-catalog/CourseCard.types';

/**
 * A struck-through price is a claim the shop answers for.
 *
 * So the card never works a discount out for itself: the server either sends an offer with
 * a real price and a real count of seats left, or it sends none and the plain price stands.
 * These tests are the lock on that - the one thing that must not be possible here is a
 * discount appearing from something other than the server saying so.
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
  description: '',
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

describe('the opening offer on a course card', () => {
  it('shows the opening price, strikes the full one and counts the seats', () => {
    const { container } = renderCard(
      card({ openingOffer: { price: 49, fullPrice: 69, seats: 50, seatsLeft: 23 } }),
    );

    expect(screen.getByText('€49.00')).toBeVisible();
    expect(container.querySelector('s')?.textContent).toBe('€69.00');
    expect(screen.getByText('Лишилось 23 місця з 50 за ціною відкриття')).toBeVisible();
  });

  /** One seat is the moment the sentence has to read right, and Ukrainian changes the word. */
  it('counts one seat in the singular', () => {
    renderCard(card({ openingOffer: { price: 49, fullPrice: 69, seats: 50, seatsLeft: 1 } }));

    expect(screen.getByText('Лишилось 1 місце з 50 за ціною відкриття')).toBeVisible();
  });

  /**
   * The modal is one step closer to paying than the card, and it used to build its price
   * from the course on its own: the card said 49,90 with 59,90 struck through, and opening
   * it read 59,90. A discount that disappears as the buyer gets closer is worse than none.
   */
  it('keeps the same price when the card is opened', async () => {
    const user = userEvent.setup();
    renderCard(
      card({
        title: 'Deutsch A2.1',
        openingOffer: { price: 49.9, fullPrice: 59.9, seats: 50, seatsLeft: 50 },
      }),
    );

    await user.click(screen.getByText('Deutsch A2.1'));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('€49.90');
    expect(dialog.querySelector('s')?.textContent).toBe('€59.90');
    expect(dialog).toHaveTextContent('Лишилось 50 місць з 50 за ціною відкриття');
  });

  it('draws no discount at all when the server sends none', () => {
    const { container } = renderCard(card());

    expect(screen.getByText('€69.00')).toBeVisible();
    expect(container.querySelector('s')).toBeNull();
    expect(screen.queryByText(/за ціною відкриття/)).toBeNull();
  });

  /**
   * An older or half-built answer must read as "no offer", never as a discount of zero:
   * these are exactly the shapes that would otherwise strike a price through for nothing.
   */
  it('refuses an offer that does not hold together', () => {
    const broken = [
      { price: 49, full_price: 49, seats: 50, seats_left: 10 },
      { price: 49, full_price: 69, seats: 50, seats_left: 0 },
      { price: 0, full_price: 69, seats: 50, seats_left: 10 },
      { price: 49, full_price: 69, seats: 50 },
      { price: 49, full_price: 69, seats: 10, seats_left: 11 },
      null,
    ];

    for (const opening_offer of broken) {
      expect(
        mapApiCourseToCourseCard({ id: 'c', price: 69, opening_offer }).openingOffer,
      ).toBeNull();
    }

    expect(
      mapApiCourseToCourseCard({
        id: 'c',
        price: 69,
        opening_offer: { price: 49, full_price: 69, seats: 50, seats_left: 23 },
      }).openingOffer,
    ).toEqual({ price: 49, fullPrice: 69, seats: 50, seatsLeft: 23 });
  });
});
