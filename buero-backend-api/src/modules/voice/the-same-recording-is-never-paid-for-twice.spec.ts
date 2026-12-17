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
 * The double click, the lost connection, the refresh.
 *
 * Hashed on the bytes rather than on the words, for three reasons: it is exact, it is free, and
 * it runs before the transcription instead of after it. Hashing the transcript would mean paying
 * to find out that the answer had already been paid for.
 *
 * The limit is named rather than hidden: a re-encode changes the bytes, so what this catches is
 * the literal resend. Those are the cases that actually happen.
 */
const transcribe = speechToText as jest.MockedFunction<typeof speechToText>;
const speak = textToSpeech as jest.MockedFunction<typeof textToSpeech>;
const configured = speechToTextConfigured as jest.MockedFunction<typeof speechToTextConfigured>;
const mark = markVoice as jest.MockedFunction<typeof markVoice>;

describe('the same recording sent twice', () => {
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

  const alreadyChecked = () =>
    prisma.voiceSubmission.findFirst.mockResolvedValue({
      id: 'row-earlier',
      status: VoiceSubmissionStatus.checked,
      score: 2,
      maxScore: 3,
      assessment: { criteria: [] },
      transcript: 'Ja das geht am Donnerstag',
      replyText: 'Sehr gut.',
      createdAt: new Date(),
    });

  it('returns the stored mark instead of buying it again', async () => {
    alreadyChecked();

    await expect(submit()).resolves.toMatchObject({
      status: 'checked',
      repeated: true,
      score: 2,
      max_score: 3,
      transcript: 'Ja das geht am Donnerstag',
    });
  });

  it('pays neither provider and spends no attempt', async () => {
    alreadyChecked();

    await submit();

    expect(stt).not.toHaveBeenCalled();
    expect(mark).not.toHaveBeenCalled();
    expect(prisma.voiceSubmission.create).not.toHaveBeenCalled();
  });

  /** The reply is replayed as text, because its audio was never stored anywhere. */
  it('replays the reply as text, with no audio', async () => {
    alreadyChecked();

    await expect(submit()).resolves.toMatchObject({
      reply: { text: 'Sehr gut.', audio_base64: null, mime_type: null },
    });
  });

  it('looks the recording up by its hash, scoped to this student and this task', async () => {
    await submit();

    expect(prisma.voiceSubmission.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: USER_ID,
          practiceElementId: ELEMENT_ID,
          audioHash: expect.stringMatching(/^[0-9a-f]{64}$/),
        }),
      }),
    );
  });

  /**
   * An earlier row for the same bytes that never reached a mark is not a result to replay. The
   * student is retrying something that failed, and they are entitled to have it tried again.
   */
  it('is tried again when the earlier attempt never reached a mark', async () => {
    prisma.voiceSubmission.findFirst.mockResolvedValue({
      id: 'row-earlier',
      status: VoiceSubmissionStatus.stt_failed,
      score: null,
      maxScore: null,
      assessment: null,
      transcript: null,
      replyText: null,
      createdAt: new Date(),
    });

    await expect(submit()).resolves.toMatchObject({ status: 'checked', repeated: false });
    expect(stt).toHaveBeenCalled();
  });

  /** Below the floor nothing is sent at all, and the student keeps everything. */
  it('turns away a recording too small to hold anything', async () => {
    await expect(
      service.submit(ELEMENT_ID, USER_ID, Role.student, answerFile(500)),
    ).resolves.toMatchObject({
      status: 'needs_more',
      reason: 'too_short_file',
      attempts_left: 3,
    });
    expect(stt).not.toHaveBeenCalled();
    expect(prisma.voiceSubmission.create).not.toHaveBeenCalled();
  });
});
