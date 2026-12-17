import { elevenLabsSpeechToText } from './elevenlabs-stt';
import { TranscriptionUnavailableError } from './speech-to-text';

/**
 * The one paid call that is priced by the length of the recording rather than by the answer.
 *
 * Two things are pinned here above all. First, that the seconds written down are the provider's
 * own figure, because that is the number the invoice is built from and anything derived here
 * would be a guess at someone else's arithmetic. Second, that every way the call can fail comes
 * back as one kind of error - by the time any of them happen the row already exists, and the
 * caller's job is to record what was spent, not to tell a student about ElevenLabs.
 *
 * Nothing here touches the network.
 */
const AUDIO = Buffer.from('fake opus bytes');

const ok = (body: unknown) =>
  ({ ok: true, status: 200, json: async () => body }) as unknown as Response;

const fetchMock = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  process.env.ELEVENLABS_API_KEY = 'test-key';
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterAll(() => {
  delete process.env.ELEVENLABS_API_KEY;
});

const transcribe = () => elevenLabsSpeechToText(AUDIO, 'audio/webm');

describe('what is sent', () => {
  it('posts the audio as multipart with the model named', async () => {
    fetchMock.mockResolvedValue(ok({ text: 'Ja, das geht.', audio_duration_secs: 4.2 }));

    await transcribe();

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.elevenlabs.io/v1/speech-to-text');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['xi-api-key']).toBe('test-key');

    const form = init.body as FormData;
    expect(form.get('model_id')).toBe('scribe_v3');
    expect(form.get('file')).toBeInstanceOf(Blob);
  });

  /**
   * Blank by default, so the language is detected. Forcing German would turn a Ukrainian answer
   * into mangled German in Latin letters, which no later check could catch.
   */
  it('names no language, so the provider detects one', async () => {
    fetchMock.mockResolvedValue(ok({ text: 'x', audio_duration_secs: 1 }));

    await transcribe();

    expect((fetchMock.mock.calls[0][1].body as FormData).get('language_code')).toBeNull();
  });

  it('gives up rather than waiting forever', async () => {
    fetchMock.mockResolvedValue(ok({ text: 'x', audio_duration_secs: 1 }));

    await transcribe();

    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });
});

describe('the seconds that were billed', () => {
  it("takes the provider's own figure when it gives one", async () => {
    fetchMock.mockResolvedValue(
      ok({ text: 'Ja', audio_duration_secs: 4.2, words: [{ end: 1.1, type: 'word' }] }),
    );

    /** Rounded up, because the bill is per second and a part second is a second. */
    await expect(transcribe()).resolves.toMatchObject({ seconds: 5 });
  });

  /**
   * An underestimate, and knowingly so: it cannot see the silence after the last word, which is
   * billed too. Used only when there is no figure to prefer.
   */
  it('falls back to where the last word ends', async () => {
    fetchMock.mockResolvedValue(
      ok({ text: 'Ja', words: [{ end: 1.2, type: 'word' }, { end: 3.4, type: 'word' }] }),
    );

    await expect(transcribe()).resolves.toMatchObject({ seconds: 4 });
  });

  it('reports zero rather than guessing when neither is there', async () => {
    fetchMock.mockResolvedValue(ok({ text: 'Ja' }));

    await expect(transcribe()).resolves.toMatchObject({ seconds: 0 });
  });

  it('ignores words with no end time', async () => {
    fetchMock.mockResolvedValue(
      ok({ text: 'Ja', words: [{ type: 'spacing' }, { end: 2, type: 'word' }] }),
    );

    await expect(transcribe()).resolves.toMatchObject({ seconds: 2 });
  });
});

describe('what comes back', () => {
  it('carries the words, the detected language and how sure the provider is', async () => {
    fetchMock.mockResolvedValue(
      ok({
        text: 'Ja, das geht.',
        language_code: 'deu',
        language_probability: 0.98,
        audio_duration_secs: 3,
      }),
    );

    await expect(transcribe()).resolves.toEqual({
      text: 'Ja, das geht.',
      seconds: 3,
      languageCode: 'deu',
      languageProbability: 0.98,
      provider: 'elevenlabs',
      model: 'scribe_v3',
    });
  });

  /** An empty transcription is a successful call: the student was silent, and it was paid for. */
  it('treats an empty transcription as an answer, not a failure', async () => {
    fetchMock.mockResolvedValue(ok({ text: '', audio_duration_secs: 6 }));

    await expect(transcribe()).resolves.toMatchObject({ text: '', seconds: 6 });
  });
});

describe('every way it can fail', () => {
  const refuses = async (message: RegExp) => {
    await expect(transcribe()).rejects.toBeInstanceOf(TranscriptionUnavailableError);
    await expect(transcribe()).rejects.toThrow(message);
  };

  it('reports the status when the provider refuses', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 429 } as Response);
    await refuses(/429/);
  });

  /** A timeout, a dropped connection, a DNS failure: one kind of error for the caller. */
  it('wraps a network failure rather than letting it through', async () => {
    fetchMock.mockRejectedValue(new Error('socket hang up'));
    await refuses(/socket hang up/);
  });

  it('refuses a 200 that is not JSON', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => {
        throw new Error('invalid json');
      },
    } as unknown as Response);
    await refuses(/не є JSON/);
  });

  /** A 200 with no `text` is not a transcription, whatever else it contains. */
  it('refuses a 200 with no text field', async () => {
    fetchMock.mockResolvedValue(ok({ language_code: 'deu' }));
    await refuses(/немає поля text/);
  });

  it('refuses before sending anything when there is no key', async () => {
    delete process.env.ELEVENLABS_API_KEY;
    await refuses(/ELEVENLABS_API_KEY/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
