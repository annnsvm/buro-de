/**
 * Turning a student's recording into words, without naming who does it.
 *
 * One paid call sits behind this file, and it is paid for by the second of audio rather than by
 * the word: ElevenLabs bills per hour and counts silence, so the cost of a transcription is
 * decided before anybody knows whether the student said anything. That is why the caller gates
 * on bytes first and why the seconds that were billed are recorded even when the words are
 * useless.
 *
 * A provider is chosen by environment variable and passed as a default parameter, the way
 * `markWriting` takes its Anthropic client. There are no injection tokens anywhere in this
 * codebase and this is not the place to introduce them: a test passes a fake, and a second
 * provider is one new file plus one new value.
 */

/** What came back, and what it cost to get it. */
export type Transcription = {
  /** The words, as the machine heard them. Empty when it heard none. */
  text: string;
  /**
   * Seconds of audio that were billed.
   *
   * The provider's own figure where it gives one, because that is the number the invoice is
   * built from. Anything derived here would be a guess at someone else's arithmetic.
   */
  seconds: number;
  /**
   * Which language the provider thinks it heard, and how sure it is.
   *
   * Asked for rather than imposed. Forcing German would make a Ukrainian answer come back as
   * mangled German in Latin letters, which no later check could catch - the script would be
   * right and only the words would be wrong. Detected, a wrong language is a plain fact.
   */
  languageCode: string | null;
  languageProbability: number | null;
  provider: string;
  model: string;
};

/**
 * The provider could not be reached, or answered with something that was not a transcription.
 *
 * Thrown rather than returned, because by the time it happens the row already exists and the
 * caller's job is to write down what was spent, not to carry on.
 */
export class TranscriptionUnavailableError extends Error {}

export type SpeechToText = (audio: Buffer, mimeType: string) => Promise<Transcription>;
