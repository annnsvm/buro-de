import { Role } from 'src/generated/prisma/enums';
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
 * What happens when there is no money left, or no key.
 *
 * The specification said the check becomes unavailable. The writing module does something better
 * and this follows it: the task turns into a self-check against the author's own answer, the way
 * the recording task has always worked. A student who came to practise is not sent away because
 * of a figure they have never seen.
 *
 * The sample is the thing that makes this possible, which is why the import refuses a spoken row
 * without one. Without an answer to read there would be nothing to degrade to, and a tripped
 * breaker would simply break the task.
 */
const transcribe = speechToText as jest.MockedFunction<typeof speechToText>;
const speak = textToSpeech as jest.MockedFunction<typeof textToSpeech>;
const configured = speechToTextConfigured as jest.MockedFunction<typeof speechToTextConfigured>;
const mark = markVoice as jest.MockedFunction<typeof markVoice>;

const SAMPLE = 'Ja, das geht. Am Donnerstag habe ich Zeit, weil ich keine Termine habe.';

describe('when the check cannot be paid for', () => {
  let service: Awaited<ReturnType<typeof buildHarness>>['service'];
  let prisma: VoicePrisma;
  const stt = jest.fn();

  beforeEach(async () => {
    jest.clearAllMocks();
    process.env.ANTHROPIC_API_KEY = 'test-key';
    configured.mockReturnValue(true);
    transcribe.mockReturnValue(stt);
    speak.mockReturnValue(jest.fn().mockResolvedValue(null));
    stt.mockResolvedValue(transcription());
    mark.mockResolvedValue(markResult());
    ({ service, prisma } = await buildHarness());
  });

  afterAll(() => {
    delete process.env.ANTHROPIC_API_KEY;
  });

  const submit = () => service.submit(ELEMENT_ID, USER_ID, Role.student, answerFile());

  const spendsNothing = async () => {
    expect(stt).not.toHaveBeenCalled();
    expect(mark).not.toHaveBeenCalled();
    expect(prisma.voiceSubmission.create).not.toHaveBeenCalled();
  };

  describe('because there is no transcription key', () => {
    beforeEach(() => configured.mockReturnValue(false));

    it('opens the sample and says it is a self-check', async () => {
      await expect(submit()).resolves.toEqual({
        status: 'blocked',
        reason: 'budget',
        retry_at: null,
        self_check: true,
        sample_answer: SAMPLE,
      });
    });

    it('spends nothing finding that out', async () => {
      await submit();
      await spendsNothing();
    });
  });

  /** A missing key disables one feature, never the application. */
  describe('because there is no checker key', () => {
    it('degrades the same way', async () => {
      delete process.env.ANTHROPIC_API_KEY;
      ({ service, prisma } = await buildHarness());

      await expect(submit()).resolves.toMatchObject({
        status: 'blocked',
        reason: 'budget',
        self_check: true,
        sample_answer: SAMPLE,
      });
      await spendsNothing();
    });
  });

  describe("because the student's goes are gone", () => {
    beforeEach(() => {
      prisma.voiceSubmission.findMany.mockResolvedValue([
        { createdAt: new Date(Date.now() - 60 * 60 * 1000) },
        { createdAt: new Date(Date.now() - 50 * 60 * 1000) },
        { createdAt: new Date(Date.now() - 40 * 60 * 1000) },
      ]);
    });

    /**
     * Not a self-check: the checks were spent on answers the student already has, and the marks
     * and the transcripts are all still there to work from. What opens is the sample.
     */
    it('opens the sample without calling it a self-check', async () => {
      await expect(submit()).resolves.toMatchObject({
        status: 'blocked',
        reason: 'used_up',
        self_check: false,
        sample_answer: SAMPLE,
      });
      await spendsNothing();
    });
  });

  describe('because the thirty-second pause is still running', () => {
    beforeEach(() => {
      prisma.voiceSubmission.findMany.mockResolvedValue([{ createdAt: new Date() }]);
    });

    /**
     * Waiting half a minute is not the same as running out, so nothing opens. Handing over the
     * answer here would turn an impatient second click into a way of reading the sample.
     */
    it('says when to come back and opens nothing', async () => {
      const answer = await submit();

      expect(answer).toMatchObject({
        status: 'blocked',
        reason: 'cooldown',
        self_check: false,
        sample_answer: null,
      });
      expect((answer as { retry_at: string | null }).retry_at).not.toBeNull();
      await spendsNothing();
    });
  });
});
