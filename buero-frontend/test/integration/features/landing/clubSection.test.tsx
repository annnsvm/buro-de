import { describe, expect, it, beforeAll, beforeEach } from 'vitest';
import { http, HttpResponse } from 'msw';
import { screen } from '@testing-library/react';

import Club from '@/features/landing/Club';
import {
  CLUB_FOUNDER_PRICE_EUR,
  CLUB_FOUNDER_QUARTER_PRICE_EUR,
} from '@/helpers/clubLinks';
import { i18nReady } from '@/i18n';
import { renderWithProviders } from '../../../utils/renderWithProviders';
import { TEST_API_BASE_URL } from '../../../constants';
import { server } from '../../../mocks/server';

beforeAll(async () => {
  class MockIntersectionObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.defineProperty(window, 'IntersectionObserver', {
    writable: true,
    configurable: true,
    value: MockIntersectionObserver,
  });
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }),
  });
  await i18nReady;
});

const formatEur = (value: number) =>
  new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'EUR' }).format(value);

/** До відкриття сервер не має дати: продаж закритий, блок збирає лист очікування. */
beforeEach(() => {
  server.use(
    http.get(`${TEST_API_BASE_URL}/club/offer`, () =>
      HttpResponse.json({ sales_open: false, sales_open_at: null }),
    ),
  );
});

describe('Club section', () => {
  /**
   * The block sells a club that does not exist yet, so it has to say where the club will
   * be. Without Telegram named in words and drawn as the mark, the reader is asked to
   * leave an email for a place they cannot picture.
   */
  it('says the club lives on Telegram and draws the Telegram mark', () => {
    const { container } = renderWithProviders(<Club />);

    expect(screen.getByText('Клуб у Telegram')).toBeVisible();
    expect(screen.getByText(/у закритому каналі в Telegram/)).toBeVisible();
    expect(container.querySelector('use[href$="#icon-telegram"]')).not.toBeNull();
  });

  /**
   * The struck-through sum is the real cost of the same three months paid month by month,
   * never a former price. If the two prices in clubLinks.ts ever stop lining up, the block
   * would promise a saving that does not exist, and that is a claim a shop answers for.
   */
  it('strikes through the monthly total, not a price nobody paid', () => {
    const { container } = renderWithProviders(<Club />);

    const struck = container.querySelector('s');
    const monthlyTotal = CLUB_FOUNDER_PRICE_EUR! * 3;

    expect(struck?.textContent).toBe(formatEur(monthlyTotal));
    /** textContent, not getByText: the currency formatter puts a hard space in the sum. */
    expect(struck?.parentElement?.textContent).toContain(
      `економія ${formatEur(monthlyTotal - CLUB_FOUNDER_QUARTER_PRICE_EUR!)}`,
    );
    expect(struck?.parentElement?.textContent).toContain('проти помісячної оплати');
  });

  /**
   * Подарунок - єдина причина лишити пошту просто зараз, і обіцяти його треба біля кнопки.
   * Якщо рядок зникне, людина дізнається про PDF лише з листа, тобто вже після того, як
   * вирішила, залишати пошту чи ні.
   */
  it('обіцяє подарунок просто під кнопкою листа очікування', () => {
    renderWithProviders(<Club />);

    const gift = screen.getByText('Отримай подарунок: 50 фраз, які рятують');
    expect(gift).toBeVisible();
    expect(gift.className).toContain('var(--font-hand)');
  });

  /** The separator the landing page never uses must not creep back in here. */
  it('keeps the middot out of the opening line', () => {
    renderWithProviders(<Club />);

    expect(screen.getByText('Скоро відкриття, лист очікування')).toBeVisible();
    expect(document.body.textContent ?? '').not.toContain('·');
  });
});
