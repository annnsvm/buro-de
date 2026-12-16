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
 * The limit the specification did not have.
 *
 * The specification says a silent or too-short answer does not spend one of the student's three
 * goes, and that is right. What it does not say is that the transcription has already been paid
 * for by then - billed by the second of audio, silence included. So an answer that costs the
 * student nothing can be repeated all day at the owner's expense, and nothing in the three
 * documented limits would notice: the allowance is untouched, the daily cap counts marks, and
 * the monthly breaker counts marks too.
 *
 * This counter is the answer. It is the only one that counts failures rather than successes, and
 * it is the only reason humming into a microphone eventually stops.
 */
const transcribe = speechToText as jest.MockedFunction<typeof speechToText>;
const speak = textToSpeech as jest.MockedFunction<typeof textToSpeech>;
const configured = speechToTextConfigured as jest.MockedFunction<typeof speechToTextConfigured>;
const mark = markVoice as jest.MockedFunction<typeof markVoice>;

describe('humming into the microphone', () => {
  let service: Awaited<ReturnType<typeof buildHarness>>['service'];
  let prisma: VoicePrisma;
  const stt = jest.fn();

  /**
   * The service counts three different things through `count`. Only the one that asks for the
   * wasted statuses is answered with a number here; the rest stay at zero.
   */
  const alreadyWasted = (howMany: number) => {
    prisma.voiceSubmission.count.mockImplementation(
      (args: { where?: { status?: { in?: unknown[] } } }) =>
        Promise.resolve(Array.isArray(args?.where?.status?.in) ? howMany : 0),
    );
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    process.env.ANTHROPIC_API_KEY = 'test-key';
    configured.mockReturnValue(true);
    transcribe.mockReturnValue(stt);
    speak.mockReturnValue(jest.fn().mockResolvedValue(null));
    mark.mockResolvedValue(markResult());
    stt.mockResolvedValue(transcription({ text: '   ' }));
    ({ service, prisma } = await buildHarness());
  });

  afterAll(() => {
    delete process.env.ANTHROPIC_API_KEY;
  });

  const submit = () => service.submit(ELEMENT_ID, USER_ID, Role.student, answerFile());

  it('is paid for the first few times, because nobody knows yet', async () => {
    alreadyWasted(4);

    await expect(submit()).resolves.toMatchObject({ status: 'needs_more' });
    expect(stt).toHaveBeenCalled();
  });

  it('closes the microphone once the day has had enough', async () => {
    alreadyWasted(5);

    await expect(submit()).resolves.toMatchObject({ status: 'blocked', reason: 'wasted' });
  });

  /** The point of it: at the limit, nothing is sent and nothing is spent. */
  it('spends nothing once it has closed', async () => {
    alreadyWasted(5);

    await submit();

    expect(stt).not.toHaveBeenCalled();
    expect(mark).not.toHaveBeenCalled();
    expect(prisma.voiceSubmission.create).not.toHaveBeenCalled();
  });

  /**
   * And the student still has all three real goes. The counter protects the card, not the
   * allowance, and it must never be mistaken for a punishment.
   */
  it('leaves all three real attempts untouched', async () => {
    alreadyWasted(5);

    const answer = await submit();

    expect(answer).not.toMatchObject({ reason: 'used_up' });
    expect(prisma.voiceSubmission.findMany).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: VoiceSubmissionStatus.too_quiet }),
      }),
    );
  });

  it('counts only the statuses that cost money and produced nothing', async () => {
    alreadyWasted(0);

    await submit();

    const wastedQuery = prisma.voiceSubmission.count.mock.calls
      .map((call) => call[0] as { where?: { status?: { in?: string[] } } })
      .find((args) => Array.isArray(args?.where?.status?.in));

    expect(wastedQuery?.where?.status?.in).toEqual([
      VoiceSubmissionStatus.stt_failed,
      VoiceSubmissionStatus.too_quiet,
      VoiceSubmissionStatus.too_few_words,
      VoiceSubmissionStatus.not_german,
    ]);
  });

  /** It closes for a day, not forever: a bad microphone is usually a bad afternoon. */
  it('is counted over the last day only', async () => {
    alreadyWasted(0);

    await submit();

    const wastedQuery = prisma.voiceSubmission.count.mock.calls
      .map((call) => call[0] as { where?: { status?: { in?: string[] }; createdAt?: { gte: Date } } })
      .find((args) => Array.isArray(args?.where?.status?.in));
    const since = wastedQuery?.where?.createdAt?.gte as Date;

    expect(Date.now() - since.getTime()).toBeGreaterThan(23 * 60 * 60 * 1000);
    expect(Date.now() - since.getTime()).toBeLessThan(25 * 60 * 60 * 1000);
  });
});
