import { describe, expect, it } from 'vitest';

import { placeCorrections } from '@/features/course-learning/PracticePanel/placeCorrections';

/**
 * Corrections belong where the words were.
 *
 * On a list under the answer the student has to find the place themselves, and in a spoken answer
 * they often cannot: the words are a machine's guess at what they said, read once. Threaded into
 * the line, the mistake is struck through with the right form beside it.
 *
 * The matching is exact, and that is the rule under test as much as the threading is. German
 * exercises in this project never compare approximately; a correction whose words are not
 * literally there is handed back untouched rather than hung on a word that merely resembles it.
 */

const fix = (wrong: string, right: string, why = '') => ({ wrong, right, why });

describe('placing a correction in the sentence', () => {
  it('cuts the line around the words that were wrong', () => {
    const said = 'Ich komme gern zu deiner Party.';

    const { segments, missed } = placeCorrections(said, [fix('komme gern', 'komme gerne')]);

    expect(missed).toEqual([]);
    expect(segments).toEqual([
      { kind: 'text', text: 'Ich ' },
      { kind: 'fix', wrong: 'komme gern', right: 'komme gerne', why: '' },
      { kind: 'text', text: ' zu deiner Party.' },
    ]);
  });

  it('keeps two corrections in the order they are said, not the order they arrived', () => {
    const said = 'Soll ich etwas mitbringe, oder komme gern ich nur so?';

    const { segments } = placeCorrections(said, [
      fix('komme gern', 'komme gerne'),
      fix('mitbringe', 'mitbringen'),
    ]);

    const fixes = segments.filter((part) => part.kind === 'fix');
    expect(fixes.map((part) => (part.kind === 'fix' ? part.wrong : ''))).toEqual([
      'mitbringe',
      'komme gern',
    ]);
  });

  it('rebuilds the sentence exactly, letter for letter', () => {
    const said = 'Guten Tag, ich brauche eine Bescheinigung fur die Behörde.';

    const { segments } = placeCorrections(said, [fix('fur', 'für', 'Умлаут.')]);

    const rebuilt = segments
      .map((part) => (part.kind === 'text' ? part.text : part.wrong))
      .join('');
    expect(rebuilt).toBe(said);
  });

  it('hands back a correction whose words are not there, rather than guessing', () => {
    const said = 'Ich möchte einen Termin vereinbaren.';

    /** Close, but not what was said. Nothing here is allowed to match approximately. */
    const { segments, missed } = placeCorrections(said, [fix('Ich mochte', 'Ich möchte')]);

    expect(missed).toEqual([fix('Ich mochte', 'Ich möchte')]);
    expect(segments).toEqual([{ kind: 'text', text: said }]);
  });

  it('never lets two corrections claim the same words', () => {
    const said = 'Ich komme gern.';

    const { segments, missed } = placeCorrections(said, [
      fix('komme gern', 'komme gerne'),
      fix('komme gern', 'komme sehr gerne'),
    ]);

    expect(segments.filter((part) => part.kind === 'fix')).toHaveLength(1);
    /** The second had nowhere left to sit, so it is listed rather than stacked on the first. */
    expect(missed).toHaveLength(1);
  });

  it('places a repeated mistake once, leaving the second time alone', () => {
    const said = 'Ich komme gern, ich komme gern.';

    const { segments } = placeCorrections(said, [fix('komme gern', 'komme gerne')]);

    expect(segments.filter((part) => part.kind === 'fix')).toHaveLength(1);
    expect(segments[segments.length - 1]).toEqual({
      kind: 'text',
      text: ', ich komme gern.',
    });
  });

  it('leaves an answer with nothing wrong in it as one plain run of text', () => {
    const said = 'Vielen Dank für die Einladung!';

    expect(placeCorrections(said, [])).toEqual({
      segments: [{ kind: 'text', text: said }],
      missed: [],
    });
  });

  it('survives an empty transcript without inventing anything', () => {
    expect(placeCorrections('', [fix('a', 'b')])).toEqual({
      segments: [],
      missed: [fix('a', 'b')],
    });
  });
});

/**
 * The answer that sent a correction to the bottom of the bubble.
 *
 * Three mistakes, three corrections, and the third one appeared under the message as a crossed-out
 * line with an arrow instead of inside the sentence where the other two were. Placing a span is
 * an exact match - this project does not compare German approximately - and the span the checker
 * quoted, "ich habe mitbringen Torte", was not in the transcript: the transcriber had written
 * "ich habe mmm, mitbringen Torte", with a closed-mouth hum sitting in the middle of it.
 *
 * So the fix was upstream, in what counts as a word. This is here to show what it was for, and to
 * fail if a hum ever gets back into the middle of a sentence.
 */
describe('three corrections in one real answer', () => {
  const said =
    'Hallo danke dass einladest du. Ich ich komme morgen um am 3 Uhr und ich habe mitbringen Torte.';
  const corrections = [
    { wrong: 'danke dass einladest du', right: 'Danke, dass du mich einlädst!', why: 'підрядне' },
    { wrong: 'um am 3 Uhr', right: 'um 3 Uhr', why: 'лише um' },
    {
      wrong: 'ich habe mitbringen Torte',
      right: 'Soll ich eine Torte mitbringen?',
      why: 'питання',
    },
  ];

  it('puts all three inside the sentence and leaves none behind', () => {
    const placed = placeCorrections(said, corrections);

    expect(placed.missed).toEqual([]);
    expect(placed.segments.filter((part) => part.kind === 'fix')).toHaveLength(3);
  });

  it('keeps the words between them in the order they were said', () => {
    const placed = placeCorrections(said, corrections);

    expect(
      placed.segments.map((part) => (part.kind === 'fix' ? `«${part.wrong}»` : part.text)).join(''),
    ).toBe(
      'Hallo «danke dass einladest du». Ich ich komme morgen «um am 3 Uhr» und «ich habe mitbringen Torte».',
    );
  });
});
