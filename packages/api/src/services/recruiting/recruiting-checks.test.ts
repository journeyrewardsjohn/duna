import { STARTING_RULEBOOKS } from "@duna/core";
import { describe, expect, it } from "vitest";
import { isSchoolEmail } from "./admin-service";
import { proposalFrom, type RuleAnswer } from "./rules-check";

const now = new Date("2026-12-24T12:00:00Z");
const current = STARTING_RULEBOOKS.find((book) =>
  book.rules.some((rule) => rule.opens.kind === "from"),
)!;
/** The rulebook in force, as the model would hand it back. */
const answer: RuleAnswer = {
  changed: false,
  summary: "Nothing changed.",
  seasonStart: current.seasonStart,
  seasonEnd: current.seasonEnd,
  calendar: current.calendar,
  rules: current.rules.map((rule) => ({
    action: rule.action,
    kind: rule.opens.kind,
    month: rule.opens.kind === "from" ? rule.opens.month : null,
    day: rule.opens.kind === "from" ? rule.opens.day : null,
    yearsBefore: rule.opens.kind === "from" ? rule.opens.yearsBefore : null,
    note: rule.note ?? null,
  })),
  periods: current.periods.map((period) => ({
    kind: period.kind,
    start: period.start,
    end: period.end,
    note: period.note ?? null,
  })),
  sources: [
    {
      title: "Recruiting calendar",
      url: "https://www.ncaa.org/calendar.pdf",
      publisher: "NCAA",
      updated: null,
    },
  ],
};

describe("a proposed rule change", () => {
  it("is a whole rulebook when an official document backs it", () => {
    const proposal = proposalFrom(current, answer, now);
    expect(proposal).toHaveProperty("book");
    if (!("book" in proposal)) return;
    expect(proposal.book.key).toBe(current.key);
    expect(proposal.book.checkedOn).toBe("2026-12-24");
    expect(proposal.book.sources[0]!.standing).toBe("official");
  });

  it("is refused without an official source", () => {
    for (const url of [
      "https://recruiting-news.example/ncaa.org",
      "https://ncaa.org.example/calendar.pdf",
      "http://www.ncaa.org/calendar.pdf",
    ]) {
      expect(
        proposalFrom(
          current,
          { ...answer, sources: [{ ...answer.sources[0]!, url }] },
          now,
        ),
      ).toHaveProperty("problem");
    }
  });

  it("may be next season's, never a mix of two", () => {
    const next = {
      ...answer,
      seasonStart: "2027-08-01",
      seasonEnd: "2028-07-31",
      periods: [
        {
          kind: "quiet" as const,
          start: "2027-08-01",
          end: "2027-08-31",
          note: null,
        },
      ],
    };
    expect(proposalFrom(current, next, now)).toHaveProperty("book");
    for (const seasonStart of ["2026-12-01", "2026-08-01"]) {
      expect(
        proposalFrom(current, { ...next, seasonStart }, now),
      ).toHaveProperty("problem", "The answer mixes two seasons.");
    }
  });

  it("is refused when a date is not a date", () => {
    expect(
      proposalFrom(current, { ...answer, seasonStart: "next August" }, now),
    ).toHaveProperty("problem");
  });
});

describe("a school email address", () => {
  it("matches the school and its departments only", () => {
    expect(isSchoolEmail("coach@asu.edu", ["www.asu.edu"])).toBe(true);
    expect(isSchoolEmail("coach@Athletics.ASU.edu", ["asu.edu"])).toBe(true);
    expect(isSchoolEmail("coach@notasu.edu", ["asu.edu"])).toBe(false);
    expect(isSchoolEmail("coach@asu.edu.example.com", ["asu.edu"])).toBe(false);
    expect(isSchoolEmail(undefined, ["asu.edu"])).toBe(false);
  });

  it("tells schools of one territory apart", () => {
    expect(isSchoolEmail("a@upr.edu.pr", ["www.upr.edu.pr"])).toBe(true);
    expect(isSchoolEmail("a@other.edu.pr", ["www.upr.edu.pr"])).toBe(false);
  });
});
