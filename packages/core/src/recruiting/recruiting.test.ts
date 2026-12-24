import { describe, expect, it } from "vitest";
import {
  mayNameInterest,
  nextPeriodChange,
  periodOn,
  type RecruitingAction,
  recruitingStatus,
  rulebookKey,
  schoolYearOf,
  seasonAfter,
  seasonOn,
  STARTING_RULEBOOKS,
  startingRulebook,
} from ".";

const indoor = startingRulebook("ncaa-i-womens-indoor")!;
const beach = startingRulebook("ncaa-i-womens-beach")!;
const state = (
  rulebook: typeof indoor | undefined,
  gradYear: number | undefined,
  on: string,
  action: RecruitingAction,
) =>
  recruitingStatus({ rulebook, gradYear, on }).find(
    (item) => item.action === action,
  )!;

describe("recruiting calendars", () => {
  it("lets the shorter exception win inside a longer period", () => {
    expect(periodOn(indoor, "2026-11-08")?.kind).toBe("contact");
    expect(periodOn(indoor, "2026-11-09")?.kind).toBe("dead");
    expect(periodOn(indoor, "2026-11-12")?.kind).toBe("dead");
    expect(periodOn(indoor, "2026-11-13")?.kind).toBe("contact");
    expect(periodOn(indoor, "2026-12-24")?.kind).toBe("dead");
    expect(periodOn(indoor, "2027-01-02")?.kind).toBe("quiet");
    expect(periodOn(indoor, "2027-06-26")?.kind).toBe("contact");
    expect(periodOn(indoor, "2027-07-01")?.kind).toBe("quiet");
  });

  it("says when the period changes next", () => {
    expect(nextPeriodChange(indoor, "2026-12-24")).toMatchObject({
      date: "2027-01-02",
      period: { kind: "quiet" },
    });
    expect(nextPeriodChange(beach, "2027-05-06")).toMatchObject({
      date: "2027-05-10",
      period: { kind: "evaluation" },
    });
    expect(nextPeriodChange(beach, "2027-07-01")).toBeUndefined();
  });

  it("covers every day of a published season, exactly once per key", () => {
    const keys = STARTING_RULEBOOKS.map((item) => item.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const book of STARTING_RULEBOOKS) {
      expect(rulebookKey(book)).toBe(book.key);
      const ids = book.sources.map((item) => item.id);
      for (const rule of book.rules) {
        if (rule.sourceId) expect(ids).toContain(rule.sourceId);
      }
      if (book.calendar !== "published") continue;
      expect(ids).toContain(book.calendarSourceId);
      for (
        let time = Date.parse(book.seasonStart);
        time <= Date.parse(book.seasonEnd);
        time += 86_400_000
      ) {
        expect(periodOn(book, new Date(time))).toBeDefined();
      }
    }
  });
});

describe("what a program may do with a class", () => {
  it("opens Division I messages on June 15 after sophomore year", () => {
    // The class of 2029 finishes sophomore year in spring 2027.
    expect(state(indoor, 2029, "2027-06-14", "messages")).toMatchObject({
      state: "closed",
      because: "class",
      opensOn: "2027-06-15",
    });
    expect(state(indoor, 2029, "2027-06-15", "messages").state).toBe("open");
    expect(state(indoor, 2029, "2027-06-26", "off-campus")).toMatchObject({
      state: "closed",
      opensOn: "2027-08-01",
    });
  });

  it("stops in-person work by period but not messages", () => {
    expect(state(indoor, 2027, "2026-12-24", "calls").state).toBe("open");
    expect(state(indoor, 2027, "2026-12-24", "evaluate")).toMatchObject({
      state: "closed",
      because: "period",
      period: "dead",
    });
    expect(state(indoor, 2027, "2027-01-10", "official-visit").state).toBe(
      "open",
    );
    expect(state(beach, 2027, "2027-01-10", "evaluate").state).toBe("open");
    expect(state(beach, 2027, "2027-01-10", "off-campus").state).toBe("closed");
  });

  it("never guesses", () => {
    expect(state(undefined, 2027, "2026-12-24", "calls").state).toBe("unknown");
    expect(state(indoor, undefined, "2026-12-24", "calls").state).toBe(
      "unknown",
    );
    // A season Duna has no rules for yet.
    expect(state(indoor, 2028, "2027-08-01", "calls").state).toBe("unknown");
    const mens = startingRulebook("ncaa-i-mens-indoor");
    expect(state(mens, 2027, "2026-12-24", "evaluate").state).toBe("check");
  });

  it("names a college only once it may write to the player", () => {
    const on = "2026-12-24";
    expect(mayNameInterest({ rulebook: indoor, gradYear: 2029, on })).toBe(
      false,
    );
    expect(mayNameInterest({ rulebook: indoor, gradYear: 2028, on })).toBe(
      true,
    );
    expect(mayNameInterest({ rulebook: undefined, gradYear: 2027, on })).toBe(
      false,
    );
    const naia = startingRulebook("naia-womens-indoor");
    expect(mayNameInterest({ rulebook: naia, gradYear: 2030, on })).toBe(true);
  });
});

it("reads the school year from the class", () => {
  expect(schoolYearOf(2027, new Date("2026-12-24"))).toBe("12th grade");
  expect(schoolYearOf(2028, new Date("2027-07-31"))).toBe("11th grade");
  expect(schoolYearOf(2028, new Date("2027-08-01"))).toBe("12th grade");
  expect(schoolYearOf(2030, new Date("2026-12-24"))).toBe("9th grade");
  expect(schoolYearOf(2026, new Date("2026-12-24"))).toBe("Graduated");
});

describe("two seasons at once", () => {
  const now = startingRulebook("ncaa-i-womens-indoor")!;
  const next = {
    ...now,
    seasonStart: "2027-08-01",
    seasonEnd: "2028-07-31",
    periods: [
      { kind: "quiet" as const, start: "2027-08-01", end: "2027-08-31" },
    ],
  };
  it("each speaks for its own dates", () => {
    const seasons = [next, now];
    expect(seasonOn(seasons, "2027-07-31")).toBe(now);
    expect(seasonOn(seasons, "2027-08-01")).toBe(next);
    // Past the last one, the last one answers "unknown" by itself.
    expect(seasonOn(seasons, "2029-01-01")).toBe(next);
    expect(seasonOn([next], "2027-01-01")).toBe(next);
    expect(seasonOn([], "2027-01-01")).toBeUndefined();
    expect(seasonAfter(seasons, now)).toBe(next);
    expect(seasonAfter(seasons, next)).toBeUndefined();
  });
  it("the next change can be in the season after", () => {
    const last = nextPeriodChange(now, "2027-07-31");
    expect(last).toBeUndefined();
    expect(nextPeriodChange(now, "2027-07-31", next)?.date).toMatch(
      /^2027-0[89]-01$/,
    );
    // A gap between seasons is not a change of period.
    expect(
      nextPeriodChange(now, "2027-07-31", {
        ...next,
        seasonStart: "2027-09-01",
      }),
    ).toBeUndefined();
  });
});
