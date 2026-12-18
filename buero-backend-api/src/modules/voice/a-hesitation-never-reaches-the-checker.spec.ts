import { Role, VoiceSubmissionStatus } from 'src/generated/prisma/enums';
import {
  answerFile,
  buildHarness,
  ELEMENT_ID,
  markResult,
  transcription,
  USER_ID,
  type VoicePrisma,
} from './voice-submit.harness-spec';
import { markVoice } from './mark-voice';
import { speechToText, speechToTextConfigured, textToSpeech } from './providers';

jest.mock('./providers');
jest.mock('./mark-voice', () => ({
  ...jest.requireActual('./mark-voice'),
  markVoice: jest.fn(),
}));

/**
 * One transcript, cleaned once, read by everyone.
 *
 * The provider writes down every hesitation, and the first real answer the finished feature
 * checked was "Ich, äh, bin, äh, ähm, 30 und zwei Jahre alt". Three places in this request look
 * at that text - the barrier that decides whether a paid check happens, the checker, and the
 * student reading their own answer back - and all three were reading the raw one.
 *
 * So this is not only about tidiness. A sentence chopped into pieces by commas the student never
 * meant is a sentence the checker marks differently, and hesitation counted as words is a check
 * bought against nothing.
 */
const transcribe = speechToText as jest.MockedFunction<typeof speechToText>;
const speak = textToSpeech as jest.MockedFunction<typeof textToSpeech>;
const configured = speechToTextConfigured as jest.MockedFunction<typeof speechToTextConfigured>;
const mark = markVoice as jest.MockedFunction<typeof markVoice>;

describe('an answer full of äh and ähm', () => {
  let service: Awaited<ReturnType<typeof buildHarness>>['service'];
  let prisma: VoicePrisma;
  const stt = jest.fn();

  /** Verbatim from the live feature, hesitation and mistakes alike. */
  const AS_HEARD =
    'Hallo, ich heißen Anna. Ich, äh, bin, äh, ähm, 30 und zwei Jahre alt und, ähm, ich komme aus der Ukraine.';
  const AS_SAID =
    'Hallo, ich heißen Anna. Ich bin 30 und zwei Jahre alt und ich komme aus der Ukraine.';

  beforeEach(async () => {
    jest.clearAllMocks();
    process.env.ANTHROPIC_API_KEY = 'test-key';
    configured.mockReturnValue(true);
    transcribe.mockReturnValue(stt);
    speak.mockReturnValue(jest.fn().mockResolvedValue(null));
    stt.mockResolvedValue(transcription({ text: AS_HEARD }));
    mark.mockResolvedValue(markResult());
    ({ service, prisma } = await buildHarness());
  });

  afterAll(() => {
    delete process.env.ANTHROPIC_API_KEY;
  });

  const written = () =>
    Object.assign(
      {},
      ((prisma.voiceSubmission.create.mock.calls[0]?.[0] as { data: object })?.data ?? {}) as {
        transcript?: string;
      },
      ...prisma.voiceSubmission.update.mock.calls.map((call) => (call[0] as { data: object }).data),
    ) as { transcript?: string; status?: string; audioSeconds?: number };

  it('is checked on what the student said, not on how they hesitated', async () => {
    await service.submit(ELEMENT_ID, USER_ID, Role.student, answerFile());

    expect(mark).toHaveBeenCalledTimes(1);
    expect(mark.mock.calls[0][1]).toBe(AS_SAID);
  });

  it('is stored that way too, so a second look matches the first', async () => {
    await service.submit(ELEMENT_ID, USER_ID, Role.student, answerFile());

    expect(written().transcript).toBe(AS_SAID);
  });

  it('is read back to the student that way', async () => {
    const answer = await service.submit(ELEMENT_ID, USER_ID, Role.student, answerFile());

    expect(answer).toMatchObject({ status: 'checked', transcript: AS_SAID });
  });

  /** The mistakes survive the cleaning. They are the whole point of the check. */
  it('keeps every mistake the student actually made', async () => {
    await service.submit(ELEMENT_ID, USER_ID, Role.student, answerFile());

    const heard = mark.mock.calls[0][1];

    expect(heard).toContain('ich heißen Anna');
    expect(heard).toContain('30 und zwei');
  });
});

describe('a take that is nothing but hesitation', () => {
  let service: Awaited<ReturnType<typeof buildHarness>>['service'];
  let prisma: VoicePrisma;
  const stt = jest.fn();

  beforeEach(async () => {
    jest.clearAllMocks();
    process.env.ANTHROPIC_API_KEY = 'test-key';
    configured.mockReturnValue(true);
    transcribe.mockReturnValue(stt);
    speak.mockReturnValue(jest.fn().mockResolvedValue(null));
    stt.mockResolvedValue(transcription({ text: 'Ähm... äh, hm, ähm, hmmm.' }));
    mark.mockResolvedValue(markResult());
    ({ service, prisma } = await buildHarness());
  });

  afterAll(() => {
    delete process.env.ANTHROPIC_API_KEY;
  });

  /** Five tokens by any plain count, and not one word of German among them. */
  it('buys no check', async () => {
    const answer = await service.submit(ELEMENT_ID, USER_ID, Role.student, answerFile());

    expect(mark).not.toHaveBeenCalled();
    expect(answer).toMatchObject({
      status: 'needs_more',
      reason: VoiceSubmissionStatus.too_quiet,
      words: 0,
    });
  });

  /** It was still transcribed, and the row says what that cost. */
  it('leaves the billed seconds behind anyway', async () => {
    await service.submit(ELEMENT_ID, USER_ID, Role.student, answerFile());

    const row = Object.assign(
      {},
      ...prisma.voiceSubmission.update.mock.calls.map((call) => (call[0] as { data: object }).data),
    ) as { status?: string; audioSeconds?: number };

    expect(row.status).toBe(VoiceSubmissionStatus.too_quiet);
    expect(row.audioSeconds).toBe(7);
  });
});
