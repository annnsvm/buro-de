import { VoiceSubmissionStatus } from 'src/generated/prisma/enums';
import {
  answerFile,
  buildHarness,
  ELEMENT_ID,
  markResult,
  statusesWritten,
  transcription,
  USER_ID,
  writtenWith,
  type VoicePrisma,
} from './voice-submit.harness-spec';
import { markVoice } from './mark-voice';
import { speechToText, speechToTextConfigured, textToSpeech } from './providers';
import { Role } from 'src/generated/prisma/enums';

jest.mock('./providers');
jest.mock('./mark-voice', () => ({
  ...jest.requireActual('./mark-voice'),
  markVoice: jest.fn(),
}));

/**
 * An answer that could not be marked, and what it costs whom.
 *
 * Three ways a recording reaches the transcriber and gets nowhere: silence, too few words, and
 * the wrong language. In all three the student keeps every one of their goes - they may simply
 * have a bad microphone, and charging them for our inability to hear would be charging them for
 * a fault that is not theirs.
 *
 * But the transcription was paid for before anybody knew any of that, so the seconds are written
 * down every time. That is the whole asymmetry this file exists to pin: free for the student,
 * never free for the owner, and recorded either way.
 */
const transcribe = speechToText as jest.MockedFunction<typeof speechToText>;
const speak = textToSpeech as jest.MockedFunction<typeof textToSpeech>;
const configured = speechToTextConfigured as jest.MockedFunction<typeof speechToTextConfigured>;
const mark = markVoice as jest.MockedFunction<typeof markVoice>;

describe('a recording that could not be marked', () => {
  let service: Awaited<ReturnType<typeof buildHarness>>['service'];
  let prisma: VoicePrisma;
  const stt = jest.fn();

  beforeEach(async () => {
    jest.clearAllMocks();
    process.env.ANTHROPIC_API_KEY = 'test-key';
    configured.mockReturnValue(true);
    transcribe.mockReturnValue(stt);
    speak.mockReturnValue(jest.fn().mockResolvedValue(null));
    mark.mockResolvedValue(markResult());
    ({ service, prisma } = await buildHarness());
  });

  afterAll(() => {
    delete process.env.ANTHROPIC_API_KEY;
  });

  const submit = () => service.submit(ELEMENT_ID, USER_ID, Role.student, answerFile());

  describe('silence', () => {
    beforeEach(() => stt.mockResolvedValue(transcription({ text: '   ' })));

    it('is turned away without the checker being called', async () => {
      await expect(submit()).resolves.toMatchObject({
        status: 'needs_more',
        reason: VoiceSubmissionStatus.too_quiet,
      });
      expect(mark).not.toHaveBeenCalled();
    });

    it('leaves the student every one of their goes', async () => {
      await expect(submit()).resolves.toMatchObject({ attempts_left: 3 });
    });

    /** It was billed before anyone knew it was silent. */
    it('still writes down the seconds that were billed', async () => {
      await submit();

      expect(writtenWith(prisma, VoiceSubmissionStatus.too_quiet)).toMatchObject({
        audioSeconds: 7,
        sttProvider: 'elevenlabs',
        sttModel: 'scribe_v3',
      });
    });
  });

  describe('an answer of three words', () => {
    beforeEach(() => stt.mockResolvedValue(transcription({ text: 'Ja das geht' })));

    it('is turned away and says how many words were needed', async () => {
      await expect(submit()).resolves.toMatchObject({
        status: 'needs_more',
        reason: VoiceSubmissionStatus.too_few_words,
        words: 3,
        min_words: 8,
        attempts_left: 3,
      });
      expect(mark).not.toHaveBeenCalled();
    });

    it('writes down what it cost', async () => {
      await submit();

      expect(writtenWith(prisma, VoiceSubmissionStatus.too_few_words)).toMatchObject({
        audioSeconds: 7,
      });
    });
  });

  describe('the wrong language', () => {
    /**
     * The provider is asked which language it heard rather than told. This is why: a confident
     * detection is a plain fact, where a forced German would have returned mangled German in
     * Latin letters and no later check could have seen it.
     */
    it('is turned away when the provider is sure it was not German', async () => {
      stt.mockResolvedValue(
        transcription({
          text: 'Tak ce mozhlyvo u chetver u mene ye chas bo nemaye zustrichey',
          languageCode: 'ukr',
          languageProbability: 0.95,
        }),
      );

      await expect(submit()).resolves.toMatchObject({
        status: 'needs_more',
        reason: VoiceSubmissionStatus.not_german,
        attempts_left: 3,
      });
      expect(mark).not.toHaveBeenCalled();
    });

    /** An accent is not a wrong language, so an unsure guess is let through to the checker. */
    it('is let through when the provider is unsure', async () => {
      stt.mockResolvedValue(
        transcription({ languageCode: 'nld', languageProbability: 0.41 }),
      );

      await expect(submit()).resolves.toMatchObject({ status: 'checked' });
      expect(mark).toHaveBeenCalled();
    });

    it('accepts German however the provider spells the code', async () => {
      for (const languageCode of ['de', 'deu', 'ger', 'DE']) {
        jest.clearAllMocks();
        mark.mockResolvedValue(markResult());
        stt.mockResolvedValue(transcription({ languageCode }));
        ({ service, prisma } = await buildHarness());

        await expect(submit()).resolves.toMatchObject({ status: 'checked' });
      }
    });

    /** The second net, for a provider that named no language at all. */
    it('falls back to the alphabet when no language was reported', async () => {
      stt.mockResolvedValue(
        transcription({
          text: 'Так, це можливо, у четвер у мене є час, бо немає зустрічей',
          languageCode: null,
          languageProbability: null,
        }),
      );

      await expect(submit()).resolves.toMatchObject({
        reason: VoiceSubmissionStatus.not_german,
      });
    });
  });

  /** The row exists from before the first paid call, and is only ever moved on. */
  it('creates the row before transcribing, not after marking', async () => {
    stt.mockResolvedValue(transcription({ text: '' }));

    await submit();

    expect(prisma.voiceSubmission.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: VoiceSubmissionStatus.transcribing }),
      }),
    );
    expect(statusesWritten(prisma)).toEqual([VoiceSubmissionStatus.too_quiet]);
  });
});
