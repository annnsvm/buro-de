/**
 * What counts as having been said, out of what the provider wrote down.
 *
 * Two kinds of thing arrive in the provider's `text` field that the student did not say as
 * words, and both are taken out here before anything else looks at the transcript.
 *
 * The first is Scribe's own labels for what it hears around the speech - `[laughs]`, `[music]`,
 * `[applause]` - which land in the same field, in square brackets. A probe against the live API
 * returned exactly one of them, `[laughs]`, for a second of noise with nobody speaking at all.
 *
 * The second is hesitation. Scribe writes down every `äh` and `ähm`, and a sentence spoken by
 * somebody thinking in their second language is full of them: "Ich, äh, bin, äh, ähm, 30 und
 * zwei Jahre alt". Nobody means to say those, nobody should be marked on them, and a student
 * reading their answer back with every hesitation preserved is being shown their nerves rather
 * than their German.
 *
 * Both matter twice over. The word count is the free barrier standing in front of a paid check,
 * so eight labels or eight hesitations would otherwise buy a check against nothing - and this is
 * the text the checker reads and the student sees, so what is left here is what gets marked.
 */

/**
 * A label the provider added, not a word the student said.
 *
 * Safe to strip wholesale: German has no bracketed forms, and the provider uses brackets for
 * nothing else.
 */
const AUDIO_EVENT = /\[[^\]]*\]/gu;

/**
 * The sounds of thinking, and nothing else.
 *
 * Written out long rather than as a loose pattern, because the cost of being too eager here is a
 * real word deleted out of a student's answer. `eh` on its own is left alone (it is a word),
 * `ehm` is not; `um` and `er` are not in the list at all, however much they look like English
 * hesitation, because in German they are a preposition and a pronoun. `ah`, `oh` and `ach` stay
 * for the same reason: they are reactions, and a student who says one has said something.
 *
 * The repeats are allowed for on purpose: a long hesitation comes back as `ähhh`, `hmmm` or a
 * plain `mmm` with no `h` in it at all, which is what a closed-mouth hum sounds like.
 *
 * The last branch is the one that needs its own defence. A token of one letter - `m`, `a`, `e`,
 * `i` - is never a German word, and a transcriber only ever writes one when it is trying to
 * spell a noise. One letter is also the whole of what is lost if this is ever wrong, against a
 * sentence that otherwise comes back to the student with alphabet soup in the middle of it.
 */
const HESITATION = /^(?:ä+h+m*|ö+h+m*|e+h+m+|ä+m|h+m+|m+h+m*|m{2,}|[a-zäöüß])$/iu;

/** The punctuation a transcriber hangs on a word, stripped to see the word itself. */
const EDGES = /^[\s,.;:!?"'«»„“”()-]+|[\s,.;:!?"'«»„“”()-]+$/gu;

/** The same, at the end of a token only - the half that has to survive a merge. */
const TRAILING = /[\s,.;:!?"'«»„“”()-]+$/u;

/** A full stop, a question mark or an exclamation: the end of one thought and the start of another. */
const SENTENCE_END = /[.!?…]["'»„“”)]*$/u;

/**
 * The same word twice in a row, which is a person thinking out loud rather than saying anything
 * twice: "ich ich komme morgen um um 30 Uhr und und ich habe".
 *
 * Collapsed only across a comma or nothing at all. "Ich komme. Komme ich zu spät?" is two
 * sentences that happen to meet at the same word, and joining those would eat a full stop and a
 * word with it - so a token that ends a sentence never merges with the one after it.
 *
 * German can repeat a word honestly ("dass das das Beste ist"), and that case is lost here. It
 * costs one word out of a sentence that reads correctly without it, against a stutter in nearly
 * every spoken answer at this level.
 */
const sameWordTwice = (previous: string, core: string): boolean =>
  !SENTENCE_END.test(previous) &&
  core.length > 0 &&
  previous.replace(EDGES, '').toLocaleLowerCase('de') === core.toLocaleLowerCase('de');

/**
 * One of the two, keeping the first spelling and the last punctuation.
 *
 * The first because a sentence starts with a capital and the stutter after it does not; the last
 * because the comma or full stop belongs to whatever follows, not to the word that was repeated.
 */
const mergeRepeat = (previous: string, current: string): string =>
  previous.replace(TRAILING, '') + (TRAILING.exec(current)?.[0] ?? '');

/**
 * The transcript as the student would read it back: labels gone, hesitation gone, a stutter said
 * once.
 *
 * The commas go with the hesitation they fenced. A transcriber writes "Ich, äh, bin" with the
 * `äh` set off by commas of its own, so taking the word and leaving them would hand back
 * "Ich, bin," - which reads like a different mistake, and one the student did not make. When a
 * dropped hesitation carried a comma, the comma on the word before it goes too.
 */
export const spokenText = (text: string): string => {
  const kept: string[] = [];

  for (const token of text.replace(AUDIO_EVENT, ' ').split(/\s+/u)) {
    if (!token) continue;
    const core = token.replace(EDGES, '');

    if (HESITATION.test(core)) {
      /** The hesitation is gone; the comma that fenced it should not outlive it. */
      if (/,$/u.test(token) && kept.length > 0) {
        kept[kept.length - 1] = kept[kept.length - 1].replace(/,$/u, '');
      }
      continue;
    }

    const previous = kept[kept.length - 1];
    if (previous !== undefined && sameWordTwice(previous, core)) {
      kept[kept.length - 1] = mergeRepeat(previous, token);
      continue;
    }

    kept.push(token);
  }

  return kept.join(' ').replace(/\s+/gu, ' ').trim();
};

/** How many words the student actually said, labels and hesitation not counted. */
export const countSpokenWords = (text: string): number =>
  spokenText(text).split(/\s+/u).filter(Boolean).length;
