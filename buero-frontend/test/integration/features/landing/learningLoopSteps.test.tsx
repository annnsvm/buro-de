import { describe, expect, it, beforeAll } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import LearningLoop from '@/features/landing/LearningLoop';
import { i18nReady } from '@/i18n';
import { renderWithProviders } from '../../../utils/renderWithProviders';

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

const tabs = () => within(screen.getByRole('tablist')).getAllByRole('tab');

describe('Блок «Як це працює»', () => {
  /** П'ять кроків курсу, і перший відкритий одразу: порожня панель нічого не пояснює. */
  it("малює п'ять кроків і відкриває перший", async () => {
    renderWithProviders(<LearningLoop />);
    await screen.findByRole('tablist');

    expect(tabs().map((tab) => tab.textContent)).toEqual([
      expect.stringContaining('Дивись'),
      expect.stringContaining('Практикуй'),
      expect.stringContaining('Говори'),
      expect.stringContaining('Пиши'),
      expect.stringContaining('Повторюй'),
    ]);
    expect(tabs()[0]).toHaveAttribute('aria-selected', 'true');
    const panel = screen.getByRole('tabpanel');
    expect(
      within(panel).getByRole('button', { name: 'Увімкнути приклад уроку' }),
    ).toBeInTheDocument();
    // Конспект видно одразу: з уроку лишається те, що можна забрати з собою.
    expect(within(panel).getByText('Конспект уроку')).toBeInTheDocument();
  });

  /**
   * Говоріння і письмо - те, чого немає у відеокурсі, і єдина причина, чому блок
   * переписали. Якщо панелі колись спорожніють, тест має впасти тут, а не на сторінці.
   */
  it('показує розбір усної відповіді на кроці «Говори»', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LearningLoop />);
    await screen.findByRole('tablist');

    await user.click(tabs()[2]);

    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getByText('Розбір помилок')).toBeInTheDocument();
    // Двічі: надписом над закресленим словом і списком під реченням для вузького екрана.
    expect(within(panel).getAllByText('habe ich')).toHaveLength(2);
    expect(within(panel).getByText('Відповідає: Frau Berg')).toBeInTheDocument();
  });

  it('показує лист і те, що його перевірила платформа, на кроці «Пиши»', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LearningLoop />);
    await screen.findByRole('tablist');

    await user.click(tabs()[3]);

    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getByText('Твій лист')).toBeInTheDocument();
    expect(
      within(panel).getByText('Sehr geehrte Frau Berg Ich schreibe Ihnen wegen des Termins.'),
    ).toBeInTheDocument();
    expect(within(panel).getByText('Платформа перевірила лист')).toBeInTheDocument();
    expect(within(panel).getByText('7 з 8 балів')).toBeInTheDocument();
    expect(within(panel).getByText('Мета листа зрозуміла')).toBeInTheDocument();
    expect(within(panel).getByText('Що виправити')).toBeInTheDocument();
  });

  /** Три блоки вправ усередині кроку теж клікаються - так вони стоять і в уроці. */
  it('перемикає Grammatik, Lesen і Hören усередині кроку «Практикуй»', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LearningLoop />);
    await screen.findByRole('tablist');

    await user.click(tabs()[1]);
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getByText('Ich ___ einen Kaffee, bitte.')).toBeInTheDocument();

    await user.click(within(panel).getByRole('button', { name: 'Hören' }));
    expect(within(panel).getByText('Was bestellt die Frau?')).toBeInTheDocument();
  });

  /**
   * Вправа у прев'ю справді розв'язується: варіант натискається і каже, правильний він
   * чи ні. Показувати правильну відповідь до натискання не можна - це був би розв'язок,
   * а не вправа.
   */
  it('відповідає на натиснутий варіант у вправі', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LearningLoop />);
    await screen.findByRole('tablist');

    await user.click(tabs()[1]);
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).queryByText('Правильно')).not.toBeInTheDocument();

    await user.click(within(panel).getByRole('button', { name: 'nimmst' }));
    expect(within(panel).getByText('Неправильно')).toBeInTheDocument();
    expect(within(panel).getByText('Правильно')).toBeInTheDocument();
  });

  /** «Далі» веде далі: спершу наступною вправою, а з останньої - наступним кроком. */
  it('перемикає вправи кнопкою «Далі», а з останньої переходить на крок «Говори»', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LearningLoop />);
    await screen.findByRole('tablist');

    await user.click(tabs()[1]);
    const panel = screen.getByRole('tabpanel');

    await user.click(within(panel).getByRole('button', { name: /Далі/ }));
    expect(within(panel).getByText('Wann ist das Café geschlossen?')).toBeInTheDocument();

    await user.click(within(panel).getByRole('button', { name: /Далі/ }));
    expect(within(panel).getByText('Was bestellt die Frau?')).toBeInTheDocument();

    await user.click(within(panel).getByRole('button', { name: /Далі/ }));
    expect(tabs()[2]).toHaveAttribute('aria-selected', 'true');
  });

  /** Словник тут той самий, що був окремим блоком сторінки: його перевертають. */
  it('дає перевернути картку словника на кроці «Повторюй»', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LearningLoop />);
    await screen.findByRole('tablist');

    await user.click(tabs()[4]);
    const panel = screen.getByRole('tabpanel');

    const card = within(panel).getByRole('button', { name: /Перевернути картку/ });
    expect(card).toHaveAttribute('aria-pressed', 'false');

    await user.click(card);
    expect(card).toHaveAttribute('aria-pressed', 'true');
  });

  /** Це перемикач, тож з клавіатури він має поводитися як перемикач. */
  it('ходить між кроками стрілками', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LearningLoop />);
    await screen.findByRole('tablist');

    tabs()[0].focus();
    await user.keyboard('{ArrowDown}');

    expect(tabs()[1]).toHaveAttribute('aria-selected', 'true');
    expect(tabs()[1]).toHaveFocus();
  });

  /** Квізи з кроків прибрані навмисно: їх більше не обіцяємо як частину системи. */
  it('не обіцяє квізів', async () => {
    renderWithProviders(<LearningLoop />);
    await screen.findByRole('tablist');

    expect(screen.queryByText(/[Кк]віз/)).not.toBeInTheDocument();
  });
});
