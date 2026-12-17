import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { i18nReady } from '@/i18n';
import { installFakeRecorder, type FakeRecorder } from '../../../utils/fakeRecorder';
import { renderWithProviders } from '../../../utils/renderWithProviders';

/**
 * What happens to the task between one check and the next.
 *
 * Three goes are the whole allowance and they do not refill, so the two moments that decide
 * whether a student gets to use them are both here: the pause straight after a check, and the
 * last check itself.
 *
 * The pause was a trap. `can_submit` is a fact about the moment the server answered, and after a
 * check it is false for thirty seconds - and nothing asked a second time. The send button went
 * away and stayed away, so a student with two goes left could record as much as they liked and
 * had no way to send any of it short of reloading a page nobody told them to reload.
 */

const fetchSpeakingTasks = vi.fn();
const fetchPracticeVoiceTasks = vi.fn();
const submitVoiceAnswer = vi.fn();

vi.mock('@/api/speakingApi', () => ({
  fetchSpeakingTasks: (...args: unknown[]) => fetchSpeakingTasks(...args),
  uploadSpeakingRecording: vi.fn(),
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

const task = (overrides: Record<string, unknown> = {}) => ({
  element_id: '2.1.V1',
  title: 'Дзвінок до відділу',
  task: 'Зателефонуйте і попросіть перенести зустріч на четвер.',
  persona: 'Frau Berg',
  criteria: ['Привітався', 'Попросив перенести', 'Назвав день'],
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

let microphone: FakeRecorder;

beforeEach(() => {
  fetchSpeakingTasks.mockReset();
  fetchPracticeVoiceTasks.mockReset();
  submitVoiceAnswer.mockReset();
  fetchSpeakingTasks.mockResolvedValue({ tasks: [] });
  microphone = installFakeRecorder();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Record one take long enough to be sendable. */
const recordOne = async () => {
  const user = userEvent.setup();
  renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

  await user.click(await screen.findByRole('button', { name: /Записати/ }));
  microphone.advance(5_000);
  await user.click(await screen.findByRole('button', { name: /Зупинити/ }));
  return user;
};

describe('the pause straight after a check', () => {
  beforeEach(() => {
    /** The shape the server returns while the thirty seconds are running down. */
    fetchPracticeVoiceTasks.mockResolvedValue({
      tasks: [
        task({
          attempts_used: 1,
          attempts_left: 2,
          can_submit: false,
          blocked_reason: 'cooldown',
          /** Already over: the screen should ask again almost at once. */
          retry_at: new Date(Date.now() - 1_000).toISOString(),
        }),
      ],
      unusable: [],
    });
  });

  it('asks the server again by itself, without the student reloading anything', async () => {
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    await screen.findByText(/Зателефонуйте/);
    expect(fetchPracticeVoiceTasks).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(fetchPracticeVoiceTasks).toHaveBeenCalledTimes(2), {
      timeout: 4_000,
    });
  });

  it('does not claim a saved take is ready to send while it is not', async () => {
    await recordOne();

    expect(await screen.findByText(/надіслати можна буде за мить/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Надіслати на перевірку/ })).toBeNull();
  });

  it('lets the student record another take meanwhile', async () => {
    await recordOne();

    /** The microphone is never the thing the pause takes away. */
    expect(await screen.findByRole('button', { name: /Записати ще раз|Записати/ })).toBeEnabled();
  });

  /**
   * Thirty seconds are not worth a clock.
   *
   * The screen asks again by itself the moment they are up, so the pause is over somewhere around
   * the time the student has finished reading the reply. Naming the second it lifts turned that
   * into something to sit and watch, and made a wait that nobody feels into a wait that is
   * announced.
   */
  it('does not count the pause out loud', async () => {
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    await screen.findByText(/Зателефонуйте/);
    expect(screen.queryByText(/можна знову о/)).toBeNull();
    expect(screen.queryByText(/\d{1,2}:\d{2}:\d{2}/)).toBeNull();
  });
});

describe('an allowance that will not come back', () => {
  beforeEach(() => {
    fetchPracticeVoiceTasks.mockResolvedValue({
      tasks: [
        task({
          attempts_used: 0,
          attempts_left: 0,
          can_submit: false,
          blocked_reason: 'used_up',
          retry_at: null,
        }),
      ],
      unusable: [],
    });
  });

  it('is not asked about again, because the answer cannot change', async () => {
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    await screen.findByText(/Зателефонуйте/);
    await new Promise((resolve) => setTimeout(resolve, 1_500));

    expect(fetchPracticeVoiceTasks).toHaveBeenCalledTimes(1);
  });

  it('says what still works rather than only what has run out', async () => {
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    expect(
      await screen.findByText(/запишіть себе, послухайте й порівняйте зі зразком/),
    ).toBeInTheDocument();
  });
});

describe('the last check of the three', () => {
  beforeEach(() => {
    fetchPracticeVoiceTasks.mockResolvedValue({
      tasks: [task({ attempts_used: 2, attempts_left: 1 })],
      unusable: [],
    });
    submitVoiceAnswer.mockResolvedValue({
      status: 'checked',
      repeated: false,
      score: 3,
      max_score: 3,
      assessment: { criteria: [], corrections: [], reply: 'Gut.', praise: '', summary: '' },
      transcript: 'Guten Tag.',
      reply: { text: 'Gut.', audio_base64: null, mime_type: null },
      attempts_left: 0,
    });
  });

  it('says it is the last one in words, not as a figure to subtract', async () => {
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    expect(await screen.findByText('Залишилась остання перевірка')).toBeInTheDocument();
    /** The two-number line is what was misread the first time anybody looked at this screen. */
    expect(screen.queryByText(/Залишилось перевірок: 1 з 3/)).toBeNull();
  });

  it('asks before spending it', async () => {
    const user = await recordOne();

    await user.click(await screen.findByRole('button', { name: /Надіслати на перевірку/ }));

    expect(await screen.findByText('Це остання перевірка цього завдання')).toBeInTheDocument();
    expect(submitVoiceAnswer).not.toHaveBeenCalled();
  });

  it('sends it once the student says yes', async () => {
    const user = await recordOne();

    await user.click(await screen.findByRole('button', { name: /Надіслати на перевірку/ }));
    await user.click(await screen.findByRole('button', { name: 'Так, надіслати' }));

    await waitFor(() => expect(submitVoiceAnswer).toHaveBeenCalledTimes(1));
  });

  it('keeps the take and spends nothing when the student backs out', async () => {
    const user = await recordOne();

    await user.click(await screen.findByRole('button', { name: /Надіслати на перевірку/ }));
    await user.click(await screen.findByRole('button', { name: 'Ще перезапишу' }));

    expect(submitVoiceAnswer).not.toHaveBeenCalled();
    expect(screen.queryByText('Це остання перевірка цього завдання')).toBeNull();
    /** The take is still there to send or to replace. */
    expect(await screen.findByText(/Ваші дублі: 1 з 3/)).toBeInTheDocument();
  });
});

describe('a check that is not the last', () => {
  beforeEach(() => {
    fetchPracticeVoiceTasks.mockResolvedValue({
      tasks: [task({ attempts_used: 1, attempts_left: 2 })],
      unusable: [],
    });
    submitVoiceAnswer.mockResolvedValue({
      status: 'checked',
      repeated: false,
      score: 3,
      max_score: 3,
      assessment: { criteria: [], corrections: [], reply: 'Gut.', praise: '', summary: '' },
      transcript: 'Guten Tag.',
      reply: { text: 'Gut.', audio_base64: null, mime_type: null },
      attempts_left: 1,
    });
  });

  it('goes straight out, with nothing to confirm', async () => {
    const user = await recordOne();

    await user.click(await screen.findByRole('button', { name: /Надіслати на перевірку/ }));

    await waitFor(() => expect(submitVoiceAnswer).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('Це остання перевірка цього завдання')).toBeNull();
  });
});

/**
 * The wait that lasts until tomorrow still names its hour.
 *
 * It is the other side of the pause above: thirty seconds lift by themselves and say nothing, a
 * day's limit cannot be worked out by a student who is not told when it lifts.
 */
describe('a limit that holds until tomorrow', () => {
  beforeEach(() => {
    fetchPracticeVoiceTasks.mockResolvedValue({
      tasks: [
        task({
          attempts_used: 1,
          attempts_left: 2,
          can_submit: false,
          blocked_reason: 'daily',
          retry_at: new Date(Date.now() + 10 * 60 * 60 * 1000).toISOString(),
        }),
      ],
      unusable: [],
    });
  });

  it('says when the microphone opens again', async () => {
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    await screen.findByText(/Зателефонуйте/);
    expect(screen.getByText(/Наступна спроба буде доступна/)).toBeInTheDocument();
  });
});

/**
 * The wait itself. Two paid calls run behind one click - transcription, then marking - and ten to
 * twenty seconds of a screen that shows nothing reads as a screen that dropped the recording.
 *
 * The three dots are animated, which is nothing at all to a screen reader, so the same thing is
 * said in words on the same element. That is what is asserted here: the animation is decoration,
 * the label is the behaviour.
 */
describe('while the check is running', () => {
  beforeEach(() => {
    fetchPracticeVoiceTasks.mockResolvedValue({ tasks: [task()], unusable: [] });
  });

  it('says who is busy, and stops saying it when the answer arrives', async () => {
    let answer: (value: unknown) => void = () => {};
    submitVoiceAnswer.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );

    const user = await recordOne();
    await user.click(await screen.findByRole('button', { name: 'Надіслати на перевірку' }));

    const waiting = await screen.findByRole('status', { name: 'Перевіряю вашу відповідь' });
    expect(waiting).toBeInTheDocument();

    answer({
      status: 'checked',
      score: 3,
      max_score: 3,
      transcript: 'Guten Tag, ich möchte den Termin auf Donnerstag verschieben.',
      assessment: { criteria: [], corrections: [], praise: '', summary: '' },
      reply: { text: 'Donnerstag passt gut.', audio_base64: '' },
      attempts_used: 1,
      attempts_left: 2,
      repeated: false,
    });

    await waitFor(() => {
      expect(screen.queryByRole('status', { name: 'Перевіряю вашу відповідь' })).toBeNull();
    });
  });
});
