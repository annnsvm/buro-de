import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Route, Routes } from 'react-router-dom';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import PrivateGuard from '@/components/guards/PrivateGuard/PrivateGuard';
import LogoutConfirmModal from '@/features/auth/components/LogoutConfirmModal';
import { i18nReady } from '@/i18n';
import { TEST_API_BASE_URL } from '../../../constants';
import { server } from '../../../mocks/server';
import { renderWithProviders } from '../../../utils/renderWithProviders';

/**
 * The address in the letter has to survive the sign-in.
 *
 * Every letter that matters carries a link to one course: the teacher opened access, or
 * the payment went through. Those links are opened from an inbox, in whatever browser
 * the mail app happens to use, which usually holds no session. The guard sends the
 * student to the home page - and until now that was the end of it, because the
 * destination it recorded in `state.from` was read by nothing at all.
 *
 * What these tests hold in place is that the destination is handed to the sign-in
 * dialog, which already knows how to go there afterwards.
 */

beforeAll(async () => {
  await i18nReady;
});

const signedOut = { auth: { isAuthenticated: false, status: 'idle' as const, error: null } };
const signedIn = { auth: { isAuthenticated: true, status: 'succeeded' as const, error: null } };

const app = (
  <Routes>
    <Route path="/" element={<p>landing page</p>} />
    <Route path="/courses" element={<p>catalogue</p>} />
    <Route
      path="/courses/:courseId"
      element={
        <PrivateGuard>
          <p>the course itself</p>
        </PrivateGuard>
      }
    />
    <Route
      path="/my-learning"
      element={
        <PrivateGuard>
          <p>my learning</p>
        </PrivateGuard>
      }
    />
  </Routes>
);

describe('opening a course link from an email', () => {
  it('offers the way in instead of a silent bounce to the landing page', async () => {
    const { store } = renderWithProviders(app, {
      preloadedState: signedOut,
      initialEntries: ['/courses/a1-grundkurs'],
    });

    await waitFor(() => {
      expect(store.getState().ui.globalModal.type).toBe('login');
    });
  });

  /** The whole point: the course, not the home page, is where sign-in leads. */
  it('keeps the course as the destination', async () => {
    const { store } = renderWithProviders(app, {
      preloadedState: signedOut,
      initialEntries: ['/courses/a1-grundkurs'],
    });

    await waitFor(() => {
      expect(store.getState().ui.globalModal).toMatchObject({
        type: 'login',
        redirectTo: '/courses/a1-grundkurs',
      });
    });
  });

  /** A link may carry more than a path, and the rest of it is part of the address. */
  it('keeps the query string too', async () => {
    const { store } = renderWithProviders(app, {
      preloadedState: signedOut,
      initialEntries: ['/courses/a1-grundkurs?utm_source=email'],
    });

    await waitFor(() => {
      expect(store.getState().ui.globalModal).toMatchObject({
        redirectTo: '/courses/a1-grundkurs?utm_source=email',
      });
    });
  });

  /** Club members come from Telegram, mostly without an account: sign-up first. */
  it('opens sign-up for a lesson link from the club', async () => {
    const { store } = renderWithProviders(app, {
      preloadedState: signedOut,
      initialEntries: ['/courses/a1-grundkurs?lesson=m1&from=club'],
    });

    await waitFor(() => {
      expect(store.getState().ui.globalModal).toMatchObject({
        type: 'signup',
        redirectTo: '/courses/a1-grundkurs?lesson=m1&from=club',
      });
    });
  });

  it('shows the landing page underneath, not the guarded one', async () => {
    renderWithProviders(app, {
      preloadedState: signedOut,
      initialEntries: ['/courses/a1-grundkurs'],
    });

    expect(await screen.findByText('landing page')).toBeInTheDocument();
    expect(screen.queryByText('the course itself')).not.toBeInTheDocument();
  });

  /** A student who is already signed in sees the course and is asked for nothing. */
  it('lets a signed-in student straight through', async () => {
    const { store } = renderWithProviders(app, {
      preloadedState: signedIn,
      initialEntries: ['/courses/a1-grundkurs'],
    });

    expect(await screen.findByText('the course itself')).toBeInTheDocument();
    expect(store.getState().ui.globalModal.type).toBeNull();
  });
});

/**
 * Walking out of your own account is not a request to come back in.
 *
 * The guard now answers an unauthenticated student on a guarded page with the sign-in
 * dialog, which is right for an expired session and wrong for a deliberate sign-out.
 * The difference is made by leaving the guarded page first.
 */
describe('signing out from a guarded page', () => {
  it('does not answer the sign-out with a sign-in dialog', async () => {
    server.use(
      http.post(`${TEST_API_BASE_URL}/auth/logout`, () => HttpResponse.json({})),
    );

    const { store } = renderWithProviders(
      <>
        {app}
        <LogoutConfirmModal isOpen handleOpenChange={vi.fn()} />
      </>,
      { preloadedState: signedIn, initialEntries: ['/my-learning'] },
    );

    await userEvent.click(await screen.findByRole('button', { name: /вийти|log out|sign out/i }));

    await waitFor(() => {
      expect(store.getState().auth.isAuthenticated).toBe(false);
    });
    expect(store.getState().ui.globalModal.type).toBeNull();
  });

  it('leaves the student on the catalogue', async () => {
    server.use(
      http.post(`${TEST_API_BASE_URL}/auth/logout`, () => HttpResponse.json({})),
    );

    renderWithProviders(
      <>
        {app}
        <LogoutConfirmModal isOpen handleOpenChange={vi.fn()} />
      </>,
      { preloadedState: signedIn, initialEntries: ['/my-learning'] },
    );

    await userEvent.click(await screen.findByRole('button', { name: /вийти|log out|sign out/i }));

    expect(await screen.findByText('catalogue')).toBeInTheDocument();
  });
});
