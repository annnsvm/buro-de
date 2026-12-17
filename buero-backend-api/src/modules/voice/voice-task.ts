import { z } from 'zod';

/**
 * A spoken task as its author wrote it, read off the practice element.
 *
 * The same validation the import already applies, applied a second time. The import refuses a bad
 * row, but a task can be edited by hand afterwards, and the second gate is what stops a hand
 * edit from reaching a student with nothing to be marked against.
 */
export const voiceTask = z.object({
  /** What the student is asked to say, in their own language. */
  task: z.string().min(1),
  /**
   * One sentence per criterion, in the author's order, and every one of them about content.
   *
   * The checker is forbidden to score pronunciation, spelling or resemblance to the sample, so a
   * criterion asking for any of those could never be earned. The import warns about the wording;
   * nothing here can tell a well-worded criterion from a badly aimed one.
   */
  criteria: z.array(z.string().min(1)).min(2).max(10),
  /**
   * Required, unlike a letter's, and for a different reason.
   *
   * When the monthly breaker trips the task degrades to a self-check against this answer. Without
   * one there would be nothing to degrade to, and a tripped breaker would simply break the task.
   */
  sampleAnswer: z.string().min(1),
  /** Who answers back. Null is fine: the reply comes from a neutral colleague. */
  persona: z.string().nullish(),
});

export type VoiceTask = z.infer<typeof voiceTask>;

/** Thrown rather than returned: a malformed task is an authoring mistake, not a student's. */
export class InvalidVoiceTaskError extends Error {}

export const parseVoiceTask = (input: unknown): VoiceTask => {
  const parsed = voiceTask.safeParse(input);
  if (!parsed.success) {
    throw new InvalidVoiceTaskError(
      'Усне завдання заповнене не повністю: ' +
        parsed.error.issues
          .map((issue) => issue.path.join('.') || 'завдання')
          .join(', '),
    );
  }
  return parsed.data;
};
