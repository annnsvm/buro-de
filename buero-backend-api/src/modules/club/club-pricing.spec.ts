import {
  FOUNDER_DEADLINE,
  FOUNDER_SEATS,
  addMonths,
  clubPrice,
  nextPeriod,
  paysFounderPrice,
} from "./club-pricing";

describe("club pricing", () => {
  const beforeDeadline = new Date("2027-01-10T12:00:00Z");
  const afterDeadline = new Date("2027-01-16T00:00:00Z");

  it("gives a newcomer the founder price before the deadline", () => {
    expect(paysFounderPrice({ now: beforeDeadline, foundersSoFar: 0 })).toBe(true);
  });

  it("ends the founder price at 23:59 Berlin time on 31 January", () => {
    expect(
      paysFounderPrice({ now: FOUNDER_DEADLINE, foundersSoFar: 0 }),
    ).toBe(true);
    expect(
      paysFounderPrice({
        now: new Date(FOUNDER_DEADLINE.getTime() + 1000),
        foundersSoFar: 0,
      }),
    ).toBe(false);
  });

  it("ends the founder price when the seats run out", () => {
    expect(
      paysFounderPrice({ now: beforeDeadline, foundersSoFar: FOUNDER_SEATS }),
    ).toBe(false);
  });

  it("keeps the founder price for a founder who renews in time", () => {
    expect(
      paysFounderPrice({
        now: afterDeadline,
        foundersSoFar: FOUNDER_SEATS,
        member: { founder: true, paidUntil: new Date("2027-04-10T00:00:00Z") },
      }),
    ).toBe(true);
    expect(
      paysFounderPrice({
        now: new Date("2027-04-10T00:00:00Z"),
        foundersSoFar: FOUNDER_SEATS,
        member: { founder: true, paidUntil: new Date("2027-04-10T00:00:00Z") },
      }),
    ).toBe(true);
  });

  it("drops the founder price as soon as access ends without renewal", () => {
    expect(
      paysFounderPrice({
        now: new Date("2027-04-10T00:01:00Z"),
        foundersSoFar: FOUNDER_SEATS,
        member: { founder: true, paidUntil: new Date("2027-04-10T00:00:00Z") },
      }),
    ).toBe(false);
  });

  it("drops the founder price after a long break", () => {
    expect(
      paysFounderPrice({
        now: new Date("2027-04-30T00:00:00Z"),
        foundersSoFar: 0,
        member: { founder: true, paidUntil: new Date("2027-04-10T00:00:00Z") },
      }),
    ).toBe(false);
  });

  it("charges the approved prices", () => {
    expect(clubPrice("quarter", true)).toBe(29);
    expect(clubPrice("month", true)).toBe(12);
    expect(clubPrice("quarter", false)).toBe(45);
    expect(clubPrice("month", false)).toBe(19);
  });

  it("adds calendar months without spilling into the next one", () => {
    expect(addMonths(new Date("2027-01-31T10:00:00Z"), 1).toISOString()).toBe(
      "2027-02-28T10:00:00.000Z",
    );
    expect(addMonths(new Date("2027-01-07T10:00:00Z"), 3).toISOString()).toBe(
      "2027-04-07T10:00:00.000Z",
    );
  });

  it("adds a renewal to the end of the current period", () => {
    const now = new Date("2027-01-20T00:00:00Z");
    const paidUntil = new Date("2027-02-07T00:00:00Z");
    expect(nextPeriod(now, paidUntil, "month")).toEqual({
      start: paidUntil,
      end: new Date("2027-03-07T00:00:00Z"),
    });
  });

  it("starts from today when the old period is over", () => {
    const now = new Date("2027-03-01T00:00:00Z");
    expect(
      nextPeriod(now, new Date("2027-02-07T00:00:00Z"), "quarter"),
    ).toEqual({ start: now, end: new Date("2027-06-01T00:00:00Z") });
  });
});
