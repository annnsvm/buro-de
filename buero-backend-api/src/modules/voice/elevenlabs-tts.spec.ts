import { elevenLabsTextToSpeech } from './elevenlabs-tts';

/**
 * The voice of the character, which is the only paid call in a spoken task that may fail quietly.
 *
 * The property worth more than all the others here: this never throws. The mark is made and
 * stored before this is called, so a student must never lose a check they have already paid for
 * because a third service was down. Every case below ends in null, not in an exception.
 */
const fetchMock = jest.fn();

const configured = () => {
  process.env.ELEVENLABS_API_KEY = 'test-key';
  process.env.ELEVENLABS_VOICE_ID = 'voice-abc';
  process.env.VOICE_TTS_ENABLED = 'true';
};

beforeEach(() => {
  jest.clearAllMocks();
  configured();
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  delete process.env.ELEVENLABS_API_KEY;
  delete process.env.ELEVENLABS_VOICE_ID;
  delete process.env.VOICE_TTS_ENABLED;
});

const mp3 = (bytes = 'id3 fake mp3') =>
  ({
    ok: true,
    status: 200,
    arrayBuffer: async () => Buffer.from(bytes).buffer,
  }) as unknown as Response;

describe('when a voice has been chosen', () => {
  it('asks for mp3 from the chosen voice and hands back the bytes', async () => {
    fetchMock.mockResolvedValue(mp3());

    const spoken = await elevenLabsTextToSpeech('Sehr gut, bis Donnerstag.');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/v1/text-to-speech/voice-abc');
    expect(url).toContain('output_format=mp3_44100_128');
    expect(spoken).toMatchObject({
      mimeType: 'audio/mpeg',
      characters: 'Sehr gut, bis Donnerstag.'.length,
    });
    expect(spoken?.audio.byteLength).toBeGreaterThan(0);
  });

  /**
   * This model does not normalise numbers unless asked, and a character answering about a meeting
   * will say a time. Left at `auto` it would read half past ten as digits.
   */
  it('switches number reading on, because the reply says times', async () => {
    fetchMock.mockResolvedValue(mp3());

    await elevenLabsTextToSpeech('Um zehn Uhr.');

    const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string) as {
      model_id: string;
      apply_text_normalization: string;
    };
    expect(body.model_id).toBe('eleven_flash_v2_5');
    expect(body.apply_text_normalization).toBe('on');
  });
});

describe('when it cannot or should not speak', () => {
  const silentAndQuiet = async () => {
    await expect(elevenLabsTextToSpeech('Sehr gut.')).resolves.toBeNull();
  };

  /** Off is the default, and not configured is a normal state rather than a failure. */
  it('says nothing when the flag is off', async () => {
    delete process.env.VOICE_TTS_ENABLED;
    await silentAndQuiet();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  /**
   * Both halves must be true. A voice id alone would start spending the moment one was pasted in
   * to hear what it sounded like.
   */
  it('says nothing when no voice has been chosen', async () => {
    delete process.env.ELEVENLABS_VOICE_ID;
    await silentAndQuiet();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('says nothing when there is no key', async () => {
    delete process.env.ELEVENLABS_API_KEY;
    await silentAndQuiet();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not pay to speak an empty reply', async () => {
    await expect(elevenLabsTextToSpeech('   ')).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns null, never an error, when the provider refuses', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 401 } as Response);
    await silentAndQuiet();
  });

  it('returns null, never an error, when the call throws', async () => {
    fetchMock.mockRejectedValue(new Error('socket hang up'));
    await silentAndQuiet();
  });

  /** A 200 with no bytes is not audio, and an empty player is worse than none. */
  it('returns null when the answer carries no audio', async () => {
    fetchMock.mockResolvedValue(mp3(''));
    await silentAndQuiet();
  });
});
