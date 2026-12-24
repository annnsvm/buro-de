import { broadcastsFrom, rehearsalLabel, rehearsalsFrom, salesOpenAtFrom } from "./club-dates";
import { FOUNDER_DEADLINE } from "./club-pricing";

const configOf = (env: Record<string, string>) => ({ get: (key: string) => env[key] }) as any;

describe("club dates from Render", () => {
  it("without variables nothing is scheduled", () => {
    const config = configOf({});
    expect(salesOpenAtFrom(config)).toBeNull();
    expect(rehearsalsFrom(config)).toEqual([]);
    expect(broadcastsFrom(config, FOUNDER_DEADLINE)).toEqual([]);
  });

  it("labels rehearsals in Ukrainian by Berlin time", () => {
    expect(rehearsalLabel(new Date("2027-01-03T09:00:00Z"))).toBe("неділю 3 січня");
    expect(rehearsalLabel(new Date("2027-01-23T09:00:00Z"))).toBe("суботу 23 січня");
  });

  it("derives broadcasts from the opening date", () => {
    const config = configOf({ CLUB_SALES_OPEN_AT: "2027-01-12T10:00:00+01:00" });
    const list = broadcastsFrom(config, FOUNDER_DEADLINE);
    expect(list.map((b) => [b.key, b.at])).toEqual([
      ["open48", "2027-01-12T09:00:00.000Z"],
      ["openAll", "2027-01-14T09:00:00.000Z"],
      ["lastCall", "2027-01-31T08:59:59.000Z"],
    ]);
    expect(list[0].text("https://buro-de.com/club")).toContain("до 31 січня");
    expect(list[2].text("https://buro-de.com/club")).toContain("закриваються 31 січня");
  });

  it("marks rehearsals after the opening as selling", () => {
    const config = configOf({
      CLUB_SALES_OPEN_AT: "2027-01-12T10:00:00+01:00",
      CLUB_REHEARSALS: "2027-01-10T10:00:00+01:00, 2027-01-24T10:00:00+01:00",
    });
    expect(rehearsalsFrom(config).map((r) => [r.key, r.salesOpen])).toEqual([
      ["rep1", false],
      ["rep2", true],
    ]);
  });
});
