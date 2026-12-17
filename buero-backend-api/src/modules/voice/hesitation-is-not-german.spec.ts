import { countSpokenWords, spokenText } from './transcript-words';

/**
 * `äh` and `ähm` are not German, and nobody says them on purpose.
 *
 * Scribe writes down every hesitation, and the first real answer through the finished feature
 * came back as "Ich, äh, bin, äh, ähm, 30 und zwei Jahre alt und, ähm, ich komme aus der
 * Ukraine." Four of them in one sentence, from somebody thinking in their second language, which
 * is exactly who this course is for.
 *
 * Leaving them in costs three different things. The student reads their answer back and is shown
 * their nerves instead of their German. The checker reads a sentence chopped into pieces by
 * commas the student never meant. And the word count - the free barrier standing in front of a
 * paid check - counts them, so a minute of hesitating buys a check against nothing.
 *
 * The list of what counts as hesitation is deliberately short. Deleting a word a student really
 * said would be a worse bug than keeping one they did not, so `um`, `er` and `eh` are left alone:
 * they look like English hesitation and are German words.
 */

describe('hesitation in a transcript', () => {
  /** Verbatim, from the first spoken answer the finished feature ever checked. */
  const real =
    'Hallo, ich heißen Anna. Ich, äh, bin, äh, ähm, 30 und zwei Jahre alt und, ähm, ich komme aus der Ukraine.';

  it('comes out, and takes the commas that fenced it with it', () => {
    expect(spokenText(real)).toBe(
      'Hallo, ich heißen Anna. Ich bin 30 und zwei Jahre alt und ich komme aus der Ukraine.',
    );
  });

  it('leaves the mistakes the student really made', () => {
    /** Both are the student's, and both are what the checker is there to find. */
    expect(spokenText(real)).toContain('ich heißen Anna');
    expect(spokenText(real)).toContain('30 und zwei');
  });

  it('does not count towards the barrier in front of the paid check', () => {
    const stalling = 'Ähm, äh, ähm, hm, äh, ähm, äh, hmm, ich weiß nicht.';

    expect(stalling.trim().split(/\s+/u)).toHaveLength(11);
    expect(countSpokenWords(stalling)).toBe(3);
  });

  it('reads a take of nothing but hesitation as nothing said', () => {
    /** The emptiness the screening turns into "your voice could not be heard". */
    expect(spokenText('Ähm... äh, hmmm, mhm.')).toBe('');
  });

  it('catches a long one, however many letters it has', () => {
    expect(spokenText('Ich bin ähhh ähmm öhm hmmm müde')).toBe('Ich bin müde');
  });

  /** The whole reason the list is written out instead of being a loose pattern. */
  it('never deletes a German word that looks like hesitation', () => {
    const words = 'Ich gehe um acht, er kommt eh später, ihm ist das egal.';

    expect(spokenText(words)).toBe(words);
  });

  /**
   * A hum with no `h` in it, and the single letters a transcriber writes when it is spelling a
   * noise rather than a word. Both came out of the second real answer the feature checked:
   * "und ich habe mmm, mitbringen Torte".
   */
  it('catches a closed-mouth hum and a stray letter', () => {
    expect(spokenText('und ich habe mmm, mitbringen Torte')).toBe(
      'und ich habe mitbringen Torte',
    );
    expect(spokenText('Ich bin m, a, e, mmm müde.')).toBe('Ich bin müde.');
  });

  /**
   * The short words that sound like a hesitation and are not.
   *
   * `und`, `oder` and `aber` go by quickly, and `ach so`, `oh` and `ah` are reactions - a student
   * who says one has said something. Only a single letter goes, and a single letter is never a
   * German word.
   */
  it('keeps the short words that merely sound like one', () => {
    const quick = 'Ach so, oh, und oder aber, ah ja.';

    expect(spokenText(quick)).toBe(quick);
  });

  /**
   * Placing a correction inside the sentence is an exact match, by the project's own rule against
   * fuzzy comparison - so a hesitation left in the middle of a quoted span is what pushes the
   * correction out of the sentence and down to the bottom of the bubble.
   */
  it('leaves the span a correction quotes in one piece', () => {
    const heard = 'Ich ich komme morgen um am 3 Uhr und ich habe mmm, mitbringen Torte.';

    expect(spokenText(heard)).toContain('ich habe mitbringen Torte');
  });

  it('leaves an answer with no hesitation in it exactly as it was', () => {
    const clean = 'Guten Tag, ich möchte einen Termin für Donnerstag vereinbaren.';

    expect(spokenText(clean)).toBe(clean);
  });
});

/**
 * The other half of thinking out loud: saying the same word twice.
 *
 * "ich ich komme morgen um um 30 Uhr und und ich habe" - three stutters in one sentence, and
 * every one of them is a person deciding what comes next, not a person saying anything twice.
 * They cost the same three things hesitation costs: a sentence the student would not recognise
 * as theirs, a checker marking punctuation nobody meant, and words counted towards a barrier
 * that stands in front of money.
 */
describe('a word said twice in a row', () => {
  it('is written down once', () => {
    expect(
      spokenText('ich ich komme morgen um um 30 Uhr und und ich habe mitbringen Tort.'),
    ).toBe('ich komme morgen um 30 Uhr und ich habe mitbringen Tort.');
  });

  it('keeps the first spelling and the last punctuation', () => {
    /** A sentence opens with a capital; the stutter after it does not. */
    expect(spokenText('Ja ja ja, natürlich!')).toBe('Ja, natürlich!');
    expect(spokenText('Ich, ich komme gern.')).toBe('Ich komme gern.');
  });

  it('collapses what is left once the hesitation is gone', () => {
    expect(spokenText('Ich, ich äh ich komme gern.')).toBe('Ich komme gern.');
  });

  /**
   * And never across a full stop.
   *
   * Two sentences that meet at the same word are two sentences. Joining them would swallow the
   * full stop and a word with it, which is a worse sentence than the stutter ever was.
   */
  it('leaves two sentences that meet at the same word alone', () => {
    const two = 'Ich komme. Komme ich zu spät?';

    expect(spokenText(two)).toBe(two);
  });

  it('does not count a stutter towards the barrier', () => {
    expect(countSpokenWords('ich ich ich komme morgen')).toBe(3);
  });
});
