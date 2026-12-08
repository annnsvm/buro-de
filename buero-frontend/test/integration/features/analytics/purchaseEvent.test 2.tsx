import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import SuccessPurchase from '@/pages/SuccessPurchase/SuccessPurchase';
import { i18nReady } from '@/i18n';
import { TEST_API_BASE_URL } from '../../../constants';
import { server } from '../../../mocks/server';
import { renderWithProviders } from '../../../utils/renderWithProviders';

/**
 * The Purchase event Meta Ads is judged on.
 *
 * It decides what a campaign appears to have earned and what each sale appears to have
 * cost, so the two ways it goes wrong both cost real money: sent twice and the course
 * looks twice as profitable as it is, sent for an unpaid order and the campaign is being
 * optimised towards people who did not buy.
 *
 * Which is why this page never decides to send it. The server answers `sync-checkout`
 * with a `purchase` field exactly once per paid order - after WayForPay has confirmed the
 * money - and the page's whole job is to pass that on and not improvise. These tests say
 * so from the page's side: the same reply shapes the server can send, and what reaches
 * the pixel for each.
 */
const ORDER = 'bd-1755600000000-1a2b3c4d';

const replyWith = (body: Record<string, unknown>) => {
  server.use(
    http.post(`${TEST_API_BASE_URL}/subscriptions/sync-checkout`, () =>
      HttpResponse.json(body),
    ),
  );
};

const drawSuccessPage = () =>
  renderWithProviders(<SuccessPurchase />, {
    initialEntries: [`/purchase/success?orderReference=${ORDER}`],
  });

describe('telling Meta Ads about a purchase', () => {
  let fbq: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    await i18nReady;
    fbq = vi.fn();
    window.fbq = fbq as unknown as MetaPixelFbq;
  });

  afterEach(() => {
    delete window.fbq;
  });

  describe('when the server confirms the payment and has not reported it yet', () => {
    beforeEach(() => {
      replyWith({
        ok: true,
        status: 'paid',
        purchase: { value: 69, currency: 'EUR', order_reference: ORDER },
      });
    });

    it('sends Purchase with the sum and the currency that were paid', async () => {
      drawSuccessPage();

      await waitFor(() => {
        expect(fbq).toHaveBeenCalledWith(
          'track',
          'Purchase',
          { value: 69, currency: 'EUR' },
          expect.anything(),
        );
      });
    });

    /** So that a duplicate arriving by any route is still only one sale to Meta. */
    it('tags it with the order, as the event id', async () => {
      drawSuccessPage();

      await waitFor(() => {
        expect(fbq).toHaveBeenCalledWith(
          'track',
          'Purchase',
          expect.anything(),
          { eventID: ORDER },
        );
      });
    });

    it('sends it once, not once per render', async () => {
      drawSuccessPage();

      await waitFor(() => {
        expect(fbq).toHaveBeenCalledTimes(1);
      });
      /** Long enough for the poll to have come round again had it been going to. */
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(fbq).toHaveBeenCalledTimes(1);
    });

    it('still shows the student their course is open', async () => {
      drawSuccessPage();

      expect(await screen.findByText(/Order Confirmed/i)).toBeInTheDocument();
    });
  });

  /**
   * The same order a second time: a refresh, a second tab, or the link out of the
   * browser's history. The payment is still paid, so the page must still say so - and
   * must not count the sale again.
   */
  describe('when the payment was already reported', () => {
    beforeEach(() => {
      replyWith({ ok: true, status: 'paid' });
    });

    it('sends nothing', async () => {
      drawSuccessPage();

      await screen.findByText(/Order Confirmed/i);
      expect(fbq).not.toHaveBeenCalled();
    });

    it('still confirms the purchase to the student', async () => {
      drawSuccessPage();

      expect(await screen.findByText(/Order Confirmed/i)).toBeInTheDocument();
    });
  });

  describe('when the payment did not go through', () => {
    it('sends nothing for a declined payment', async () => {
      replyWith({ ok: false, status: 'failed' });
      drawSuccessPage();

      await screen.findByText(/Payment was not completed/i);
      expect(fbq).not.toHaveBeenCalled();
    });

    /** Nothing has been decided yet, so there is nothing to count. */
    it('sends nothing while the payment is still being processed', async () => {
      replyWith({ ok: false, status: 'pending' });
      drawSuccessPage();

      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(fbq).not.toHaveBeenCalled();
    });
  });

  /**
   * The success address typed in or kept as a bookmark, with no order to go with it.
   *
   * The page asks the server nothing, so there is nothing it could report - and the card
   * shows nothing either, because it only draws itself for someone who actually came back
   * from a payment. That guard was already here; this holds it in place, since it is what
   * stops the confirmation being something anyone can summon by knowing the address.
   */
  describe('when the page is opened without an order', () => {
    it('sends nothing', async () => {
      renderWithProviders(<SuccessPurchase />, {
        initialEntries: ['/purchase/success'],
      });

      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(fbq).not.toHaveBeenCalled();
    });

    it('does not confirm a purchase that cannot be shown to have happened', async () => {
      renderWithProviders(<SuccessPurchase />, {
        initialEntries: ['/purchase/success'],
      });

      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(screen.queryByText(/Order Confirmed/i)).not.toBeInTheDocument();
    });
  });

  /** On localhost the pixel was never installed, and the page must not care. */
  it('confirms the purchase even where there is no pixel', async () => {
    delete window.fbq;
    replyWith({
      ok: true,
      status: 'paid',
      purchase: { value: 69, currency: 'EUR', order_reference: ORDER },
    });

    drawSuccessPage();

    expect(await screen.findByText(/Order Confirmed/i)).toBeInTheDocument();
  });
});
