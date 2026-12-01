import type { LiveMatchCard, LivePath } from "@duna/api";
import { describe, expect, it } from "vitest";
import {
  bracketSections,
  dayRows,
  hitStatus,
  initialsOf,
  matchData,
  matchesAhead,
  pathView,
  poolRows,
  recentCourtChange,
  roundName,
  subjectHref,
  subjectOfId,
  teamPathMatches,
  upInWords,
  type LiveDay,
  type LiveSnapshot,
} from "./live-model";

const TZ = "America/Los_Angeles";
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const team = (n: number, name: string) => ({ id: id(n), name, seed: n });
const A = team(1, "Mara Lewis / Theo Park");
const B = team(2, "Jonas Haas / Lena Brandt");
const C = team(3, "Juno R. / Sam C.");
const D = team(4, "Noa Brooks / Luis Moreno");
const court = (n: number) => ({ id: id(100 + n), name: `Court ${n}` });

function match(
  n: number,
  input: Partial<LiveMatchCard> & Pick<LiveMatchCard, "state">,
): LiveMatchCard {
  return {
    id: id(200 + n),
    divisionId: id(900),
    divisionName: "Open",
    label: `Semi-final ${n}`,
    bracket: "winners",
    round: 1,
    position: n,
    sideA: { team: A },
    sideB: { team: B },
    ...input,
  };
}

const semiOne = match(1, {
  state: "decided",
  court: court(1),
  scheduledAt: "2026-11-30T18:00:00.000Z",
  score: {
    sets: [
      [21, 17],
      [19, 21],
      [15, 12],
    ],
    winnerTeamId: A.id,
  },
});
const semiTwo = match(2, {
  state: "live",
  sideA: { team: C },
  sideB: { team: D },
  court: court(7),
  scheduledAt: "2026-11-30T18:40:00.000Z",
  score: {
    sets: [
      [21, 18],
      [9, 7],
    ],
  },
});
const final = match(1, {
  state: "waiting",
  id: id(299),
  label: "Championship",
  round: 2,
  sideA: { team: A },
  sideB: { awaiting: "Winner of Semi-final 2" },
  court: court(7),
  scheduledAt: "2026-11-30T20:00:00.000Z",
});
const snapshot: LiveSnapshot = {
  event: {
    id: id(1),
    slug: "open",
    title: "Open",
    status: "live",
    timezone: TZ,
  },
  courts: [{ court: court(1) }, { court: court(7), now: semiTwo, next: final }],
  divisions: [
    {
      id: id(900),
      name: "Open",
      format: "single-elimination",
      pools: [],
      matches: [semiOne, semiTwo, final],
    },
  ],
};

describe("a bracket match as drawn", () => {
  it("shows the points of the set in play, and sets won once it is over", () => {
    expect(matchData(semiTwo, TZ)).toMatchObject({
      status: "live",
      note: "Set 2",
      meta: "Court 7",
      teams: [
        { name: "Juno R. / Sam C.", score: 9 },
        { name: "Noa Brooks / Luis Moreno", score: 7 },
      ],
    });
    expect(matchData(semiOne, TZ)).toMatchObject({
      status: "final",
      note: "21–17, 19–21, 15–12",
      teams: [{ score: 2, winner: true }, { score: 1 }],
    });
  });

  it("keeps the server's words for a side that is not decided, and outlines a followed team", () => {
    const data = matchData(final, TZ, new Set([A.id]));
    expect(data.status).toBe("tbd");
    expect(data.teams[1].name).toBe("Winner of Semi-final 2");
    expect(data.teams[0].followed).toBe(true);
    expect(data.meta).toBe("Court 7, 12:00 PM");
  });

  it("links a match whose teams are known to its page, when given the event", () => {
    expect(matchData(semiTwo, TZ, new Set(), "sunset-open").href).toBe(
      `/events/sunset-open/matches/${semiTwo.id}`,
    );
    // Undecided sides: nothing to watch yet. No event: no address to build.
    expect(matchData(final, TZ, new Set(), "sunset-open").href).toBeUndefined();
    expect(matchData(semiTwo, TZ).href).toBeUndefined();
    const linked = bracketSections(
      snapshot.divisions[0]!,
      TZ,
      new Set(),
      "sunset-open",
    ).flatMap((section) =>
      section.rounds.flatMap((round) =>
        round.matches.flatMap((match) => (match.href ? [match.id] : [])),
      ),
    );
    expect(linked).toEqual([semiOne.id, semiTwo.id]);
  });

  it("names a junior's team exactly as the server sent it", () => {
    const text = JSON.stringify([
      matchData(semiTwo, TZ),
      bracketSections(snapshot.divisions[0]!, TZ),
    ]);
    expect(text).toContain("Juno R. / Sam C.");
    expect(initialsOf("Juno R.")).toBe("JR");
  });
});

