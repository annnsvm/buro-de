import { describe, expect, it, beforeAll } from 'vitest';
import { screen } from '@testing-library/react';

import HeroPreview from '@/features/landing/Hero/HeroPreview';
import { i18nReady } from '@/i18n';
import { renderWithProviders } from '../../../utils/renderWithProviders';

beforeAll(async () => {
  await i18nReady;
});

describe('Hero preview cards', () => {
  /**
   * The cards are the first thing on the page, and they used to be a picture. Someone who
   * reached for the one that caught their eye had to go looking for the same thing further
   * down instead.
   */
  it('takes both cards somewhere', () => {
    renderWithProviders(<HeroPreview />);

    const club = screen.getByRole('link', { name: /Büro.de Klub/ });
    const courses = screen.getByRole('link', { name: /Sprachkurs/ });

    expect(club).toHaveAttribute('href', '#club');
    expect(courses).toHaveAttribute('href', '/courses');
  });

  /** "Klub" on its own says nothing: the card has to name Telegram and what happens there. */
  it('says what the club is', () => {
    renderWithProviders(<HeroPreview />);

    expect(
      screen.getByText('Спільнота в Telegram: зустрічі в Zoom, фраза дня, питання.'),
    ).toBeVisible();
  });

  /**
   * Phones first: at 440 px two tilted cards land on top of each other, and the line that
   * explains what the club even is disappears under its neighbour - for the readers who are
   * the majority here. The tilt is decoration for a wide screen, so it may only be asked for
   * from `sm:` up.
   */
  it('stacks the cards on a phone and tilts them only on a wide screen', () => {
    renderWithProviders(<HeroPreview />);

    for (const card of screen.getAllByRole('link')) {
      const classes = card.className.split(/\s+/);
      expect(classes).toContain('w-full');
      expect(classes.filter((name) => /^-?(absolute|rotate-)/.test(name))).toEqual([]);
      expect(classes.some((name) => name.startsWith('sm:'))).toBe(true);
    }
  });

  /**
   * Both cards are drawn by one component, so the rule under the eyebrow cannot drift apart
   * again. A snapshot of the shape would be noise; counting the identical rules is enough.
   */
  it('gives the two cards the same shape', () => {
    const { container } = renderWithProviders(<HeroPreview />);

    const rules = container.querySelectorAll('div.h-1.w-20.rounded-full');
    expect(rules).toHaveLength(2);
    expect(container.querySelector('div.h-px')).toBeNull();
  });
});
