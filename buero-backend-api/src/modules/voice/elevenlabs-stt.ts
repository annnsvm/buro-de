import {
  TranscriptionUnavailableError,
  type SpeechToText,
  type Transcription,
} from './speech-to-text';

/**
 * Speech to text through ElevenLabs.
 *
 * Plain `fetch`, `FormData` and `Blob`, all three global on the Node this runs on, so the one
 * paid call in this module adds no dependency.
 */

const ENDPOINT = 'https://api.elevenlabs.io/v1/speech-to-text';

const PROVIDER = 'elevenlabs';

/**
 * `scribe_v3` and not `scribe_v2`.
 *
 * The docs call v2 "our previous state-of-the-art speech recognition model, succeeded by
 * scribe_v3". Both cost the same per hour, so there is nothing to weigh. In the environment
 * because the name will change again and a rename must not cost a deploy.
 */
const MODEL = process.env.ELEVENLABS_STT_MODEL ?? 'scribe_v3';

/**
 * Blank on purpose: the language is detected, not declared.
 *
 * Set it to force one, which the docs accept as ISO-639-1 or ISO-639-3. Leaving it blank is what
 * makes "this answer was not in German" a fact rather than an inference - see `Transcription`.
 */
const LANGUAGE = process.env.ELEVENLABS_STT_LANGUAGE ?? '';

/**
 * Thirty seconds.
 *
 * A student is watching a spinner, but a transcription is not a page load, and giving up early
 * would throw away audio that has already been paid for.
 */
const TIMEOUT_MS = Number(process.env.VOICE_STT_TIMEOUT_MS ?? 30000);

/** Only the shape this file reads. The response carries a great deal more. */
type SttResponse = {
  text?: unknown;
  language_code?: unknown;
  language_probability?: unknown;
  audio_duration_secs?: unknown;
  words?: unknown;
};

const asNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/**
 * Where the last word ends, as a fallback for the billed duration.
 *
 * Used only when the provider gives no duration of its own. It is always an underestimate - it
 * cannot see the silence after the last word, which is billed too - so it is never preferred to
 * the provider's figure.
 */
const endOfLastWord = (words: unknown): number | null => {
  if (!Array.isArray(words)) return null;
  const ends = words
    .map((word) => (typeof word === 'object' && word ? asNumber((word as { end?: unknown }).end) : null))
    .filter((end): end is number => end !== null);
  return ends.length > 0 ? Math.max(...ends) : null;
};

export const elevenLabsSpeechToText: SpeechToText = async (
  audio: Buffer,
  mimeType: string,
): Promise<Transcription> => {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) {
    /** The caller checks for this before spending anything; reaching here is a wiring mistake. */
    throw new TranscriptionUnavailableError('ELEVENLABS_API_KEY не задано');
  }

  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(audio)], { type: mimeType }), 'answer');
  form.append('model_id', MODEL);
  if (LANGUAGE) form.append('language_code', LANGUAGE);

  let response: Response;
  try {
    response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'xi-api-key': key },
      body: form,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error: unknown) {
    /**
     * A timeout, a dropped connection, a DNS failure. Wrapped rather than rethrown so the caller
     * has one kind of failure to handle, and so a stack trace from the fetch internals never
     * reaches a student.
     */
    throw new TranscriptionUnavailableError(
      `Не вдалося звернутися до ElevenLabs: ${error instanceof Error ? error.message : 'невідома помилка'}`,
    );
  }

  if (!response.ok) {
    /**
     * Only 422 has a documented body, so nothing is parsed out of it. The status is what gets
     * written to the row; the student is told the same thing either way.
     */
    throw new TranscriptionUnavailableError(
      `ElevenLabs відповів ${response.status} на запит розшифровки`,
    );
  }

  let body: SttResponse;
  try {
    body = (await response.json()) as SttResponse;
  } catch {
    throw new TranscriptionUnavailableError('ElevenLabs повернув відповідь, яка не є JSON');
  }

  if (typeof body.text !== 'string') {
    /** A 200 with no `text` is not a transcription, whatever else it contains. */
    throw new TranscriptionUnavailableError('У відповіді ElevenLabs немає поля text');
  }

  return {
    text: body.text,
    seconds: Math.max(
      0,
      Math.ceil(asNumber(body.audio_duration_secs) ?? endOfLastWord(body.words) ?? 0),
    ),
    languageCode: typeof body.language_code === 'string' ? body.language_code : null,
    languageProbability: asNumber(body.language_probability),
    provider: PROVIDER,
    model: MODEL,
  };
};