describe("the bracket", () => {
  it("groups rounds, names them and draws a tree only when rounds halve", () => {
    const [section] = bracketSections(snapshot.divisions[0]!, TZ);
    expect(section).toMatchObject({ key: "winners", tree: true });
    expect(section!.rounds.map((round) => round.name)).toEqual([
      "Semi-finals",
      "Final",
    ]);
    expect(
      roundName([{ ...final, label: "Contenders round 3 · match 1" }]),
    ).toBe("Contenders round 3");
  });

  it("follows a team forward by position, and stops when it has lost", () => {
    const division = snapshot.divisions[0]!;
    expect(teamPathMatches(division, A.id).map((m) => m.label)).toEqual([
      "Semi-final 1",
      "Championship",
    ]);
    expect(teamPathMatches(division, B.id).map((m) => m.label)).toEqual([
      "Semi-final 1",
    ]);
    expect(teamPathMatches(division, C.id).map((m) => m.label)).toEqual([
      "Semi-final 2",
      "Championship",
    ]);
  });
});

describe("which court, and when", () => {
  it("counts the matches still to play on the court before a match", () => {
    expect(matchesAhead(snapshot, final)).toBe(1);
    expect(matchesAhead(snapshot, { ...final, court: undefined })).toBe(
      undefined,
    );
    expect(upInWords(0)).toBe("You're up now");
    expect(upInWords(1)).toBe("You're up next");
    expect(upInWords(2, "They're")).toBe("They're up in 2 matches");
  });

  it("announces only a recent court change", () => {
    const moved = {
      ...final,
      courtChange: {
        from: court(7),
        to: court(9),
        at: "2026-11-30T19:00:00.000Z",
      },
    };
    const at = Date.parse("2026-11-30T19:05:00.000Z");
    expect(recentCourtChange(moved, at)).toBe("Court changed: 7 to 9");
    expect(recentCourtChange(moved, at + 3_600_000)).toBeUndefined();
    expect(recentCourtChange(final, at)).toBeUndefined();
  });
});

describe("a day in order", () => {
  const day: LiveDay = {
    event: snapshot.event,
    version: "v1",
    person: { name: "Mara Lewis" },
    next: final,
    entries: [
      {
        division: { id: id(900), name: "Open", format: "single-elimination" },
        team: A,
        matches: [final, semiOne],
      },
    ],
  };

  it("sorts by time and says each state in words", () => {
    expect(dayRows(day, TZ)).toEqual([
      {
        id: semiOne.id,
        time: "10:00 AM",
        title: "Jonas Haas / Lena Brandt",
        detail: "Court 1, Semi-final 1",
        status: { words: "Won 21–17, 19–21, 15–12", tone: "ok" },
        state: "done",
      },
      {
        id: final.id,
        time: "12:00 PM",
        title: "Winner of Semi-final 2",
        detail: "Court 7, Championship",
        status: { words: "Up next", tone: "neutral" },
        state: "now",
      },
    ]);
  });
});

