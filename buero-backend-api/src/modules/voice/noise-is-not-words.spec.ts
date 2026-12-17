import { countSpokenWords, spokenText } from './transcript-words';

/**
 * A room full of noise must not buy a check.
 *
 * The word count is the last free barrier in front of the paid checker, and it was counting the
 * provider's own labels as words. This is not a hypothetical: a probe against the live API, one
 * second of noise with nobody speaking, came back as `[laughs]` - a label, in the same `text`
 * field a real answer arrives in, with its own entry in `words` typed `audio_event`.
 *
 * So eight labels read as eight words and passed a barrier built to stop exactly that. The labels
 * come out of the transcript before anything looks at it - the count, the screening, the checker
 * and the student all read the same cleaned text. Hesitation comes out in the same pass, and has
 * a file of its own next door.
 */

describe('counting what was said', () => {
  it('does not count the provider labels as words', () => {
    /** Verbatim from the live probe: one second of noise, nobody speaking. */
    expect(countSpokenWords('[laughs]')).toBe(0);
  });

  it('does not let a noisy room reach the word threshold', () => {
    const noise = '[laughs] [music] [applause] [laughs] [coughs] [music] [laughs] [applause]';

    /** Eight labels, eight whitespace-separated tokens, and nothing said. */
    expect(noise.trim().split(/\s+/u).filter(Boolean)).toHaveLength(8);
    expect(countSpokenWords(noise)).toBe(0);
  });

  it('counts a real answer as it is', () => {
    const answer =
      'Guten Tag, ich brauche eine Arbeitsbescheinigung für die Behörde. Können Sie mir die ausstellen?';

    expect(countSpokenWords(answer)).toBe(14);
  });

  it('keeps the words around a label the provider dropped in mid-answer', () => {
    const answer = 'Guten Tag [laughs] ich möchte einen Termin vereinbaren';

    expect(countSpokenWords(answer)).toBe(7);
    expect(spokenText(answer)).toBe('Guten Tag ich möchte einen Termin vereinbaren');
  });

  it('treats a take of nothing but labels as having no speech at all', () => {
    /** The emptiness the screening reads to say "your voice could not be heard". */
    expect(spokenText('[music] [applause]')).toBe('');
    expect(spokenText('   ')).toBe('');
  });

  it('leaves an ordinary transcript untouched', () => {
    const answer = 'Ich heiße Olha und ich komme aus der Ukraine.';

    expect(spokenText(answer)).toBe(answer);
  });
});
