import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { i18nReady } from '@/i18n';
import { installFakeRecorder, type FakeRecorder } from '../../../utils/fakeRecorder';
import { renderWithProviders } from '../../../utils/renderWithProviders';

/**
 * The four answers a sent recording can come back with, and what each one tells the student.
 *
 * Only one of them spends a go. The other three must say so out loud, because a student who
 * believes an attempt was taken stops trying - and two of the three are not their fault at all:
 * `needs_more` is settled before the checker is ever called, and `unavailable` is ours.
 *
 * These drive the real screen rather than the renderer: record, choose the take, press send. It
 * is the only way to check that the take actually reaches the request, and that a refusal leaves
 * the takes where they were while a mark clears them.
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

const { default: PracticeSpeakingBlock } = await import(
  '@/features/course-learning/PracticePanel/PracticeSpeakingBlock'
);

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
  fetchPracticeVoiceTasks.mockResolvedValue({ tasks: [task()], unusable: [] });
  microphone = installFakeRecorder();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Record one take long enough to be sendable, and send it. */
const recordAndSend = async () => {
  const user = userEvent.setup();
  renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

  await user.click(await screen.findByRole('button', { name: /Записати/ }));
  /** Five seconds of speech: above the three-second floor the screen refuses to send. */
  microphone.advance(5_000);
  await user.click(await screen.findByRole('button', { name: /Зупинити/ }));

  const send = await screen.findByRole('button', { name: /Надіслати на перевірку/ });
  await user.click(send);
  return user;
};

describe('a recording that was marked', () => {
  beforeEach(() => {
    submitVoiceAnswer.mockResolvedValue({
      status: 'checked',
      repeated: false,
      score: 2,
      max_score: 3,
      assessment: {
        criteria: [
          { n: 1, point: 1, comment: '' },
          { n: 2, point: 1, comment: '' },
          { n: 3, point: 0, comment: 'Дня не прозвучало.' },
        ],
        corrections: [{ wrong: 'Ich möchte verschieben den Termin', right: 'Ich möchte den Termin verschieben', why: 'Дієслово в кінці.' }],
        reply: 'Gut, dann am Donnerstag.',
        praise: 'Ввічливо і зрозуміло.',
        summary: 'Наступного разу назвіть день.',
      },
      transcript: 'Guten Tag, hier spricht Anna.',
      reply: { text: 'Gut, dann am Donnerstag.', audio_base64: null, mime_type: null },
      attempts_left: 2,
    });
  });

  it('sends the chosen take and shows the mark', async () => {
    await recordAndSend();

    expect(await screen.findByText('2 з 3 балів')).toBeInTheDocument();
    expect(submitVoiceAnswer).toHaveBeenCalledTimes(1);
    const [elementId, blob] = submitVoiceAnswer.mock.calls[0] as [string, Blob];
    expect(elementId).toBe('2.1.V1');
    /** The recording itself, rebuilt from the bytes the draft store kept. */
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBe('opus bytes'.length);
    expect(blob.type).toBe('audio/webm');
  });

  it('shows the reply, what was heard, and what to fix', async () => {
    await recordAndSend();

    expect(await screen.findByText('Gut, dann am Donnerstag.')).toBeInTheDocument();
    expect(screen.getByText('Guten Tag, hier spricht Anna.')).toBeInTheDocument();
    expect(screen.getByText('Ich möchte den Termin verschieben')).toBeInTheDocument();
    expect(screen.getByText('Дієслово в кінці.')).toBeInTheDocument();
  });

  /** A marked answer is finished with, so the takes go. This is the only moment they do. */
  it('clears the takes once the answer has been marked', async () => {
    await recordAndSend();

    await screen.findByText('2 з 3 балів');
    await waitFor(() => {
      expect(screen.queryByText(/Ваші дублі/)).not.toBeInTheDocument();
    });
  });

  it('asks the server again, so the goes left are the figure the server knows', async () => {
    await recordAndSend();

    await screen.findByText('2 з 3 балів');
    expect(fetchPracticeVoiceTasks).toHaveBeenCalledTimes(2);
  });
});

