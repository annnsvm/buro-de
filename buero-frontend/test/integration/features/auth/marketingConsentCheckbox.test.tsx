import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import BaseDialog from '@/components/modal/BaseDialog/BaseDialog';
import { i18nReady } from '@/i18n';
import { renderWithProviders } from '../../../utils/renderWithProviders';
import ukTranslation from '@/i18n/locales/uk/translation.json';

/**
 * Згода на розсилку на формі реєстрації.
 *
 * Тут перевіряються не зручності, а дві умови, без яких згода недійсна за DSGVO:
 * галочка не стоїть сама по собі, і без неї форма однаково надсилається. Згода,
 * яку поставили за людину, або згода як умова доступу - це не згода, і виявити
 * таку поломку на проді можна буде хіба що від юриста.
 */
const post = vi.fn();
vi.mock('@/api/apiInstance', () => ({
  apiInstance: {
    post: (...a: unknown[]) => post(...a),
    get: vi.fn(),
  },
}));

const { default: SignUpModalPanel } = await import(
  '@/features/auth/components/SignUpModalPanel'
);

const CONSENT_TEXT = ukTranslation.auth.marketingConsent;

beforeAll(async () => {
  await i18nReady;
});

beforeEach(() => {
  vi.clearAllMocks();
  post.mockResolvedValue({ data: { email: 'new@test.com' } });
});

const draw = () =>
  renderWithProviders(
    <BaseDialog isOpen handleOpenChange={vi.fn()}>
      <SignUpModalPanel onDismiss={vi.fn()} />
    </BaseDialog>,
  );

const fillIn = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.type(screen.getByPlaceholderText(ukTranslation.auth.name), 'Діма');
  await user.type(screen.getByPlaceholderText(ukTranslation.auth.email), 'new@test.com');
  await user.type(
    screen.getByPlaceholderText(ukTranslation.auth.password),
    'SecretPass1',
  );
};

const sentBody = () => post.mock.calls[0][1] as Record<string, unknown>;

describe('згода на розсилку при реєстрації', () => {
  it('показує чекбокс і не відмічає його сам', () => {
    draw();

    const box = screen.getByRole('checkbox');
    /**
     * Назва складається з питання й тексту згоди разом, бо обидва лежать у
     * одній <label>. Читалка екрана озвучує їх підряд, і це правильно: людина
     * чує і пропозицію, і те, на що саме погоджується.
     */
    expect(box).toHaveAccessibleName(
      expect.stringContaining(CONSENT_TEXT) as unknown as string,
    );
    /**
     * Відмічений за замовчуванням чекбокс робить усю згоду недійсною - GDPR,
     * Recital 32, і рішення Суду ЄС у справі Planet49. Зібрані так контакти не
     * можна полагодити заднім числом, тільки перепитати всіх наново, тож ця
     * перевірка захищає не форму, а придатність усієї бази.
     */
    expect(box).not.toBeChecked();
  });

  it('подає згоду питанням, а не самим лише рядком дрібним шрифтом', () => {
    draw();

    /**
     * Галочка лишається порожньою, тож єдине, що відрізняє помічену згоду від
     * непоміченої - як вона виглядає. Питання тут і є тим, що зупиняє око;
     * без нього лишається сірий рядок під паролем, який ніхто не читає.
     */
    expect(
      screen.getByText(ukTranslation.auth.marketingConsentTitle),
    ).toBeInTheDocument();
  });

  it('перемикає галочку кліком по самому питанню', async () => {
    const user = userEvent.setup();
    draw();

    const box = screen.getByRole('checkbox');
    expect(box).not.toBeChecked();

    /**
     * Питання - теж частина пропозиції, тож цілитись у квадратик 16 на 16
     * пікселів людина не повинна. Працює це через обгортання в <label>, а не
     * через onClick, тому той самий клік доступний і з клавіатури.
     */
    await user.click(screen.getByText(ukTranslation.auth.marketingConsentTitle));
    expect(box).toBeChecked();

    await user.click(screen.getByText(ukTranslation.auth.marketingConsentTitle));
    expect(box).not.toBeChecked();
  });

  it('дає зареєструватися без згоди і каже про це серверу прямо', async () => {
    const user = userEvent.setup();
    draw();
    await fillIn(user);
    await user.click(screen.getByRole('button', { name: ukTranslation.auth.signUpButton }));

    await waitFor(() => expect(post).toHaveBeenCalled());
    /**
     * Форма мусить пройти без галочки. Якби згода була обов'язковою, вона
     * перестала б бути добровільною - і разом з тим законною.
     */
    expect(sentBody().marketingConsent).toBe(false);
  });

  it('передає згоду, коли галочку поставили', async () => {
    const user = userEvent.setup();
    draw();
    await fillIn(user);
    await user.click(screen.getByText(CONSENT_TEXT));
    await user.click(screen.getByRole('button', { name: ukTranslation.auth.signUpButton }));

    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(sentBody().marketingConsent).toBe(true);
  });

  it('не шле серверу текст згоди - його фіксує бекенд', async () => {
    const user = userEvent.setup();
    draw();
    await fillIn(user);
    await user.click(screen.getByText(CONSENT_TEXT));
    await user.click(screen.getByRole('button', { name: ukTranslation.auth.signUpButton }));

    await waitFor(() => expect(post).toHaveBeenCalled());
    /**
     * Доказом згоди не може бути рядок, який надіслав сам підписант. Якщо текст
     * колись почне їздити в запиті, запис у базі перестане щось доводити.
     */
    const body = JSON.stringify(sentBody());
    expect(body).not.toContain('Büro.de');
    expect(body).not.toContain(CONSENT_TEXT);
  });
});
