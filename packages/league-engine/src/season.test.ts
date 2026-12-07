import { describe, expect, it } from "vitest";
import {
  computeSeasonStandings,
  decideLeagueResult,
  formLeagueTeams,
  generateLeagueSchedule,
  planSeasonTransition,
  resolvePlayoffBracket,
  seedLeaguePlayoffs,
  type LeagueSeasonFacts,
} from "./season";

const teams = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, index) => `${prefix}${index + 1}`);

describe("generateLeagueSchedule", () => {
  // Tuesday 5 January 2027, two Tuesday courts 18:00-21:00, 45-minute matches.
  const base = {
    startsOn: "2027-01-05",
    nights: [{ weekday: 2, startsAt: "18:00", endsAt: "21:00" }],
    courts: ["Court 1", "Court 2"],
    matchMinutes: 45,
    roundsPerWeek: 1,
  };

  it("plays every pairing once over a full cycle, with one bye each for an odd field", () => {
    const field = teams("t", 7);
    const schedule = generateLeagueSchedule({
      ...base,
      weeks: 7,
      divisions: [{ id: "coed", teamIds: field }],
    });
    const pairs = new Set(
      schedule.matches.map((match) =>
        [match.teamAId, match.teamBId].sort().join("-"),
      ),
    );
    expect(pairs.size).toBe(21);
    expect(schedule.matches).toHaveLength(21);
    const byes = schedule.byes.map((bye) => bye.teamId).sort();
    expect(byes).toEqual([...field].sort());
    for (let week = 1; week <= 7; week += 1) {
      const playing = schedule.matches
        .filter((match) => match.week === week)
        .flatMap((match) => [match.teamAId, match.teamBId]);
      const resting = schedule.byes.filter((bye) => bye.week === week);
      expect(resting).toHaveLength(1);
      expect(new Set(playing).size).toBe(playing.length);
      expect(playing).not.toContain(resting[0]!.teamId);
    }
    expect(schedule.weeks.map((week) => week.date).slice(0, 2)).toEqual([
      "2027-01-05",
      "2027-01-12",
    ]);
  });

  it("never double-books a court or a team across divisions and rounds", () => {
    const schedule = generateLeagueSchedule({
      ...base,
      weeks: 8,
      roundsPerWeek: 2,
      nights: [
        { weekday: 2, startsAt: "18:00", endsAt: "21:00" },
        { weekday: 4, startsAt: "18:00", endsAt: "21:00" },
      ],
      divisions: [
        { id: "a", teamIds: teams("a", 6) },
        { id: "b", teamIds: teams("b", 5) },
      ],
    });
    const courts = new Set<string>();
    const busy = new Set<string>();
    for (const match of schedule.matches) {
      const slot = `${match.date} ${match.time}`;
      const court = `${slot} ${match.court}`;
      expect(courts.has(court)).toBe(false);
      courts.add(court);
      for (const team of [match.teamAId, match.teamBId]) {
        expect(busy.has(`${slot} ${team}`)).toBe(false);
        busy.add(`${slot} ${team}`);
      }
    }
    // Two rounds a week: 3 + 2 matches each round, 16 rounds.
    expect(schedule.matches).toHaveLength(8 * 2 * (3 + 2));
    // A second cycle swaps sides.
    const first = schedule.matches.find(
      (match) => match.divisionId === "a" && match.round === 1,
    )!;
    const repeat = schedule.matches.find(
      (match) =>
        match.divisionId === "a" &&
        match.round === 6 &&
        [match.teamAId, match.teamBId].sort().join() ===
          [first.teamAId, first.teamBId].sort().join(),
    )!;
    expect(repeat.teamAId).toBe(first.teamBId);
  });

  it("refuses a week that does not fit the courts", () => {
    expect(() =>
      generateLeagueSchedule({
        ...base,
        weeks: 1,
        courts: ["Court 1"],
        nights: [{ weekday: 2, startsAt: "18:00", endsAt: "19:30" }],
        divisions: [{ id: "a", teamIds: teams("a", 8) }],
      }),
    ).toThrow(/needs 4 matches but the nights and courts hold 2/);
  });
});

