import type { AttemptLimits } from '../writing/attempt-policy';

/**
 * The spoken task's own figures, in the shape the shared rules expect.
 *
 * The rules themselves live in `attempt-policy.ts` and are not copied: a second copy would be two
 * files drifting apart on the one subject that must not drift. Only the numbers are here, and
 * they are separate numbers because this task spends from a separate budget.
 */
export const VOICE_LIMITS: AttemptLimits = {
  /** Long enough that a double click cannot spend two checks. */
  cooldownSeconds: Number(process.env.VOICE_COOLDOWN_SECONDS ?? 30),
  /**
   * A cap across every spoken task in a day, and on by default, unlike the letters'.
   *
   * Letters have no daily cap because the worst a student can spend is their allowance times the
   * number of tasks. Here that is not the worst case: a transcription is paid for before anyone
   * knows whether it was worth paying for, so a day has to have a ceiling of its own.
   */
  dailyLimit: Number(process.env.VOICE_DAILY_LIMIT ?? 10),
  /**
   * A breaker for the month, on by default - and the letters' is not.
   *
   * Unset still means no breaker in the shared rules, so the default is a number rather than
   * zero: this task buys a transcription from a plan with a fixed monthly allowance, and a plan
   * that runs out mid-month stops being a cost and starts being an outage. A hundred checks is
   * about 75 minutes of audio, which sits inside the smallest paid plan with room to spare.
   *
   * Reaching it is not an error. The task turns into self-checking and opens the sample answer,
   * so a student still has something to practise with for the rest of the month.
   */
  monthlyBudget: Number(process.env.VOICE_MONTHLY_BUDGET_CHECKS ?? 100),
};

/**
 * How many words make an answer worth paying a checker for.
 *
 * A global constant rather than a per-task setting: this is a gate on cost, not a judgement about
 * the task. How long an answer should actually be is said in the author's criteria.
 */
export const VOICE_MIN_WORDS = Number(process.env.VOICE_MIN_WORDS ?? 8);

/**
 * How many transcriptions a student may waste in a day before the microphone closes.
 *
 * This is the limit the specification did not have, and the only one that answers humming. A
 * silent or too-short answer costs the student nothing - it must not, because they may simply
 * have a bad microphone - but the transcription was still paid for before anybody knew it was
 * silent. Without a ceiling, an answer that spends nothing of the student's own can be repeated
 * all day at the owner's expense.
 *
 * Five is deliberately generous. A student fighting a microphone gets five honest tries; nobody
 * reaches five by accident twice.
 */
export const VOICE_WASTED_DAILY_LIMIT = Number(process.env.VOICE_WASTED_DAILY_LIMIT ?? 5);

/**
 * Which detected languages count as German.
 *
 * The provider answers in ISO-639-1 or ISO-639-3 depending on the field, and the docs do not
 * reconcile the two, so all three spellings are accepted rather than guessed at.
 */
export const GERMAN_CODES = new Set(['de', 'deu', 'ger']);

/**
 * How sure the provider must be before a wrong language is acted on.
 *
 * Only a confident detection is allowed to turn a student away. An uncertain one is let through
 * to the checker, which reads the words themselves and is told to mark a non-German answer zero.
 * Refusing on a coin flip would turn a student's accent into a refusal.
 */
export const LANGUAGE_CONFIDENCE = Number(process.env.VOICE_LANGUAGE_CONFIDENCE ?? 0.7);
