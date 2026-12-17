import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';

import { i18nReady } from '@/i18n';
import { renderWithProviders } from '../../../utils/renderWithProviders';

/**
 * A spoken task that gets checked, drawn inside the block that holds the ones that do not.
 *
 * The thing this file is really for is the pair of promises. Two microphones now sit on one
 * screen and they promise opposite things: the task above keeps your recording so you can listen
 * to yourself next week, the one below deletes it as soon as the words are out of it. Both are
 * true, both are the student's business, and they have to be readable together - which is the
 * whole reason the checked tasks live inside the Sprechen block rather than beside it.
 *
 * The second thing is the header. It called the block ungraded, which was true of every spoken
 * task until one of them started being marked.
 */

const fetchSpeakingTasks = vi.fn();
const uploadSpeakingRecording = vi.fn();
const fetchPracticeVoiceTasks = vi.fn();
const submitVoiceAnswer = vi.fn();

vi.mock('@/api/speakingApi', () => ({
  fetchSpeakingTasks: (...args: unknown[]) => fetchSpeakingTasks(...args),
  uploadSpeakingRecording: (...args: unknown[]) => uploadSpeakingRecording(...args),
}));

vi.mock('@/api/voiceApi', () => ({
  fetchPracticeVoiceTasks: (...args: unknown[]) => fetchPracticeVoiceTasks(...args),
  submitVoiceAnswer: (...args: unknown[]) => submitVoiceAnswer(...args),
}));

const { default: PracticeSpeakingBlock } =
  await import('@/features/course-learning/PracticePanel/PracticeSpeakingBlock');

beforeAll(async () => {
  await i18nReady;
});

const spokenTask = () => ({
  element_id: '2.1.S1',
  task: 'Запишіть 3-4 речення: кому ви сьогодні допомагали.',
  answer_open: false,
  sample_answer: null,
  hints: [],
  recording: null,
});

export const voiceTask = (overrides: Record<string, unknown> = {}) => ({
  element_id: '2.1.V1',
  title: 'Дзвінок до відділу',
  task: 'Зателефонуйте і попросіть перенести зустріч на четвер.',
  persona: 'Frau Berg, керівниця відділу',
  criteria: ['Привітався і назвав себе', 'Попросив перенести зустріч', 'Назвав новий день'],
  max_score: 3,
  attempts_used: 0,
  attempts_per_window: 3,
  can_submit: true,
  attempts_left: 3,
  blocked_reason: null,
  retry_at: null,
  self_check: false,
  sample_answer: null,
  best: null,
  attempts: [],
  ...overrides,
});

