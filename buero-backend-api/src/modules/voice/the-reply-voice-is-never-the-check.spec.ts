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
 * The third paid call, and the only one allowed to fail quietly.
 *
 * Giving the character a voice is the last thing that happens, after the mark is made and after
 * it is stored. That ordering is the whole safeguard: a student must never lose a check they
 * have already paid for because a third service was down, and nobody should have to think about
 * whether the voice worked in order to read their mark.
 *
 * It is also off by default. A voice has to be chosen by ear, and a wrong one would speak to
 * every student until somebody noticed.
 */
const transcribe = speechToText as jest.MockedFunction<typeof speechToText>;
const speak = textToSpeech as jest.MockedFunction<typeof textToSpeech>;
const configured = speechToTextConfigured as jest.MockedFunction<typeof speechToTextConfigured>;
const mark = markVoice as jest.MockedFunction<typeof markVoice>;

describe("the character's voice", () => {
  let service: Awaited<ReturnType<typeof buildHarness>>['service'];
  let prisma: VoicePrisma;
  const stt = jest.fn();
  const tts = jest.fn();

  beforeEach(async () => {
    jest.clearAllMocks();
    process.env.ANTHROPIC_API_KEY = 'test-key';
    configured.mockReturnValue(true);
    transcribe.mockReturnValue(stt);
    speak.mockReturnValue(tts);
    stt.mockResolvedValue(transcription());
    mark.mockResolvedValue(markResult());
    tts.mockResolvedValue(null);
    ({ service, prisma } = await buildHarness());
  });

  afterAll(() => {
    delete process.env.ANTHROPIC_API_KEY;
  });

  const submit = () => service.submit(ELEMENT_ID, USER_ID, Role.student, answerFile());

  describe('when it is switched off, which is the default', () => {
    it('still returns the mark and the reply as text', async () => {
      await expect(submit()).resolves.toMatchObject({
        status: 'checked',
        score: 3,
        reply: {
          text: 'Sehr gut, dann sehen wir uns am Donnerstag.',
          audio_base64: null,
          mime_type: null,
        },
      });
    });

    it('records nothing spent on speaking', async () => {
      await submit();

      const sawChars = prisma.voiceSubmission.update.mock.calls.some((call) =>
        Object.prototype.hasOwnProperty.call(
          (call[0] as { data: object }).data,
          'replyTtsChars',
        ),
      );
      expect(sawChars).toBe(false);
    });
  });

  describe('when it fails', () => {
    /**
     * The mark was already stored before this was called, so a failure here can only cost the
     * player. The row stays `checked`; nothing is rolled back.
     */
    it('does not take the check down with it', async () => {
      tts.mockRejectedValue(new Error('ElevenLabs is down'));

      await expect(submit()).resolves.toMatchObject({
        status: 'checked',
        score: 3,
        reply: { text: 'Sehr gut, dann sehen wir uns am Donnerstag.', audio_base64: null },
      });

      const marked = prisma.voiceSubmission.update.mock.calls.find(
        (call) =>
          (call[0] as { data: { status?: string } }).data.status ===
          VoiceSubmissionStatus.checked,
      );
      expect(marked).toBeDefined();
    });

    /**
     * The provider swallows its own failures and returns null, so in production this never
     * happens. It is guarded anyway: this is the one point in the request where trusting that
     * promise would be paid for by a student, because the check is already made and already
     * charged for.
     */
    it('is guarded even though the provider promises not to throw', async () => {
      tts.mockRejectedValue(new Error('ElevenLabs is down'));

      await expect(submit()).resolves.toMatchObject({ status: 'checked' });
    });
  });

  describe('when it works', () => {
    beforeEach(() =>
      tts.mockResolvedValue({
        audio: Buffer.from('id3 fake mp3'),
        mimeType: 'audio/mpeg',
        characters: 42,
      }),
    );

    it('hands the audio over inline, stored nowhere', async () => {
      const answer = (await submit()) as {
        reply: { audio_base64: string | null; mime_type: string | null };
      };

      expect(answer.reply.mime_type).toBe('audio/mpeg');
      expect(Buffer.from(answer.reply.audio_base64 as string, 'base64').toString()).toBe(
        'id3 fake mp3',
      );
    });

    /** Characters are what the bill counts, so they are written beside everything else spent. */
    it('writes down what the speaking cost', async () => {
      await submit();

      expect(prisma.voiceSubmission.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { replyTtsChars: 42 } }),
      );
    });

    it('speaks the reply the checker wrote and nothing else', async () => {
      await submit();

      expect(tts).toHaveBeenCalledWith('Sehr gut, dann sehen wir uns am Donnerstag.');
    });

    /** Last, so that everything a student needs is already decided before it runs. */
    it('is called after the mark has been stored', async () => {
      await submit();

      const checkedAt = prisma.voiceSubmission.update.mock.invocationCallOrder[1];
      expect(tts.mock.invocationCallOrder[0]).toBeGreaterThan(checkedAt);
    });
  });
});
