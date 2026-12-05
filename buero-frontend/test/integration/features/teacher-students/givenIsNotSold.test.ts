import { describe, expect, it } from 'vitest';

import { matchesSearch, summarise } from '@/pages/TeacherStudentsPage/studentsSummary';
import type { Student, StudentAccessKind } from '@/api/studentsAdmin';

/**
 * A course handed to a student is not a sale.
 *
 * Both a purchase and a hand-granted course open the whole thing, and both carry
 * `access_type: purchase` on the server - deliberately, so every rule that asks "is this a
 * trial" keeps working. The only thing telling them apart is who opened it, and this
 * screen is where the author reads her own figures. Counting gifts among the purchases
 * would flatter the business quietly, in its own favour, on the one page used to decide
 * anything about pricing.
 */
const student = (
  accesses: StudentAccessKind[],
  over: Partial<Student> = {},
): Student => ({
  id: `u-${accesses.join('-')}-${over.email ?? ''}`,
  email: over.email ?? 'student@example.com',
  name: over.name ?? null,
  registered_at: '2026-01-01T00:00:00.000Z',
  courses: accesses.map((access, index) => ({
    course_id: `c${index}`,
    course_title: `Курс ${index}`,
    access,
    opened_at: '2026-01-01T00:00:00.000Z',
    completed_materials: 0,
    total_materials: 10,
    completion_percent: 0,
  })),
  ...over,
});

describe('who counts as having paid', () => {
  it('counts a purchase', () => {
    expect(summarise([student(['purchase'])]).buyers).toBe(1);
  });

  it('counts a subscription', () => {
    expect(summarise([student(['subscription'])]).buyers).toBe(1);
  });

  /** The one the whole column exists for. */
  it('does not count a course the teacher handed over', () => {
    const summary = summarise([student(['granted'])]);

    expect(summary.buyers).toBe(0);
    expect(summary.onlyFree).toBe(1);
  });

  it('does not count a trial', () => {
    const summary = summarise([student(['trial'])]);

    expect(summary.buyers).toBe(0);
    expect(summary.onlyFree).toBe(1);
  });

  /** One paid course is enough, whatever else they were given. */
  it('counts a student once, however many courses they hold', () => {
    const summary = summarise([student(['trial', 'granted', 'purchase'])]);

    expect(summary.buyers).toBe(1);
    expect(summary.onlyFree).toBe(0);
    expect(summary.withAnyCourse).toBe(1);
  });
});

describe('the four numbers together', () => {
  it('separates registering from holding anything', () => {
    const summary = summarise([
      student([], { email: 'a@example.com' }),
      student(['trial'], { email: 'b@example.com' }),
      student(['purchase'], { email: 'c@example.com' }),
    ]);

    expect(summary).toEqual({
      registered: 3,
      withAnyCourse: 2,
      buyers: 1,
      onlyFree: 1,
    });
  });

  it('says nothing rather than NaN on an empty platform', () => {
    expect(summarise([])).toEqual({
      registered: 0,
      withAnyCourse: 0,
      buyers: 0,
      onlyFree: 0,
    });
  });
});

describe('finding one student among many', () => {
  const olena = student(['purchase'], {
    email: 'olena@example.com',
    name: 'Олена Коваль',
  });

  it('matches on the address', () => {
    expect(matchesSearch(olena, 'OLENA@')).toBe(true);
  });

  it('matches on the name', () => {
    expect(matchesSearch(olena, 'коваль')).toBe(true);
  });

  /** Useful for "who is on A1" without a filter of its own. */
  it('matches on a course they hold', () => {
    expect(matchesSearch(olena, 'Курс 0')).toBe(true);
  });

  it('does not match someone else', () => {
    expect(matchesSearch(olena, 'петро')).toBe(false);
  });

  it('shows everyone when nothing is typed', () => {
    expect(matchesSearch(olena, '   ')).toBe(true);
  });

  /** A student who has not filled in a name must not break the search. */
  it('survives a student with no name', () => {
    expect(matchesSearch(student(['trial']), 'anything')).toBe(false);
  });
});