describe("what happens next", () => {
  const target = (label: string) => ({
    kind: "match" as const,
    byes: 0,
    match: {
      id: id(500),
      label,
      court: court(3),
      scheduledAt: "2026-11-30T22:30:00.000Z",
      opponent: { awaiting: "Winner of Semi-final 2" },
    },
  });
  const bracketPath: LivePath = {
    teamId: A.id,
    status: "playing",
    next: {
      matchId: semiOne.id,
      ifWin: {
        outcome: target("Championship"),
        then: {
          ifWin: { kind: "champion" },
          ifLose: { kind: "place", place: 2, tied: false },
        },
      },
      ifLose: { outcome: { kind: "place", place: 3, tied: true } },
    },
  };

  it("states both branches with court and time, and nothing that predicts", () => {
    const view = pathView(bracketPath, TZ, "you");
    expect(view.branches).toEqual([
      {
        condition: "If you win",
        outcome: "Championship against Winner of Semi-final 2",
        detail: "Court 3, 2:30 PM",
        then: "A win there: champions. A loss: 2nd place.",
        lead: true,
      },
      { condition: "If you lose", outcome: "3rd place, shared" },
    ]);
    expect(JSON.stringify(pathView(bracketPath, TZ))).not.toMatch(
      /likely|probab|chance|odds|%|favou?r/i,
    );
  });

  it("says a pool standing only as far as it is certain", () => {
    const pool = (standing: "advances" | "out" | "open"): LivePath => ({
      teamId: A.id,
      status: "pool-play",
      pool: {
        key: "B",
        rank: 1,
        bestRank: 1,
        worstRank: 3,
        standing,
        complete: false,
        advanceCount: 2,
        remainingMatches: 1,
        byRank: [
          { rank: 1, outcome: { outcome: target("Semi-final 2") } },
          {
            rank: 3,
            outcome: { outcome: { kind: "pool-out", pool: "B", rank: 3 } },
          },
        ],
      },
    });
    expect(pathView(pool("open"), TZ, "you").summary).toBe(
      "1st in Pool B now. Whether you advance depends on results still to come.",
    );
    expect(pathView(pool("advances"), TZ).summary).toMatch(
      /^They advance from Pool B, whatever the other results\./,
    );
    expect(pathView(pool("open"), TZ).branches[1]).toEqual({
      condition: "Finish 3rd in Pool B",
      outcome: "Out after pool play, 3rd in Pool B",
    });
    expect(pathView(undefined, TZ).branches).toEqual([]);
  });
});

describe("pools and search results", () => {
  it("passes the server's numbers to the table and marks the followed team", () => {
    expect(
      poolRows(
        {
          key: "B",
          complete: false,
          played: 4,
          total: 6,
          advanceCount: 2,
          rows: [
            {
              team: C,
              rank: 1,
              played: 2,
              wins: 2,
              losses: 0,
              setsFor: 4,
              setsAgainst: 0,
              pointsFor: 84,
              pointsAgainst: 59,
              standing: "open",
            },
          ],
        },
        new Set([C.id]),
      ),
    ).toEqual([
      {
        id: C.id,
        team: "Juno R. / Sam C.",
        wins: 2,
        losses: 0,
        diff: 25,
        followed: true,
      },
    ]);
  });

  it("says where a player is, with the court only when the server sent one", () => {
    expect(
      hitStatus({ status: { kind: "live", court: court(12) } }, TZ),
    ).toEqual({ words: "Playing now on Court 12", tone: "live" });
    expect(hitStatus({ status: { kind: "live" } }, TZ).words).toBe(
      "Playing now",
    );
    expect(hitStatus({ status: { kind: "done", place: 3 } }, TZ).words).toBe(
      "Finished 3rd",
    );
  });

  it("addresses a player by the server's key and a team by its id, and nothing else", () => {
    const key = `${C.id}.0`;
    expect(
      subjectHref("open", { kind: "player", playerKey: key, team: C }),
    ).toBe(`/events/open/players/${key}`);
    expect(subjectHref("open", { kind: "team", team: C })).toBe(
      `/events/open/players/team.${C.id}`,
    );
    expect(subjectOfId(key)).toEqual({ kind: "player", playerKey: key });
    expect(subjectOfId(`team.${C.id}`)).toEqual({
      kind: "team",
      teamId: C.id,
    });
    expect(subjectOfId("team.not-an-id")).toBeUndefined();
    expect(subjectOfId("x")).toBeUndefined();
  });
});