describe('a checked spoken task on the page', () => {
  beforeEach(() => {
    fetchSpeakingTasks.mockReset();
    fetchPracticeVoiceTasks.mockReset();
    submitVoiceAnswer.mockReset();
    fetchSpeakingTasks.mockResolvedValue({ tasks: [spokenTask()] });
    fetchPracticeVoiceTasks.mockResolvedValue({ tasks: [voiceTask()], unusable: [] });
  });

  it('draws the task and who answers it', async () => {
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    expect(
      await screen.findByText('Зателефонуйте і попросіть перенести зустріч на четвер.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Frau Berg, керівниця відділу/)).toBeInTheDocument();
  });

  /**
   * Before a word is said, not after the mark.
   *
   * Being marked against a list you were never shown is what makes automatic marking feel
   * arbitrary, and it is the same reason the server sends the criteria with the task.
   */
  it('shows what it marks before anything is recorded', async () => {
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    expect(await screen.findByText('Привітався і назвав себе')).toBeInTheDocument();
    expect(screen.getByText('Попросив перенести зустріч')).toBeInTheDocument();
    /** Listed in the task's own message now, rather than folded away under a tab. */
    expect(screen.getByText('Назвав новий день')).toBeInTheDocument();
  });

  /** The point of the file. */
  it('puts both promises about recordings on the same screen, and they differ', async () => {
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    /** The one that keeps nothing. */
    const deleted = await screen.findByText(/Запис не зберігається/);
    /** The one that keeps the take, on the same screen, said by the block's own intro. */
    const kept = screen.getByText(/Завдання вгорі ви перевіряєте самі за зразком/);

    expect(deleted).toBeInTheDocument();
    expect(kept).toBeInTheDocument();
    expect(deleted.textContent).not.toBe(kept.textContent);
    /**
     * And where the takes live, in its own sentence rather than buried in the one above - said
     * without naming a server, which is a word that means nothing to the person reading it.
     */
    expect(screen.getByText(/Дублі лишаються тільки у вас/)).toBeInTheDocument();
    expect(screen.queryByText(/сервер/i)).toBeNull();
  });

  /**
   * The header stops calling the block ungraded.
   *
   * It still says "за бажанням", because Sprechen is still optional and the lesson's figure has
   * not moved. What it must not keep saying is that nothing here is marked.
   */
  it('no longer calls the block ungraded', async () => {
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    await screen.findByText(/Зателефонуйте/);
    expect(screen.getByText('за бажанням')).toBeInTheDocument();
    expect(screen.queryByText('без оцінки')).not.toBeInTheDocument();
    expect(screen.queryByText(/·/)).not.toBeInTheDocument();
  });

  it('keeps saying it when every task in the block is unmarked', async () => {
    fetchPracticeVoiceTasks.mockResolvedValue({ tasks: [], unusable: [] });
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    expect(await screen.findByText('без оцінки')).toBeInTheDocument();
  });

  /** The numbering continues rather than restarting, because it is one list to the student. */
  it('counts on from the tasks above it', async () => {
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    await screen.findByText(/Зателефонуйте/);
    expect(screen.getByText('01')).toBeInTheDocument();
    /** The thread names its own number instead of wearing it as a card's corner figure. */
    expect(screen.getByText('Завдання 2')).toBeInTheDocument();
  });

  /**
   * jsdom is a browser with no `MediaRecorder`, which is exactly the case worth pinning: the
   * student reads one sentence instead of pressing a button that does nothing.
   */
  it('says plainly when the browser cannot record', async () => {
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    await screen.findByText(/Зателефонуйте/);
    expect(screen.getAllByText(/не вміє записувати звук/i).length).toBeGreaterThan(1);
    expect(
      screen.queryByRole('button', { name: /Надіслати на перевірку/ }),
    ).not.toBeInTheDocument();
  });

  it('names a task whose criteria are not written yet rather than hiding it', async () => {
    fetchPracticeVoiceTasks.mockResolvedValue({
      tasks: [],
      unusable: [{ element_id: '2.1.V2', title: 'Скарга сусідові', reason: 'no_criteria' }],
    });
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    expect(await screen.findByText('Скарга сусідові')).toBeInTheDocument();
    expect(screen.getByText(/ще готується/)).toBeInTheDocument();
  });

  /**
   * A failure here is a line, not a screen. The recorded tasks above loaded and work; taking the
   * block down over the checked ones would remove something that is fine.
   */
  it('keeps the block when the checked tasks cannot be loaded', async () => {
    /** Shaped like an axios failure with nothing to say, so the screen's own words are used. */
    fetchPracticeVoiceTasks.mockRejectedValue({ response: { data: {} } });
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    /** Awaited, not read: the line appears when the request answers, not when the block draws. */
    expect(
      await screen.findByText(/Не вдалося завантажити завдання з перевіркою/),
    ).toBeInTheDocument();
    expect(screen.getByText(/кому ви сьогодні допомагали/)).toBeInTheDocument();
  });

  /** How many goes are left, and how many there were: the allowance does not refill. */
  it('says how many checks are left before anything is sent', async () => {
    fetchPracticeVoiceTasks.mockResolvedValue({
      tasks: [voiceTask({ attempts_used: 1, attempts_left: 2 })],
      unusable: [],
    });
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    expect(await screen.findByText(/Залишилось перевірок: 2 з 3/)).toBeInTheDocument();
  });

  /**
   * A spent allowance opens the sample, and the server decides that: it arrives null otherwise.
   * Waiting out the thirty-second pause is not "nothing else to offer".
   */
  it('shows the sample only when the server sends one', async () => {
    fetchPracticeVoiceTasks.mockResolvedValue({
      tasks: [
        voiceTask({
          can_submit: false,
          blocked_reason: 'used_up',
          attempts_left: 0,
          sample_answer: 'Guten Tag, hier spricht Anna Koval.',
        }),
      ],
      unusable: [],
    });
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    const sample = await screen.findByText('Guten Tag, hier spricht Anna Koval.');
    expect(sample).toBeInTheDocument();
    expect(screen.getByText(/використали всі перевірки/)).toBeInTheDocument();
  });

  it('keeps the sample closed while there are goes left', async () => {
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    await screen.findByText(/Зателефонуйте/);
    /** The recorded task's own folder is closed too, until it has a recording to compare. */
    expect(screen.queryAllByText('Зразкова відповідь')).toHaveLength(0);
  });
});

/** The earlier mark is still readable when the student comes back to the task. */
describe('coming back to a task that was already marked', () => {
  beforeEach(() => {
    fetchSpeakingTasks.mockReset();
    fetchPracticeVoiceTasks.mockReset();
    fetchSpeakingTasks.mockResolvedValue({ tasks: [spokenTask()] });
    fetchPracticeVoiceTasks.mockResolvedValue({
      tasks: [
        voiceTask({
          attempts_used: 1,
          attempts_left: 2,
          best: {
            score: 2,
            max_score: 3,
            assessment: {
              criteria: [
                { n: 1, point: 1, comment: '' },
                { n: 2, point: 1, comment: '' },
                { n: 3, point: 0, comment: 'Новий день не прозвучав.' },
              ],
              corrections: [],
              reply: 'Gut, dann sehen wir uns am Donnerstag.',
              praise: 'Чітко і ввічливо.',
              summary: '',
            },
            transcript: 'Guten Tag, hier spricht Anna. Können wir den Termin verschieben?',
            reply_text: 'Gut, dann sehen wir uns am Donnerstag.',
            submitted_at: '2026-12-15T10:00:00.000Z',
          },
        }),
      ],
      unusable: [],
    });
  });

  it('shows the mark, the reply and what the machine heard', async () => {
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    expect(await screen.findByText('2 з 3 балів')).toBeInTheDocument();
    expect(screen.getByText('Gut, dann sehen wir uns am Donnerstag.')).toBeInTheDocument();
    expect(
      screen.getByText('Guten Tag, hier spricht Anna. Können wir den Termin verschieben?'),
    ).toBeInTheDocument();
  });

  /**
   * The transcript is not an aside. The checker read those words and not the recording, so a
   * student looking at a lost point can see whether they said it wrong or it was heard wrong.
   */
  it('says what the transcript is for, and that pronunciation is not marked', async () => {
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    /** The transcript is the student's own message now, so what is pinned is what it is for. */
    expect(await screen.findByText(/Guten Tag, hier spricht Anna/)).toBeInTheDocument();
    expect(screen.getByText(/Вимову, наголос та інтонацію вона не оцінює/)).toBeInTheDocument();
  });

  /** A criterion that earned its point is a tick; the one that did not says why. */
  it('explains only the point that was lost', async () => {
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    /**
     * Every criterion is in the answer now, ticked or crossed, which is what a student asked to
     * speak again needs to see. Only the one that was lost carries a reason: a sentence under a
     * point that was earned is noise, and three of them bury the one that matters.
     */
    const reason = await screen.findByText('Новий день не прозвучав.');
    const lost = reason.closest('li') as HTMLElement;
    expect(within(lost).getByText(/Назвав новий день/)).toBeInTheDocument();

    const earned = screen.getAllByText(/Привітався і назвав себе/);
    expect(earned.length).toBeGreaterThan(0);
    for (const line of earned) {
      expect(line.closest('li')?.textContent).not.toContain('Новий день не прозвучав.');
    }
  });

  /**
   * The reply was voiced when it was sent, if it was voiced at all, and nothing was stored. So
   * coming back, it is read rather than heard - and the screen says so instead of showing a
   * player that would have nothing to play.
   */
  it('reads the reply back rather than playing it', async () => {
    const { container } = renderWithProviders(
      <PracticeSpeakingBlock courseMaterialId="practice-1" />,
    );

    await screen.findByText('Gut, dann sehen wir uns am Donnerstag.');
    expect(screen.getByText(/Цього разу без голосу/)).toBeInTheDocument();
    expect(container.querySelectorAll('audio')).toHaveLength(0);
  });
});

/**
 * A lesson whose Sprechen block is only checked tasks - which is what the new lessons look like.
 *
 * With nothing above to tell them apart from, the heading and the promise belong at the top of
 * the block rather than under a second heading halfway down. The promise itself is the part that
 * must not fall through the gap: a screen that deletes the recording and never says so is worse
 * than one that says it twice.
 */
describe('a block with nothing but checked tasks', () => {
  beforeEach(() => {
    fetchSpeakingTasks.mockReset();
    fetchPracticeVoiceTasks.mockReset();
    submitVoiceAnswer.mockReset();
    fetchSpeakingTasks.mockResolvedValue({ tasks: [] });
    fetchPracticeVoiceTasks.mockResolvedValue({ tasks: [voiceTask()], unusable: [] });
  });

  it('makes the promise once, at the top, in the block it belongs to', async () => {
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    await screen.findByText(/Зателефонуйте/);
    expect(screen.getAllByText(/Запис не зберігається/)).toHaveLength(1);
    /** The promise that belongs to tasks that are not here is not made. */
    expect(screen.queryByText(/Завдання вгорі ви перевіряєте самі за зразком/)).toBeNull();
    expect(screen.queryByText(/порівняйте зі зразком/)).toBeNull();
  });

  it('draws no second heading over a block with one half', async () => {
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    await screen.findByText(/Зателефонуйте/);
    expect(screen.getByRole('heading', { name: 'Sprechen' })).toBeInTheDocument();
    expect(screen.queryByText('Завдання з перевіркою')).toBeNull();
  });

  it('says it is empty only when it really is', async () => {
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    await screen.findByText(/Зателефонуйте/);
    expect(screen.queryByText(/Усних завдань у цьому уроці немає/)).toBeNull();
  });
});

/**
 * The head of each conversation.
 *
 * It used to lead with "Завдання 1" and put the person underneath it, which reads as a form with
 * a name attached. A chat leads with the person.
 */
describe('the head of a conversation', () => {
  beforeEach(() => {
    fetchSpeakingTasks.mockReset();
    fetchPracticeVoiceTasks.mockReset();
    submitVoiceAnswer.mockReset();
    fetchSpeakingTasks.mockResolvedValue({ tasks: [] });
    fetchPracticeVoiceTasks.mockResolvedValue({
      tasks: [voiceTask({ persona: 'Max, ваш друг' })],
      unusable: [],
    });
  });

  it('leads with who is writing', async () => {
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    expect(await screen.findByText('Max, ваш друг')).toBeInTheDocument();
    expect(screen.getByText('пише вам')).toBeInTheDocument();
  });

  /** The number is still there - it is how a student counts their way through the practice. */
  it('keeps the task number without leading with it', async () => {
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    expect(await screen.findByText('Завдання 1')).toBeInTheDocument();
  });

  /** A task nobody plays answers for Büro, so the circle is never blank. */
  it('names the school when the task has no character', async () => {
    fetchPracticeVoiceTasks.mockResolvedValue({
      tasks: [voiceTask({ persona: null })],
      unusable: [],
    });
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    expect(await screen.findByText('Büro')).toBeInTheDocument();
  });
});
