import { Role, VoiceSubmissionStatus } from 'src/generated/prisma/enums';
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
import { markVoice, UnreadableSpokenMarkingError } from './mark-voice';
import { speechToText, speechToTextConfigured, textToSpeech } from './providers';
import { TranscriptionUnavailableError } from './speech-to-text';

jest.mock('./providers');
jest.mock('./mark-voice', () => ({
  ...jest.requireActual('./mark-voice'),
  markVoice: jest.fn(),
}));

/**
 * The hole this closes.
 *
 * In the writing module a row appears in `writing_submissions` only when a check succeeded. A
 * call that was paid for and then failed leaves nothing at all - not the tokens, not the model,
 * not the fact that it happened - so a month's report can only ever show what worked. With two
 * paid calls per answer that hole would be twice the size here.
 *
 * So the row is created before the first paid call and only ever moved on. Both failures below
 * leave a row behind with what was spent on it, and neither costs the student a go: a provider
 * falling over is our fault, not theirs.
 */
const transcribe = speechToText as jest.MockedFunction<typeof speechToText>;
const speak = textToSpeech as jest.MockedFunction<typeof textToSpeech>;
const configured = speechToTextConfigured as jest.MockedFunction<typeof speechToTextConfigured>;
const mark = markVoice as jest.MockedFunction<typeof markVoice>;

describe('a paid call that failed', () => {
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

  describe('when the transcriber falls over', () => {
    beforeEach(() => {
      stt.mockRejectedValue(new TranscriptionUnavailableError('ElevenLabs відповів 503'));
    });

    it('tells the student which half failed and keeps their attempt', async () => {
      await expect(submit()).resolves.toEqual({
        status: 'unavailable',
        stage: 'stt',
        attempts_left: 3,
      });
    });

    it('leaves a row behind saying why', async () => {
      await submit();

      expect(statusesWritten(prisma)).toEqual([VoiceSubmissionStatus.stt_failed]);
      expect(writtenWith(prisma, VoiceSubmissionStatus.stt_failed).failureReason).toContain(
        '503',
      );
    });

    it('never reaches the checker', async () => {
      await submit();

      expect(mark).not.toHaveBeenCalled();
    });
  });

  describe('when the checker cannot be read twice', () => {
    beforeEach(() => {
      mark.mockRejectedValue(new UnreadableSpokenMarkingError('двічі не вдалося розібрати'));
    });

    it('tells the student which half failed and keeps their attempt', async () => {
      await expect(submit()).resolves.toEqual({
        status: 'unavailable',
        stage: 'check',
        attempts_left: 3,
      });
    });

    /**
     * The transcription was paid for and succeeded; only the marking failed. Those seconds are on
     * the row before the checker is ever called, which is exactly why they survive its failure.
     */
    it("keeps the transcription's seconds on the row", async () => {
      await submit();

      expect(statusesWritten(prisma)).toEqual([
        VoiceSubmissionStatus.checking,
        VoiceSubmissionStatus.check_failed,
      ]);
      expect(writtenWith(prisma, VoiceSubmissionStatus.checking)).toMatchObject({
        audioSeconds: 7,
        sttProvider: 'elevenlabs',
      });
    });

    it('says why it failed', async () => {
      await submit();

      expect(writtenWith(prisma, VoiceSubmissionStatus.check_failed).failureReason).toContain(
        'розібрати',
      );
    });
  });

  describe('when everything works', () => {
    it('records the model beside the tokens, because apart they mean nothing', async () => {
      await submit();

      expect(writtenWith(prisma, VoiceSubmissionStatus.checked)).toMatchObject({
        model: 'claude-opus-5-5',
        inputTokens: 140,
        outputTokens: 220,
        cacheWriteTokens: 1200,
        cacheReadTokens: 0,
        score: 3,
        maxScore: 3,
      });
    });

    /** `checked` is the only status that spends one of the student's three goes. */
    it('walks the row through transcribing, checking and checked', async () => {
      await submit();

      expect(prisma.voiceSubmission.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: VoiceSubmissionStatus.transcribing }),
        }),
      );
      expect(statusesWritten(prisma)).toEqual([
        VoiceSubmissionStatus.checking,
        VoiceSubmissionStatus.checked,
      ]);
    });

    it('hands the student the mark, the transcript and the reply', async () => {
      await expect(submit()).resolves.toMatchObject({
        status: 'checked',
        repeated: false,
        score: 3,
        max_score: 3,
        transcript: expect.stringContaining('Donnerstag'),
        reply: expect.objectContaining({ text: expect.stringContaining('Donnerstag') }),
      });
    });

    /** Seeing what the machine heard is half the feedback. */
    it('writes the transcript down so the student can read it back later', async () => {
      await submit();

      expect(writtenWith(prisma, VoiceSubmissionStatus.checking).transcript).toContain(
        'Donnerstag',
      );
    });
  });
});