describe("computeSeasonStandings", () => {
  it("accumulates weeks and breaks ties among tied teams only", () => {
    const results = [
      // Week 1
      { id: "1", teamAId: "a", teamBId: "b", sets: [{ a: 21, b: 15 }] },
      { id: "2", teamAId: "c", teamBId: "d", sets: [{ a: 21, b: 19 }] },
      // Week 2
      { id: "3", teamAId: "b", teamBId: "c", sets: [{ a: 21, b: 10 }] },
      { id: "4", teamAId: "d", teamBId: "a", sets: [{ a: 21, b: 18 }] },
      // Week 3: b and a meet again; b wins the rematch.
      { id: "5", teamAId: "a", teamBId: "b", sets: [{ a: 17, b: 21 }] },
      {
        id: "6",
        teamAId: "c",
        teamBId: "d",
        sets: [],
        forfeitTeamId: "d",
        winnerTeamId: "c",
      },
    ];
    const rows = computeSeasonStandings({
      teamIds: ["a", "b", "c", "d"],
      results,
      seed: "season",
    });
    const byTeam = Object.fromEntries(rows.map((row) => [row.teamId, row]));
    expect(byTeam.b!.wins).toBe(2);
    expect(byTeam.a!.wins).toBe(1);
    expect(byTeam.c!.wins).toBe(2);
    expect(byTeam.d!.forfeits).toBe(1);
    // b and c are level on wins; b beat c head to head.
    expect(rows.map((row) => row.teamId).slice(0, 2)).toEqual(["b", "c"]);
    // a and d are level on one win; they split... a lost to d, so d is ahead.
    expect(rows[2]!.teamId).toBe("d");
    expect(rows[3]!.teamId).toBe("a");
  });
});

describe("playoffs", () => {
  it("seeds the top of the standings and advances winners to a champion", () => {
    const standings = computeSeasonStandings({
      teamIds: ["a", "b", "c", "d", "e"],
      results: [
        { id: "1", teamAId: "a", teamBId: "b", sets: [{ a: 21, b: 1 }] },
        { id: "2", teamAId: "a", teamBId: "c", sets: [{ a: 21, b: 1 }] },
        { id: "3", teamAId: "b", teamBId: "c", sets: [{ a: 21, b: 1 }] },
        { id: "4", teamAId: "c", teamBId: "d", sets: [{ a: 21, b: 1 }] },
      ],
      seed: "x",
    });
    const bracket = seedLeaguePlayoffs({
      bracketId: "po",
      standings,
      names: {},
      teams: 3,
    });
    expect(bracket.teams.map((team) => [team.seed, team.id])).toEqual([
      [1, "a"],
      [2, "b"],
      [3, "c"],
    ]);
    const first = resolvePlayoffBracket(bracket, {});
    // Seed 1 has a bye into the final; 2 v 3 is the semifinal.
    const semi = Object.entries(first.sides).find(
      ([, sides]) => !sides.bye && sides.teamAId && sides.teamBId,
    )!;
    expect([semi[1].teamAId, semi[1].teamBId].sort()).toEqual(["b", "c"]);
    const final = bracket.matches.find(
      (match) => match.label === "Championship",
    )!;
    expect(first.sides[final.id]!.teamAId).toBe("a");
    const done = resolvePlayoffBracket(bracket, {
      [semi[0]]: "c",
      [final.id]: "c",
    });
    expect(done.champion).toBe("c");
    expect(done.runnerUp).toBe("a");
  });
});

describe("decideLeagueResult", () => {
  const scheduled = {
    status: "scheduled" as const,
    teamAId: "a",
    teamBId: "b",
  };

  it("follows report, confirm and dispute, and lets an operator settle", () => {
    const report = decideLeagueResult(scheduled, {
      kind: "report",
      byTeamId: "a",
      sets: [{ a: 21, b: 18 }],
    });
    expect(report).toMatchObject({
      ok: true,
      status: "reported",
      winnerTeamId: "a",
    });
    const reported = {
      ...scheduled,
      status: "reported" as const,
      reportedByTeamId: "a",
      reportedAt: new Date("2027-01-05T19:00:00Z"),
    };
    expect(
      decideLeagueResult(reported, { kind: "confirm", byTeamId: "a" }).ok,
    ).toBe(false);
    expect(
      decideLeagueResult(reported, { kind: "confirm", byTeamId: "b" }),
    ).toMatchObject({ ok: true, status: "final" });
    expect(
      decideLeagueResult(reported, {
        kind: "dispute",
        byTeamId: "b",
        reason: "no",
      }).ok,
    ).toBe(false);
    expect(
      decideLeagueResult(reported, {
        kind: "dispute",
        byTeamId: "b",
        reason: "Score was 21-19",
      }),
    ).toMatchObject({ ok: true, status: "disputed" });
    expect(
      decideLeagueResult(reported, {
        kind: "auto-accept",
        now: new Date("2027-01-05T19:20:00Z"),
      }).ok,
    ).toBe(false);
    expect(
      decideLeagueResult(reported, {
        kind: "auto-accept",
        now: new Date("2027-01-05T19:31:00Z"),
      }),
    ).toMatchObject({ ok: true, source: "auto-accept" });
    const disputed = { ...reported, status: "disputed" as const };
    expect(
      decideLeagueResult(disputed, {
        kind: "report",
        byTeamId: "b",
        sets: [{ a: 1, b: 21 }],
      }).ok,
    ).toBe(false);
    expect(
      decideLeagueResult(disputed, { kind: "enter", sets: [{ a: 19, b: 21 }] }),
    ).toMatchObject({ ok: true, status: "final", winnerTeamId: "b" });
    expect(
      decideLeagueResult(scheduled, {
        kind: "enter",
        sets: [],
        forfeitTeamId: "a",
      }),
    ).toMatchObject({ winnerTeamId: "b" });
    expect(
      decideLeagueResult(scheduled, {
        kind: "report",
        byTeamId: "z",
        sets: [{ a: 21, b: 1 }],
      }).ok,
    ).toBe(false);
  });
});

