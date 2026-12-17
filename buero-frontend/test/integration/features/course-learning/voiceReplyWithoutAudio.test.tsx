import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { i18nReady } from '@/i18n';
import { installFakeRecorder, type FakeRecorder } from '../../../utils/fakeRecorder';
import { renderWithProviders } from '../../../utils/renderWithProviders';

/**
 * The character answers, with or without a voice, and the check never depends on which.
 *
 * Voicing the reply is the third paid call of a submission and the only optional one. It is off
 * until a voice has been chosen by ear, it can fail on its own, and either way the mark has
 * already been made, stored and paid for. So the reply always arrives as text, and the screen
 * reads it out rather than showing a player with nothing in it.
 *
 * The player, when there is one, plays from the response itself. Nothing about this feature
 * stores audio anywhere - not the student's recording and not the character's answer.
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

const task = {
  element_id: '2.1.V1',
  title: 'Дзвінок до відділу',
  task: 'Зателефонуйте і попросіть перенести зустріч.',
  persona: 'Frau Berg',
  criteria: ['Привітався', 'Попросив перенести'],
  max_score: 2,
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
};

const checked = (reply: {
  text: string | null;
  audio_base64: string | null;
  mime_type: string | null;
}) => ({
  status: 'checked',
  repeated: false,
  score: 2,
  max_score: 2,
  assessment: {
    criteria: [
      { n: 1, point: 1, comment: '' },
      { n: 2, point: 1, comment: '' },
    ],
    corrections: [],
    reply: reply.text,
    praise: 'Добре.',
    summary: '',
  },
  transcript: 'Guten Tag, hier spricht Anna.',
  reply,
  attempts_left: 2,
});

let microphone: FakeRecorder;

beforeEach(() => {
  fetchSpeakingTasks.mockReset();
  fetchPracticeVoiceTasks.mockReset();
  submitVoiceAnswer.mockReset();
  fetchSpeakingTasks.mockResolvedValue({ tasks: [] });
  fetchPracticeVoiceTasks.mockResolvedValue({ tasks: [task], unusable: [] });
  microphone = installFakeRecorder();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const sendOneTake = async () => {
  const user = userEvent.setup();
  renderWithProviders(<PracticeSpeakingBlock courseMaterialId="practice-1" />);

  await user.click(await screen.findByRole('button', { name: /Записати/ }));
  microphone.advance(5_000);
  await user.click(await screen.findByRole('button', { name: /Зупинити/ }));
  await user.click(await screen.findByRole('button', { name: /Надіслати на перевірку/ }));
};

describe('a reply that was not voiced', () => {
  beforeEach(() => {
    submitVoiceAnswer.mockResolvedValue(
      checked({ text: 'Gut, dann am Donnerstag.', audio_base64: null, mime_type: null }),
    );
  });

  it('reads the reply instead, and says so', async () => {
    await sendOneTake();

    expect(await screen.findByText('Gut, dann am Donnerstag.')).toBeInTheDocument();
    expect(screen.getByText('Цього разу без голосу - прочитайте репліку.')).toBeInTheDocument();
  });

  /** No empty player: a control that plays nothing reads as something being broken. */
  it('draws no player at all', async () => {
    await sendOneTake();

    await screen.findByText('Gut, dann am Donnerstag.');
    expect(document.querySelectorAll('audio')).toHaveLength(0);
  });

  /** The mark is the mark. A silent reply does not make a checked answer any less checked. */
  it('still shows the mark', async () => {
    await sendOneTake();

    expect(await screen.findByText('2 з 2 балів')).toBeInTheDocument();
  });
});

describe('a reply that was voiced', () => {
  beforeEach(() => {
    submitVoiceAnswer.mockResolvedValue(
      checked({
        text: 'Gut, dann am Donnerstag.',
        audio_base64: 'QUJD',
        mime_type: 'audio/mpeg',
      }),
    );
  });

  it('plays it from the answer itself, storing nothing', async () => {
    await sendOneTake();

    await screen.findByText('Gut, dann am Donnerstag.');
    const players = document.querySelectorAll('audio');
    expect(players).toHaveLength(1);
    expect(players[0].getAttribute('src')).toBe('data:audio/mpeg;base64,QUJD');
    expect(
      screen.queryByText('Цього разу без голосу - прочитайте репліку.'),
    ).not.toBeInTheDocument();
  });

  /** The text comes with it regardless, which is what makes the voice optional at all. */
  it('keeps the text beside it', async () => {
    await sendOneTake();

    expect(await screen.findByText('Gut, dann am Donnerstag.')).toBeInTheDocument();
  });
});
