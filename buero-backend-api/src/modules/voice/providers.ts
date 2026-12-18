import { elevenLabsSpeechToText } from './elevenlabs-stt';
import { elevenLabsTextToSpeech } from './elevenlabs-tts';
import type { SpeechToText } from './speech-to-text';
import type { TextToSpeech } from './text-to-speech';

/**
 * Which provider does the talking and the listening.
 *
 * Read once, at load, like every other setting in this codebase. A second provider is a new file
 * exporting the same function type and one more case here; nothing that calls these needs to
 * know which one answered.
 */

const STT_PROVIDER = process.env.VOICE_STT_PROVIDER ?? 'elevenlabs';

const SPEECH_TO_TEXT: Record<string, SpeechToText> = {
  elevenlabs: elevenLabsSpeechToText,
};

const TEXT_TO_SPEECH: Record<string, TextToSpeech> = {
  elevenlabs: elevenLabsTextToSpeech,
};

/**
 * An unknown name falls back to ElevenLabs rather than throwing at boot.
 *
 * A typo in an environment variable must not take the whole application down, and the fallback
 * is the only provider there is.
 */
export const speechToText = (): SpeechToText =>
  SPEECH_TO_TEXT[STT_PROVIDER] ?? elevenLabsSpeechToText;

export const textToSpeech = (): TextToSpeech =>
  TEXT_TO_SPEECH[STT_PROVIDER] ?? elevenLabsTextToSpeech;

/** Whether transcription can be paid for at all. Checked before anything is spent. */
export const speechToTextConfigured = (): boolean =>
  process.env.VOICE_STT_ENABLED !== 'false' && Boolean(process.env.ELEVENLABS_API_KEY);
