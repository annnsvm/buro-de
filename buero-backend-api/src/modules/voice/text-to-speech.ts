/**
 * Giving the character a voice, which is the one part of a spoken task that may fail quietly.
 *
 * The reply is written before it is spoken and is stored as text either way, so a failure here
 * costs the player and nothing else. That ordering is deliberate: a student must never lose a
 * check they have already paid for because a third service was down.
 *
 * Billed per character, so the cost is known before the call - unlike the transcription, whose
 * price is set by the length of the recording.
 */

export type Speech = {
  audio: Buffer;
  /** What to put in the data URL, so the browser knows what it was handed. */
  mimeType: string;
  /** Characters sent, which is what the bill counts. */
  characters: number;
};

/**
 * Null means "not configured", which is a normal state and not a failure.
 *
 * Until a voice has been chosen by ear there is nothing sensible to pass, and a wrong voice is
 * worse than none: the character would speak in it to every student until someone noticed.
 */
export type TextToSpeech = (text: string) => Promise<Speech | null>;
