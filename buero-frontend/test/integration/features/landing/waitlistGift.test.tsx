import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeAll, describe, expect, it } from 'vitest';

import { WaitlistDialog } from '@/features/waitlist';
import { LEAD_MAGNET_URL } from '@/helpers/leadMagnet';
import { i18nReady } from '@/i18n';
import { TEST_API_BASE_URL } from '../../../constants';
import { server } from '../../../mocks/server';
import { renderWithProviders } from '../../../utils/renderWithProviders';

/**
 * Пошта в обмін на щось у руки.
 *
 * «Повідомимо, коли вийде» - це прохання зробити послугу сайту. Людина погоджується
 * частіше, коли одразу отримує щось своє, тому обіцянка PDF стоїть ще до поля пошти, а
 * посилання з'являється в тому ж вікні відразу після надсилання - не листом, якого треба
 * чекати й шукати в спамі.
 */
beforeAll(async () => {
  await i18nReady;
});

const open = async () => {
  const user = userEvent.setup();
  renderWithProviders(
    <WaitlistDialog
      topic="club"
      source="home-club"
      label="Приєднатися"
      buttonClassName=""
      title="Повідомимо, коли відкриється клуб"
    />,
  );
  await user.click(screen.getByRole('button', { name: 'Приєднатися' }));
  return user;
};

describe('the waitlist gift', () => {
  it('shows the gift before asking for the address, and shows it at a glance', async () => {
    await open();

    expect(await screen.findByText('Повідомимо, коли відкриється клуб')).toBeVisible();
    expect(screen.getByText('Подарунок за пошту')).toBeVisible();
    expect(screen.getByText('Фрази, які рятують')).toBeVisible();
    /** Плашки, а не абзац: саме це відрізняє «видно» від «треба читати». */
    expect(screen.getByText('Amt і Jobcenter')).toBeVisible();
    expect(screen.getByText('Лікар і Termin')).toBeVisible();
    expect(screen.queryByRole('link', { name: /PDF/ })).toBeNull();
  });

  it('hands the file over as soon as the address is sent', async () => {
    let sent: unknown = null;
    server.use(
      http.post(`${TEST_API_BASE_URL}/waitlist`, async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json({ status: 'joined' });
      }),
    );

    const user = await open();
    await user.type(await screen.findByLabelText(/пошт/i), 'anna@example.com');
    await user.click(screen.getByRole('button', { name: 'Повідомити мене' }));

    const download = await screen.findByRole('link', { name: 'Забрати PDF із фразами' });
    expect(download).toHaveAttribute('href', LEAD_MAGNET_URL);
    expect(download).toHaveAttribute('download');
    await waitFor(() =>
      expect(sent).toMatchObject({ email: 'anna@example.com', topic: 'club' }),
    );
  });

  /** Невдале надсилання не має віддавати подарунок: пошти ми не отримали. */
  it('keeps the file back when the address did not reach us', async () => {
    server.use(
      http.post(`${TEST_API_BASE_URL}/waitlist`, () => HttpResponse.error()),
    );

    const user = await open();
    await user.type(await screen.findByLabelText(/пошт/i), 'anna@example.com');
    await user.click(screen.getByRole('button', { name: 'Повідомити мене' }));

    expect(await screen.findByText(/Не вийшло зберегти/)).toBeVisible();
    expect(screen.queryByRole('link', { name: /PDF/ })).toBeNull();
  });
});
