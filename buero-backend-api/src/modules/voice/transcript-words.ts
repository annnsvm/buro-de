/**
 * What counts as having been said, out of what the provider wrote down.
 *
 * Scribe does not only transcribe speech: it also labels what it hears around the speech, and
 * those labels land in the same `text` field, in square brackets - `[laughs]`, `[music]`,
 * `[applause]`. A probe against the live API returned exactly one of them, `[laughs]`, for a
 * second of noise with nobody speaking at all.
 *
 * That matters because the word count is the free barrier standing in front of a paid check. Left
 * to a plain split on whitespace, eight labels read as eight words, and a recording of a noisy
 * room would buy a check against nothing. The labels are stripped before counting, so noise falls
 * into a refusal that costs nothing instead.
 *
 * Only the counting uses this. What gets stored and shown to the student is the provider's own
 * text, labels included: a student reading `[laughs]` back learns something true about their
 * recording, and hiding it would make a silent take look like a mystery.
 */

/**
 * A label the provider added, not a word the student said.
 *
 * Safe to strip wholesale: German has no bracketed forms, and the provider uses brackets for
 * nothing else.
 */
const AUDIO_EVENT = /\[[^\]]*\]/gu;

/**
 * The transcript with the provider's own labels taken out.
 *
 * The gap a label leaves is collapsed rather than left behind, so a stripped transcript is one
 * plain line of words. Nothing downstream depends on the spacing - the count filters empty
 * tokens and the screening only asks whether anything is left - but a value worth reading in a
 * log is worth not leaving full of holes.
 */
export const spokenText = (text: string): string =>
  text.replace(AUDIO_EVENT, ' ').replace(/\s+/gu, ' ').trim();

/** How many words the student actually said, labels not counted. */
export const countSpokenWords = (text: string): number =>
  spokenText(text).split(/\s+/u).filter(Boolean).length;