describe("planSeasonTransition", () => {
  const facts = (patch: Partial<LeagueSeasonFacts>): LeagueSeasonFacts => ({
    status: "draft",
    weeks: 8,
    currentWeek: 0,
    nights: 1,
    courts: 2,
    divisions: [{ id: "d", teams: 6 }],
    unplacedPlayers: 0,
    playoffsConfigured: true,
    openFixturesByWeek: {},
    openPlayoffFixtures: 0,
    decidedPlayoffDivisions: 0,
    ...patch,
  });

  it("guards every step of the lifecycle", () => {
    expect(
      planSeasonTransition(facts({ nights: 0 }), "open-registration"),
    ).toMatchObject({ ok: false });
    expect(planSeasonTransition(facts({}), "open-registration")).toMatchObject({
      ok: true,
      to: "registration-open",
    });
    expect(planSeasonTransition(facts({}), "publish-schedule").ok).toBe(false);
    expect(
      planSeasonTransition(
        facts({
          status: "registration-closed",
          divisions: [{ id: "d", teams: 1 }],
        }),
        "publish-schedule",
      ),
    ).toMatchObject({
      ok: false,
      reason: "Every division needs at least two teams.",
    });
    expect(
      planSeasonTransition(
        facts({ status: "registration-closed", unplacedPlayers: 3 }),
        "publish-schedule",
      ),
    ).toMatchObject({ ok: false });
    expect(
      planSeasonTransition(
        facts({ status: "registration-closed" }),
        "publish-schedule",
      ),
    ).toMatchObject({ ok: true, to: "scheduled" });
    expect(
      planSeasonTransition(facts({ status: "scheduled" }), "start-season"),
    ).toMatchObject({ ok: true, currentWeek: 1 });
    const running = facts({
      status: "in-season",
      currentWeek: 4,
      openFixturesByWeek: { 4: 2, 5: 3 },
    });
    expect(planSeasonTransition(running, "advance-week")).toMatchObject({
      ok: false,
      reason: "Enter or confirm 2 results from this week first.",
    });
    expect(
      planSeasonTransition(
        { ...running, openFixturesByWeek: { 5: 3 } },
        "advance-week",
      ),
    ).toMatchObject({ ok: true, currentWeek: 5 });
    expect(
      planSeasonTransition(
        { ...running, openFixturesByWeek: {} },
        "start-playoffs",
      ).ok,
    ).toBe(false);
    const lastWeek = facts({ status: "in-season", currentWeek: 8 });
    expect(planSeasonTransition(lastWeek, "advance-week").ok).toBe(false);
    expect(planSeasonTransition(lastWeek, "complete").ok).toBe(false);
    expect(planSeasonTransition(lastWeek, "start-playoffs")).toMatchObject({
      ok: true,
      to: "playoffs",
    });
    expect(
      planSeasonTransition(
        { ...lastWeek, playoffsConfigured: false },
        "complete",
      ),
    ).toMatchObject({ ok: true, to: "completed" });
    expect(
      planSeasonTransition(
        facts({ status: "playoffs", currentWeek: 8, openPlayoffFixtures: 1 }),
        "complete",
      ).ok,
    ).toBe(false);
    expect(
      planSeasonTransition(
        facts({
          status: "playoffs",
          currentWeek: 8,
          decidedPlayoffDivisions: 1,
        }),
        "complete",
      ),
    ).toMatchObject({ ok: true });
    expect(
      planSeasonTransition(facts({ status: "completed" }), "cancel").ok,
    ).toBe(false);
    expect(
      planSeasonTransition(
        facts({ status: "in-season", currentWeek: 2 }),
        "cancel",
      ),
    ).toMatchObject({ ok: true, to: "cancelled" });
  });
});

describe("formLeagueTeams", () => {
  it("snake-drafts full teams from the earliest sign-ups", () => {
    const formed = formLeagueTeams({
      teamSize: 2,
      players: [
        { personId: "p1", rating: 3.0 },
        { personId: "p2", rating: 5.0 },
        { personId: "p3", rating: 4.0 },
        { personId: "p4", rating: null },
        { personId: "late", rating: 6.0 },
      ],
    });
    expect(formed.unplaced).toEqual(["late"]);
    expect(formed.teams).toEqual([
      ["p2", "p4"],
      ["p3", "p1"],
    ]);
  });
});