describe('a recording that was not enough', () => {
  beforeEach(() => {
    submitVoiceAnswer.mockResolvedValue({
      status: 'needs_more',
      reason: 'too_few_words',
      words: 4,
      min_words: 8,
      attempts_left: 3,
    });
  });

  it('says what was heard and that the go is still there', async () => {
    await recordAndSend();

    expect(await screen.findByText(/Почули 4 слів, а потрібно хоча б 8/)).toBeInTheDocument();
    expect(screen.getByText('Перевірку не зараховано.')).toBeInTheDocument();
  });

  /** Exactly the moment the other takes are wanted: nothing was spent, and one of them is next. */
  it('keeps every take', async () => {
    await recordAndSend();

    await screen.findByText(/Почули 4 слів/);
    expect(screen.getByText(/Ваші дублі: 1 з 10/)).toBeInTheDocument();
  });
});

describe('a check that could not run', () => {
  it('says the transcription fell over, and blames nobody', async () => {
    submitVoiceAnswer.mockResolvedValue({ status: 'unavailable', stage: 'stt', attempts_left: 3 });
    await recordAndSend();

    expect(await screen.findByText(/Не вдалося розпізнати запис/)).toBeInTheDocument();
    expect(screen.getByText('Перевірку не зараховано.')).toBeInTheDocument();
    expect(screen.getByText(/Ваші дублі: 1 з 10/)).toBeInTheDocument();
  });

  it('tells the checker apart from the transcription', async () => {
    submitVoiceAnswer.mockResolvedValue({
      status: 'unavailable',
      stage: 'check',
      attempts_left: 3,
    });
    await recordAndSend();

    expect(await screen.findByText(/Перевірка тимчасово недоступна/)).toBeInTheDocument();
  });
});

describe('a microphone that is shut', () => {
  /**
   * A spent budget is not a wall: the task becomes a self-check against the sample, exactly as a
   * letter does. This is the one `blocked` reason that gives something back.
   */
  it('opens the sample when the budget is gone', async () => {
    submitVoiceAnswer.mockResolvedValue({
      status: 'blocked',
      reason: 'budget',
      retry_at: null,
      self_check: true,
      sample_answer: 'Guten Tag, hier spricht Anna Koval.',
    });
    await recordAndSend();

    expect(await screen.findByText('Перевірте себе самі')).toBeInTheDocument();
    expect(screen.getByText('Guten Tag, hier spricht Anna Koval.')).toBeInTheDocument();
  });

  /**
   * Too many silent recordings in one day. The microphone shuts until tomorrow and the sentence
   * says the part that matters: the three real attempts are untouched.
   */
  it('says the wasted ones cost no attempts', async () => {
    submitVoiceAnswer.mockResolvedValue({
      status: 'blocked',
      reason: 'wasted',
      retry_at: null,
      self_check: false,
      sample_answer: null,
    });
    await recordAndSend();

    expect(await screen.findByText(/Забагато порожніх записів сьогодні/)).toBeInTheDocument();
    expect(screen.getByText(/ваші спроби лишилися на місці/)).toBeInTheDocument();
  });
});

describe('a take that is too short to send', () => {
  /** The floor is a courtesy: it saves a wait and a transcription nobody wanted to buy. */
  it('will not send it, and says why', async () => {
    const user = userEvent.setup();
    renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

    await user.click(await screen.findByRole('button', { name: /Записати/ }));
    microphone.advance(1_000);
    await user.click(await screen.findByRole('button', { name: /Зупинити/ }));

    await screen.findByText(/Ваші дублі: 1 з 10/);
    expect(await screen.findByRole('button', { name: /Надіслати на перевірку/ })).toBeDisabled();
    expect(screen.getAllByText(/Закоротко/).length).toBeGreaterThan(0);
    expect(submitVoiceAnswer).not.toHaveBeenCalled();
  });
});
