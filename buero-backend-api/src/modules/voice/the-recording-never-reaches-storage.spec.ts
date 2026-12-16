import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Role, VoiceSubmissionStatus } from 'src/generated/prisma/enums';
import { CloudinaryService } from '../../cloudinary/cloudinary.service';
import { VoiceModule } from './voice.module';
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
 * The promise, made mechanical.
 *
 * A student is told their recording is deleted as soon as it has been checked. That promise is
 * not kept by remembering to delete things - it is kept by there being nowhere to put them. The
 * buffer arrives in the request, goes to the transcriber, and ends when the request does.
 *
 * The recording task next to it works the other way round, and deliberately: there the recording
 * is the student's own work, kept so they can hear last week's attempt. Two microphones on one
 * screen with two different promises, and the only thing that stops the second one quietly
 * acquiring the first one's storage is this file.
 */
const transcribe = speechToText as jest.MockedFunction<typeof speechToText>;
const speak = textToSpeech as jest.MockedFunction<typeof textToSpeech>;
const configured = speechToTextConfigured as jest.MockedFunction<typeof speechToTextConfigured>;
const mark = markVoice as jest.MockedFunction<typeof markVoice>;

describe('where a spoken answer is allowed to go', () => {
  describe('the module', () => {
    /** It cannot upload a file even by mistake, because it cannot reach anything that uploads. */
    it('has no way to reach storage at all', () => {
      const providers = Reflect.getMetadata('providers', VoiceModule) as unknown[];
      const imports = Reflect.getMetadata('imports', VoiceModule) as unknown[];

      expect(providers).not.toContain(CloudinaryService);
      expect(imports.map((entry) => (entry as { name?: string })?.name)).not.toContain(
        'CloudinaryModule',
      );
    });

    /**
     * Nor does any file in it import one.
     *
     * Imports rather than mentions: the module's own comment explains why storage is absent, and
     * saying so is the point. What may never appear is a line that actually reaches for it.
     */
    it('imports no uploader anywhere in its code', () => {
      const here = __dirname;
      const offenders = readdirSync(here)
        /** The specs are excluded: this one has to name the thing it forbids. */
        .filter((name) => name.endsWith('.ts') && !name.includes('spec'))
        .filter((name) =>
          readFileSync(join(here, name), 'utf8')
            .split('\n')
            .some((line) => /^\s*import\b/.test(line) && /cloudinary/i.test(line)),
        );

      expect(offenders).toEqual([]);
    });
  });

  describe('the row that is written', () => {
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

    const everythingWritten = () => ({
      ...((prisma.voiceSubmission.create.mock.calls[0]?.[0] as { data: object })?.data ?? {}),
      ...Object.assign(
        {},
        ...prisma.voiceSubmission.update.mock.calls.map(
          (call) => (call[0] as { data: object }).data,
        ),
      ),
    });

    /**
     * Three fields with `audio` in the name, and all three are about what it cost rather than
     * what it was: how long, how large, and which bytes. Nothing that could play it back.
     */
    it('keeps only what the recording cost, never the recording', async () => {
      await service.submit(ELEMENT_ID, USER_ID, Role.student, answerFile());

      const audioKeys = Object.keys(everythingWritten()).filter((key) => /audio/i.test(key));

      expect(audioKeys.sort()).toEqual(['audioBytes', 'audioHash', 'audioSeconds']);
    });

    it('writes down no url, no path and no buffer', async () => {
      await service.submit(ELEMENT_ID, USER_ID, Role.student, answerFile());

      const written = everythingWritten();

      expect(Object.keys(written).filter((key) => /url|path|file|buffer/i.test(key))).toEqual([]);
      expect(Object.values(written).some((value) => Buffer.isBuffer(value))).toBe(false);
    });

    /** The transcript is kept; the sound it was made from is not. */
    it('keeps the words and not the voice', async () => {
      await service.submit(ELEMENT_ID, USER_ID, Role.student, answerFile());

      const written = everythingWritten() as { transcript?: string; status?: string };

      expect(written.transcript).toContain('Donnerstag');
      expect(written.status).toBe(VoiceSubmissionStatus.checked);
    });
  });
});
