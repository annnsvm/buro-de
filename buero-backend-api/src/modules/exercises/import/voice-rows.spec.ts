import { PracticeElementKind } from 'src/generated/prisma/enums';
import { parseQuestionCsv, parseVoiceMaterial } from './parse-question-csv';

/**
 * A spoken task, as a row of the author's file.
 *
 * VOICE is the ninth type label and the first one whose answer is paid for twice - once to turn
 * speech into text and once to judge it. Everything the import can settle for free it must settle
 * here, because a row that imports wrong is a task that spends money and then marks a student
 * against a rule nobody wrote.
 *
 * The five refusals below are all of that kind: each one is a task that would have broken, or
 * cost something, after it was already in the database.
 */
const HEADER =
  'ID,Урок,Тип,Питання,A,B,C,D,Правильна відповідь,Пояснення,Блок,Матеріал';

const quoted = (value: string) => `"${value.replace(/"/g, '""')}"`;

const row = (
  over: {
    prompt?: string;
    correct?: string;
    explanation?: string;
    block?: string;
    material?: string;
  } = {},
) =>
  [
    HEADER,
    [
      '2.3.V1',
      '2.3 Перенесення зустрічі',
      'VOICE',
      quoted(
        over.prompt ??
          'Керівниця питає, чи можна перенести зустріч на четвер. Відповідайте усно.',
      ),
      '',
      '',
      '',
      '',
      quoted(
        over.correct ??
          'Ja, das geht. Am Donnerstag habe ich Zeit, weil ich keine Termine habe.',
      ),
      quoted(over.explanation ?? RUBRIC),
      over.block ?? 'Sprechen',
      quoted(over.material ?? MATERIAL),
    ].join(','),
  ].join('\n');

const RUBRIC = [
  'Критерії (3 бали):',
  '1. Ви відповіли на питання: так або ні - 1 бал',
  '2. Є речення з weil - 1 бал',
  '3. Названо день або час - 1 бал',
].join('\n');

const MATERIAL = [
  'Персонаж: Frau Berg, керівниця відділу',
  '',
  'Konjunktiv II ще не вивчали, тож не знімайте бал за його відсутність.',
].join('\n');

describe('a spoken row', () => {
  it('imports with its criteria, its persona and its model answer', () => {
    const { elements, problems } = parseQuestionCsv(row());

    expect(problems).toEqual([]);
    expect(elements).toHaveLength(1);
    expect(elements[0]).toMatchObject({
      id: '2.3.V1',
      kind: PracticeElementKind.voice,
      voicePersona: 'Frau Berg, керівниця відділу',
    });
    expect(elements[0].criteria).toEqual([
      'Ви відповіли на питання: так або ні',
      'Є речення з weil',
      'Названо день або час',
    ]);
    expect(elements[0].sampleAnswer).toContain('Am Donnerstag');
  });

  /**
   * The task goes in the body, not the name. A name is capped and is not what the student reads,
   * and the author has written the task out once already.
   */
  it('is named from its first sentence and keeps the task in the body', () => {
    const { elements } = parseQuestionCsv(row());

    expect(elements[0].body).toContain('Відповідайте усно');
    expect(elements[0].title.length).toBeLessThanOrEqual(elements[0].body.length);
  });

  /** The note names the mistakes the answer is about to be checked for. */
  it('keeps the checker note and keeps the persona out of it', () => {
    const { elements } = parseQuestionCsv(row());

    expect(elements[0].checkerNote).toContain('Konjunktiv II');
    expect(elements[0].checkerNote).not.toContain('Персонаж');
  });

  /** Nothing here is counted, so nothing here asks for a count. */
  it('asks for no sentence count, unlike a letter', () => {
    const { elements } = parseQuestionCsv(row());

    expect(elements[0]).toMatchObject({ minSentences: null, maxSentences: null });
  });
});

describe('a spoken row that cannot be used', () => {
  const refusalFor = (over: Parameters<typeof row>[0]) => {
    const { elements, problems } = parseQuestionCsv(row(over));
    expect(elements).toHaveLength(0);
    expect(problems).toHaveLength(1);
    return problems[0];
  };

  it('is refused when it has no task', () => {
    expect(refusalFor({ prompt: '' }).message).toContain('"Питання"');
  });

  it('is refused with fewer than two criteria', () => {
    expect(
      refusalFor({ explanation: '1. Ви відповіли на питання - 1 бал' }).message,
    ).toContain('at least two criteria');
  });

  it('is refused with more than ten', () => {
    const eleven = Array.from({ length: 11 }, (_, at) => `${at + 1}. Критерій - 1 бал`);
    expect(refusalFor({ explanation: eleven.join('\n') }).message).toContain('at most 10');
  });

  /**
   * Required for a reason a letter's is not: when the monthly breaker trips, the task degrades
   * to a self-check against this answer. Without one there is nothing to degrade to.
   */
  it('is refused with no model answer, because the breaker degrades to it', () => {
    expect(refusalFor({ correct: '' }).message).toContain('Правильна відповідь');
  });

  it('is refused outside the Sprechen block', () => {
    expect(refusalFor({ block: 'Grammatik' }).message).toContain('Sprechen');
  });

  /**
   * A blank column means Grammatik, which for a spoken task is quietly wrong: it would import
   * and then sit where nothing renders it.
   */
  it('is refused when the block column is left blank', () => {
    expect(refusalFor({ block: '' }).message).toContain('Sprechen');
  });

  it('names the new label among the types a row may use', () => {
    const { problems } = parseQuestionCsv(
      [HEADER, ['2.3.X1', '2.3', 'SPEAK', 'x', '', '', '', '', 'y', '', '', ''].join(',')].join(
        '\n',
      ),
    );

    expect(problems[0].message).toContain('VOICE');
  });
});

describe('the Матеріал column of a spoken row', () => {
  it('reads the persona off its own line and leaves the rest as the note', () => {
    expect(parseVoiceMaterial('Персонаж: Herr Klein\n\nНе знімайте за артиклі.')).toEqual({
      voicePersona: 'Herr Klein',
      checkerNote: 'Не знімайте за артиклі.',
    });
  });

  it('accepts the line without a colon, as a spreadsheet may leave it', () => {
    expect(parseVoiceMaterial('Персонаж Herr Klein').voicePersona).toBe('Herr Klein');
  });

  /** A file written before the convention existed still imports; the answer is neutral. */
  it('keeps the whole column as the note when no persona is named', () => {
    expect(parseVoiceMaterial('Не знімайте за артиклі.')).toEqual({
      voicePersona: null,
      checkerNote: 'Не знімайте за артиклі.',
    });
  });

  it('reports an empty column as no persona and no note', () => {
    expect(parseVoiceMaterial('   ')).toEqual({ voicePersona: null, checkerNote: null });
  });
});
