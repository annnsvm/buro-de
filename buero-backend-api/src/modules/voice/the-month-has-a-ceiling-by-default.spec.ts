/**
 * The monthly breaker is on without anybody setting it.
 *
 * The shared rules in `attempt-policy.ts` treat zero as "no breaker", and the letters rely on
 * that: a letter costs one call to one model and nothing is bought before anyone knows whether
 * the answer was worth buying for. A spoken answer buys a transcription first, from a plan with a
 * fixed monthly allowance, so an unset variable must not mean an uncapped month - a plan that
 * runs out mid-month stops being a cost and becomes an outage for every student at once.
 *
 * Hence a default that is a number. This is the one limit whose default has to survive somebody
 * forgetting to set it in Render, so it is tested with the variable deliberately absent.
 */

describe('the monthly breaker', () => {
  const before = process.env.VOICE_MONTHLY_BUDGET_CHECKS;

  afterEach(() => {
    if (before === undefined) delete process.env.VOICE_MONTHLY_BUDGET_CHECKS;
    else process.env.VOICE_MONTHLY_BUDGET_CHECKS = before;
    jest.resetModules();
  });

  const load = async () => {
    jest.resetModules();
    return (await import('./voice-limits')).VOICE_LIMITS;
  };

  it('is on when nobody has set the variable', async () => {
    delete process.env.VOICE_MONTHLY_BUDGET_CHECKS;

    const limits = await load();

    /** Above zero is what makes the rules apply it at all. */
    expect(limits.monthlyBudget).toBeGreaterThan(0);
  });

  it('sits inside the smallest paid transcription plan', async () => {
    delete process.env.VOICE_MONTHLY_BUDGET_CHECKS;

    const limits = await load();

    /**
     * A spoken answer runs about 45 seconds, so the ceiling in checks is also a ceiling in
     * minutes of audio. The cheapest plan carries roughly 90 minutes; this has to stay under it
     * with room for the odd long answer.
     */
    const minutesOfAudio = (limits.monthlyBudget * 45) / 60;
    expect(minutesOfAudio).toBeLessThan(90);
  });

  it('can still be turned off outright, for a month that should not be capped', async () => {
    process.env.VOICE_MONTHLY_BUDGET_CHECKS = '0';

    const limits = await load();

    expect(limits.monthlyBudget).toBe(0);
  });

  it('takes the number from the environment when there is one', async () => {
    process.env.VOICE_MONTHLY_BUDGET_CHECKS = '250';

    const limits = await load();

    expect(limits.monthlyBudget).toBe(250);
  });
});
