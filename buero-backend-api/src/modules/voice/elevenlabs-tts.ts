import type { Speech, TextToSpeech } from './text-to-speech';

/**
 * Text to speech through ElevenLabs.
 *
 * Never throws. Every failure returns null, because the caller has already stored the reply as
 * text and a missing player is not something to tell a student about.
 */

const PROVIDER = 'elevenlabs';

/**
 * `eleven_flash_v2_5`: half the price per character of the multilingual default, German among
 * its languages, and fast enough that the reply arrives with the mark rather than after it.
 *
 * One caveat the docs name: this model does not normalise numbers by default, which matters here
 * because a character answering about a meeting will say a time. `apply_text_normalization` is
 * therefore switched on below rather than left at `auto`.
 */
const MODEL = process.env.ELEVENLABS_TTS_MODEL ?? 'eleven_flash_v2_5';

/** mp3 at 128 kbps is the API's own default, and more than enough for two spoken sentences. */
const OUTPUT_FORMAT = 'mp3_44100_128';

const TIMEOUT_MS = Number(process.env.VOICE_TTS_TIMEOUT_MS ?? 15000);

/**
 * Off until a voice is chosen, and off is the default.
 *
 * Both halves have to be true. The flag alone would let a deploy with no voice id send a request
 * that could only fail; a voice id alone would start spending the moment one was pasted in to
 * see what it sounded like.
 */
const enabled = (): boolean =>
  process.env.VOICE_TTS_ENABLED === 'true' &&
  Boolean(process.env.ELEVENLABS_VOICE_ID) &&
  Boolean(process.env.ELEVENLABS_API_KEY);

export const elevenLabsTextToSpeech: TextToSpeech = async (
  text: string,
): Promise<Speech | null> => {
  if (!enabled() || !text.trim()) return null;

  const voiceId = process.env.ELEVENLABS_VOICE_ID as string;
  const key = process.env.ELEVENLABS_API_KEY as string;

  try {
    const response = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}` +
        `?output_format=${OUTPUT_FORMAT}`,
      {
        method: 'POST',
        headers: { 'xi-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({
          text,
          model_id: MODEL,
          /** See `MODEL`: times and dates in the reply would otherwise be read out as digits. */
          apply_text_normalization: 'on',
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );

    if (!response.ok) return null;

    const audio = Buffer.from(await response.arrayBuffer());
    if (audio.byteLength === 0) return null;

    return { audio, mimeType: 'audio/mpeg', characters: text.length };
  } catch {
    /**
     * Swallowed on purpose, and the only place in this module where that is right. The mark is
     * already made and already stored; there is nothing here worth failing a request over.
     */
    return null;
  }
};

export const elevenLabsTtsProvider = PROVIDER;
