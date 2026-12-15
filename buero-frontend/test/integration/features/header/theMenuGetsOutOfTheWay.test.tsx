import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';

import HeaderMobileMenu from '@/components/layout/Header/HeaderMobileMenu';
import { i18nReady } from '@/i18n';
import { openGlobalModal } from '@/redux/slices/ui/uiSlice';
import { renderWithProviders } from '../../../utils/renderWithProviders';

/**
 * On a phone, registration starts inside the burger menu and has to end outside it.
 *
 * The sign-in and sign-up buttons have no other home on a small screen, so the menu is
 * always open when a student registers. Signing up then sends them to the catalogue -
 * and the menu used to close only when the path changed, which is no help at all to the
 * student who was already on the catalogue when they registered. Same path, no change,
 * menu still spread across the page.
 *
 * What it looked like from outside: registering on a phone opens the side menu. What it
 * was: registering on a phone never closed it.
 */

beforeAll(async () => {
  await i18nReady;
});

/**
 * The menu's open state lives in the header, so the test has to hold it the same way.
 *
 * It starts closed and is opened on purpose, because the menu closes itself the moment
 * it is mounted on a path - starting it open would be a state the app never reaches.
 */
const Harness = ({ pathname }: { pathname: string }) => {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <p>{isOpen ? 'menu is open' : 'menu is closed'}</p>
      <button type="button" onClick={() => setIsOpen(true)}>
        tap the burger
      </button>
      <HeaderMobileMenu
        isOpen={isOpen}
        setIsOpen={setIsOpen}
        isLight={false}
        pathname={pathname}
        className=""
      />
    </>
  );
};

/** Opens the menu the way a student does, and proves it is open before going on. */
const openTheMenu = async (getByText: (t: string) => HTMLElement) => {
  await userEvent.click(screen.getByRole('button', { name: 'tap the burger' }));
  await waitFor(() => expect(getByText('menu is open')).toBeInTheDocument());
};

describe('the burger menu when a dialog opens over it', () => {
  /**
   * The path here is the catalogue, which is also where signing up lands, so nothing
   * about the location changes from start to finish. That is the reported case.
   */
  it('gets out of the way when registration opens, on the page it will land on', async () => {
    const { store, getByText } = renderWithProviders(<Harness pathname="/courses" />, {
      initialEntries: ['/courses'],
    });
    await openTheMenu(getByText);

    act(() => {
      store.dispatch(openGlobalModal({ type: 'signup' }));
    });

    await waitFor(() => {
      expect(getByText('menu is closed')).toBeInTheDocument();
    });
  });

  it('does the same for the sign-in dialog', async () => {
    const { store, getByText } = renderWithProviders(<Harness pathname="/" />, {
      initialEntries: ['/'],
    });
    await openTheMenu(getByText);

    act(() => {
      store.dispatch(openGlobalModal({ type: 'login' }));
    });

    await waitFor(() => {
      expect(getByText('menu is closed')).toBeInTheDocument();
    });
  });

  /** With no dialog open the menu is left alone; closing it is the student's business. */
  it('stays open while nothing is covering it', async () => {
    const { getByText } = renderWithProviders(<Harness pathname="/courses" />, {
      initialEntries: ['/courses'],
    });
    await openTheMenu(getByText);

    await new Promise((resolve) => setTimeout(resolve, 250));

    expect(getByText('menu is open')).toBeInTheDocument();
  });
});
