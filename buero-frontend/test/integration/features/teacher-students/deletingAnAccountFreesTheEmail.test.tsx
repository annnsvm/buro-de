import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { i18nReady } from '@/i18n';
import { renderWithProviders } from '../../../utils/renderWithProviders';

/**
 * Кнопка видалення акаунта у вчительському списку.
 *
 * Перевіряється не те, що кнопка є, а те, що вона не спрацьовує сама: запит
 * іде лише після підтвердження, і йде саме за тим студентом, на чийому рядку
 * натиснули. Промахнутися по сусідньому рядку в довгій таблиці - найлегша
 * помилка, яку тут можна зробити, і найдорожча.
 */
const get = vi.fn();
const del = vi.fn();
vi.mock('@/api/apiInstance', () => ({
  apiInstance: {
    get: (...a: unknown[]) => get(...a),
    post: vi.fn(),
    delete: (...a: unknown[]) => del(...a),
  },
}));

const { default: TeacherStudentsPage } = await import(
  '@/pages/TeacherStudentsPage/TeacherStudentsPage'
);

const ANNA = {
  id: 'student-anna',
  email: 'anna@gmail.com',
  name: 'Анна',
  registered_at: '2026-04-11T10:00:00.000Z',
  courses: [],
};
const BORYS = {
  id: 'student-borys',
  email: 'borys@gmail.com',
  name: 'Борис',
  registered_at: '2026-04-12T10:00:00.000Z',
  courses: [],
};

beforeAll(async () => {
  await i18nReady;
});

beforeEach(() => {
  vi.clearAllMocks();
  get.mockImplementation((url: string) =>
    url === '/students'
      ? Promise.resolve({ data: [ANNA, BORYS] })
      : Promise.resolve({ data: [] }),
  );
  del.mockResolvedValue({ data: { freed_email: 'borys@gmail.com' } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const confirmWith = (answer: boolean) => {
  const confirm = vi.fn().mockReturnValue(answer);
  vi.stubGlobal('confirm', confirm);
  return confirm;
};

const draw = () =>
  renderWithProviders(<TeacherStudentsPage />, {
    preloadedState: {
      user: {
        currentUser: { id: 't1', email: 'anna@buro-de.com', role: 'teacher' },
        status: 'idle',
        error: null,
      },
    } as never,
  });

const deleteButtonFor = async (email: string) => {
  const cell = await screen.findByText(email);
  const row = cell.closest('tr');
  if (!row) throw new Error(`немає рядка для ${email}`);
  const button = Array.from(row.querySelectorAll('button')).find((b) =>
    b.textContent?.includes('Видалити акаунт'),
  );
  if (!button) throw new Error(`немає кнопки видалення для ${email}`);
  return button;
};

describe('видалення акаунта студента', () => {
  it('у кожного студента є своя кнопка видалення', async () => {
    draw();

    await screen.findByText('anna@gmail.com');

    expect(await deleteButtonFor('anna@gmail.com')).toBeInTheDocument();
    expect(await deleteButtonFor('borys@gmail.com')).toBeInTheDocument();
  });

  it('нічого не видаляє, поки не підтвердили', async () => {
    confirmWith(false);
    draw();

    await userEvent.click(await deleteButtonFor('borys@gmail.com'));

    expect(del).not.toHaveBeenCalled();
  });

  it('питає перед видаленням і називає адресу вголос', async () => {
    const confirm = confirmWith(false);
    draw();

    await userEvent.click(await deleteButtonFor('borys@gmail.com'));

    expect(confirm).toHaveBeenCalledWith(
      expect.stringContaining('borys@gmail.com'),
    );
  });

  it('видаляє того студента, на чиєму рядку натиснули', async () => {
    confirmWith(true);
    draw();

    await userEvent.click(await deleteButtonFor('borys@gmail.com'));

    await waitFor(() => expect(del).toHaveBeenCalledTimes(1));
    expect(del).toHaveBeenCalledWith('/students/student-borys');
  });

  it('каже, яка саме пошта звільнилася', async () => {
    confirmWith(true);
    draw();

    await userEvent.click(await deleteButtonFor('borys@gmail.com'));

    const notice = await screen.findByRole('status');
    expect(notice).toHaveTextContent('borys@gmail.com');
    expect(notice).toHaveTextContent('вільна');
  });

  it('перечитує список після видалення', async () => {
    confirmWith(true);
    draw();
    await screen.findByText('borys@gmail.com');
    const before = get.mock.calls.filter(([url]) => url === '/students').length;

    await userEvent.click(await deleteButtonFor('borys@gmail.com'));

    await waitFor(() => {
      const after = get.mock.calls.filter(([url]) => url === '/students').length;
      expect(after).toBe(before + 1);
    });
  });

  it('показує причину відмови, а не мовчить', async () => {
    confirmWith(true);
    del.mockRejectedValue({
      response: { data: { message: 'Видаляти можна лише акаунти студентів' } },
    });
    draw();

    await userEvent.click(await deleteButtonFor('borys@gmail.com'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Видаляти можна лише акаунти студентів',
    );
  });
});
