import type { Correction } from '@/api/writingApi';

/**
 * Putting the checker's corrections back where they belong, inside the sentence.
 *
 * A correction arrives as a pair - what was said, what it should be - with no position in it. On
 * a separate list under the answer the student has to find the place themselves, and in a spoken
 * answer they often cannot: the words are a machine's guess at what they said, read once.
 * Threaded into the line, the mistake is struck through with the right form beside it, and there
 * is nothing to hunt for.
 *
 * The match is exact and nothing is guessed. German exercises in this project do not compare
 * approximately, and this is the same rule in a different coat: a correction whose words are not
 * literally in the transcript is not placed anywhere near a word that merely resembles it. It is
 * handed back in `missed`, for the screen to list underneath, which is what the whole answer used
 * to look like.
 *
 * Each correction is placed once. The checker returns at most two, and a correction applied to
 * every occurrence would rewrite a word the student got right the second time.
 */

export type Segment =
  | { kind: 'text'; text: string }
  | { kind: 'fix'; wrong: string; right: string; why: string };

export type PlacedCorrections = {
  /** The transcript in order, with the corrections sitting where the words were. */
  segments: Segment[];
  /** Corrections whose words were not found verbatim; shown as a list rather than guessed at. */
  missed: Correction[];
};

export const placeCorrections = (
  transcript: string,
  corrections: readonly Correction[],
): PlacedCorrections => {
  const missed: Correction[] = [];
  /** Where each correction sits, found before anything is cut, so the offsets stay honest. */
  const found: Array<{ at: number; fix: Correction }> = [];
  /** Spans already claimed, so two corrections never overlap on the same words. */
  const taken: Array<[number, number]> = [];

  for (const fix of corrections) {
    if (!fix.wrong) {
      missed.push(fix);
      continue;
    }

    let at = transcript.indexOf(fix.wrong);
    while (at !== -1 && taken.some(([from, to]) => at < to && at + fix.wrong.length > from)) {
      at = transcript.indexOf(fix.wrong, at + 1);
    }

    if (at === -1) {
      missed.push(fix);
      continue;
    }

    taken.push([at, at + fix.wrong.length]);
    found.push({ at, fix });
  }

  found.sort((a, b) => a.at - b.at);

  const segments: Segment[] = [];
  let cut = 0;

  for (const { at, fix } of found) {
    if (at > cut) segments.push({ kind: 'text', text: transcript.slice(cut, at) });
    segments.push({ kind: 'fix', wrong: fix.wrong, right: fix.right, why: fix.why });
    cut = at + fix.wrong.length;
  }

  if (cut < transcript.length) segments.push({ kind: 'text', text: transcript.slice(cut) });

  return { segments, missed };
};
