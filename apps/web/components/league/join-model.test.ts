import type { LeaguePublicSeason } from "@duna/api";
import { describe, expect, it } from "vitest";
import {
  deadlineOf,
  divisionSpots,
  fewestPlacesLeft,
  firstNightAt,
  lastNightOn,
  matchFormatLine,
  nightDays,
  nightTimes,
  perPlayerNight,
  priceFigure,
  seasonQuestions,
  seasonTimeline,
} from "./join-model";

const season = (
  patch: Partial<LeaguePublicSeason> = {},
): LeaguePublicSeason => ({
  id: "7f000000-0000-4000-8000-000000000001",
  slug: "wednesday-doubles",
  name: "Wednesday Night Doubles",
  summary: null,
  status: "registration-open",
  format: "fixed-teams",
  teamSize: 2,
  weeks: 8,
  currentWeek: 0,
  startsOn: "2027-01-06",
  timezone: "America/Denver",
  nights: [{ weekday: 3, startsAt: "18:30", endsAt: "21:30" }],
  priceMinor: 12_000,
  currency: "USD",
  priceBasis: "team",
  playoff: { teams: 4, thirdPlace: true },
  divisions: [
    {
      id: "7f000000-0000-4000-8000-000000000002",
      name: "Open",
      maxTeams: 8,
      teams: 5,
      waitlisted: 0,
      championTeamName: null,
    },
  ],
  nextPlayOn: null,
  organization: { slug: "demo-club", name: "Demo Beach Club" },
  demo: true,
  courts: ["Court 1", "Court 2"],
  teams: [],
  schedule: [],
  standings: [],
  playoffs: [],
  registration: {
    open: true,
    waitlist: false,
    closesAt: "2027-01-01T06:59:00.000Z",
  },
  play: {
    matchMinutes: 50,
    roundsPerWeek: 1,
    matchFormat: { sets: 3, pointsTo: 21 },
    rosterMin: 2,
    rosterMax: 3,
    subsAllowed: true,
    subApprovalRequired: true,
  },
  ...patch,
});

const before = Date.parse("2026-12-20T12:00:00.000Z");

describe("the league join page's words", () => {
  it("counts down to the deadline, then to the first night", () => {
    expect(deadlineOf(season(), before)).toEqual({
      kind: "closes",
      at: Date.parse("2027-01-01T06:59:00.000Z"),
    });
    const passed = Date.parse("2027-01-02T00:00:00.000Z");
    // 18:30 in Denver (UTC-7) on 6 January.
    expect(firstNightAt(season())).toBe(Date.parse("2027-01-07T01:30:00.000Z"));
    expect(
      deadlineOf(
        season({
          registration: { open: false, waitlist: true, closesAt: null },
        }),
        passed,
      ),
    ).toEqual({ kind: "starts", at: Date.parse("2027-01-07T01:30:00.000Z") });
    expect(deadlineOf(season({ status: "in-season" }), passed)).toBeNull();
  });

  it("says a night, a season and a match plainly", () => {
    expect(nightTimes({ startsAt: "18:30", endsAt: "21:30" })).toBe(
      "6:30–9:30 PM",
    );
    expect(nightTimes({ startsAt: "11:00", endsAt: "13:00" })).toBe(
      "11 AM–1 PM",
    );
    expect(nightDays(season())).toBe("Wednesdays");
    expect(lastNightOn(season())).toBe("2027-02-24");
    expect(matchFormatLine(season())).toBe("Best of three to 21");
  });

  it("prices a night for one player", () => {
    expect(priceFigure(season())).toBe("$120");
    // $120 a team of two over eight weeks.
    expect(perPlayerNight(season())).toBe("$7.50");
    expect(perPlayerNight(season({ priceBasis: "player" }))).toBe("$15.00");
    expect(perPlayerNight(season({ priceMinor: 0 }))).toBeUndefined();
    expect(priceFigure(season({ priceMinor: 0 }))).toBe("Free");
  });

  it("never shows a 0 of 0", () => {
    expect(divisionSpots(season())[0]!.line).toBe("3 of 8 places left");
    const open = season({
      divisions: [{ ...season().divisions[0]!, maxTeams: null, teams: 0 }],
    });
    expect(divisionSpots(open)[0]!.line).toBe(
      "Open entry: be the first team in",
    );
    expect(fewestPlacesLeft(open)).toBeNull();
    expect(fewestPlacesLeft(season())).toBe(3);
  });

  it("marks where the season is", () => {
    const steps = seasonTimeline(season(), before);
    expect(steps.map((step) => step.state)).toEqual([
      "now",
      "next",
      "next",
      "next",
      "next",
    ]);
    const scheduled = seasonTimeline(season({ status: "scheduled" }), before);
    expect(scheduled.map((step) => step.state)).toEqual([
      "done",
      "done",
      "now",
      "next",
      "next",
    ]);
  });

  it("answers only from what the club set", () => {
    const noSubs = seasonQuestions(
      season({ play: { ...season().play, subsAllowed: false } }),
    );
    expect(noSubs.find((item) => item.id === "miss")?.answer).toMatch(
      /does not use subs/,
    );
    expect(noSubs.find((item) => item.id === "team")?.answer).not.toMatch(
      /sub list/,
    );
  });
});
