import { describe, expect, it } from "vitest";
import { momentsKinds, momentsMomentSchema } from "../../contracts/moments";
import {
  MOMENTS_UPSET_GAP,
  momentsActiveWeeks,
  momentsBase,
  momentsDedupe,
  momentsForAdvance,
  momentsForEveryday,
  momentsForFirstMatch,
  momentsForLeague,
  momentsForMatch,
  momentsForMembershipJoined,
  momentsForPlacing,
  momentsForProgramFinished,
  momentsForRatingHistory,
  momentsForStaff,
  momentsForStreak,
  momentsForTeamMade,
  momentsForTransaction,
  momentsIsoWeek,
  momentsIsUpset,
  momentsMonogram,
  momentsPlaceLabel,
  momentsSelectPending,
  momentsShareable,
  momentsWinChance,
  type MomentsMatchInput,
} from "./rules";

const MATCH = "30000000-0000-4000-8000-000000000001";
const DIVISION = "30000000-0000-4000-8000-000000000002";
const PERSON = "30000000-0000-4000-8000-000000000003";
const at = "2026-12-05T17:00:00.000Z";
const club = {
  id: "30000000-0000-4000-8000-000000000009",
  name: "Sunset Beach Club",
  colour: "#1F6F78",
  monogram: "SB",
};

const match = (over: Partial<MomentsMatchInput> = {}): MomentsMatchInput => ({
  matchId: MATCH,
  confirmed: true,
  won: true,
  occurredAt: at,
  teamSize: 2,
  own: { names: ["Mara Lewis", "Theo Park"] },
  opponents: { names: ["Noa Williams", "Sam Rivera"] },
  sets: [
    [21, 18],
    [21, 16],
  ],
  ...over,
});
const only = <T>(items: readonly T[]): T => {
  expect(items).toHaveLength(1);
  return items[0]!;
};

describe("moments: matches", () => {
  it("makes no moment at all for an unconfirmed result", () => {
    expect(momentsForMatch(match({ confirmed: false }))).toEqual([]);
    expect(momentsForMatch(match({ confirmed: false, won: false }))).toEqual(
      [],
    );
  });

  it("records a loss quietly: no powder, a quiet share, the next thing", () => {
    const lost = only(
      momentsForMatch(
        match({
          won: false,
          sets: [
            [19, 21],
            [17, 21],
          ],
          next: { label: "See the draw", href: "/events/sunset-open" },
        }),
      ),
    );
    expect(lost).toMatchObject({
      key: `match-lost:${MATCH}`,
      kind: "match-lost",
      size: "none",
      lift: false,
      reasons: [],
      share: "quiet",
      next: { label: "See the draw", href: "/events/sunset-open" },
    });
    expect(lost.accessibilityLabel).toBe("You lost. 19-21, 17-21");
    expect(lost.title).not.toMatch(/won|congrat/i);
  });

  it("bursts for a win and leads with sharing", () => {
    const won = only(
      momentsForMatch(match({ event: "Sunset Open", division: "Open" })),
    );
    expect(won).toMatchObject({
      key: `match-won:${MATCH}`,
      kind: "match-won",
      size: "burst",
      lift: false,
      reasons: [],
      share: "lead",
      title: "You won",
      subject: { type: "match", id: MATCH },
    });
    expect(won.accessibilityLabel).toBe(
      "You won. Sunset Open, Open. 21-18, 21-16",
    );
    expect(momentsMomentSchema.parse(won)).toEqual(won);
  });

  it("lifts for a comeback after losing the first set", () => {
    const won = only(
      momentsForMatch(
        match({
          sets: [
            [18, 21],
            [21, 17],
            [15, 12],
          ],
        }),
      ),
    );
    expect(won.lift).toBe(true);
    expect(won.reasons).toEqual(["comeback", "deciding-set"]);
    expect(won.size).toBe("burst");
  });

  it("lifts for a deciding-set win without a comeback", () => {
    const won = only(
      momentsForMatch(
        match({
          sets: [
            [21, 17],
            [18, 21],
            [15, 13],
          ],
        }),
      ),
    );
    expect(won.reasons).toEqual(["deciding-set"]);
    expect(won.lift).toBe(true);
  });

  it("does not call a straight-sets win a decider or a comeback", () => {
    expect(only(momentsForMatch(match())).reasons).toEqual([]);
  });

  it("lifts for an upset: opponents rated 0.25 or more above", () => {
    const upset = only(
      momentsForMatch(
        match({
          own: { names: ["A"], rating: 4 },
          opponents: { names: ["B"], rating: 4.25 },
        }),
      ),
    );
    expect(upset.reasons).toEqual(["upset"]);
    expect(upset.lift).toBe(true);
    const close = only(
      momentsForMatch(
        match({
          own: { names: ["A"], rating: 4 },
          opponents: { names: ["B"], rating: 4.2 },
        }),
      ),
    );
    expect(close.lift).toBe(false);
  });

  it("uses the rating system's own expectation when there is one", () => {
    const bar = momentsWinChance(0, MOMENTS_UPSET_GAP);
    expect(bar).toBeCloseTo(0.405, 2);
    expect(
      momentsIsUpset({ teamSize: 2, expectedWinProbability: bar - 0.01 }),
    ).toBe(true);
    expect(momentsIsUpset({ teamSize: 2, expectedWinProbability: 0.48 })).toBe(
      false,
    );
    // The expectation wins over the averages.
    expect(
      momentsIsUpset({
        teamSize: 2,
        expectedWinProbability: 0.6,
        ownRating: 3,
        opponentRating: 5,
      }),
    ).toBe(false);
    expect(momentsIsUpset({ teamSize: 2 })).toBe(false);
  });

  it("names the team and uses no rating on 4v4 and 6v6", () => {
    for (const teamSize of [4, 6]) {
      const won = only(
        momentsForMatch(
          match({
            teamSize,
            own: { teamName: "Sand Sharks", names: [], rating: 3 },
            opponents: { teamName: "Net Results", names: [], rating: 5 },
          }),
        ),
      );
      expect(won.title).toBe("Sand Sharks won");
      expect(won.detail).toContain("Beat Net Results");
      expect(won.reasons).not.toContain("upset");
      const lost = only(
        momentsForMatch(
          match({
            teamSize,
            won: false,
            own: { teamName: "Sand Sharks", names: [] },
            opponents: { teamName: "Net Results", names: [] },
          }),
        ),
      );
      expect(lost.accessibilityLabel).toMatch(/^Sand Sharks lost/);
    }
  });

  it("handles a forfeit with no sets", () => {
    const won = only(momentsForMatch(match({ sets: [] })));
    expect(won.detail).toBe("Beat Noa Williams / Sam Rivera.");
    expect(won.lift).toBe(false);
  });
});

describe("moments: advancing", () => {
  it("bursts with a quiet share", () => {
    const advanced = only(
      momentsForAdvance({
        divisionId: DIVISION,
        to: "the bracket",
        stage: "bracket",
        occurredAt: at,
        event: "Sunset Open",
        division: "Open",
      }),
    );
    expect(advanced).toMatchObject({
      key: `advanced:${DIVISION}:bracket`,
      kind: "advanced",
      size: "burst",
      share: "quiet",
      lift: false,
    });
  });
});

describe("moments: placings and medals", () => {
  const placing = (place: number, over = {}) =>
    momentsForPlacing({
      divisionId: DIVISION,
      place,
      shared: false,
      final: true,
      occurredAt: at,
      event: "Sunset Open",
      division: "Women's Open",
      ...over,
    });

  it("never gives a place or a medal before results are final", () => {
    for (const place of [1, 2, 3, 4, 9]) {
      expect(placing(place, { final: false })).toEqual([]);
    }
  });

  it("blooms in gold for 1st", () => {
    const won = only(placing(1, { fieldSize: 16 }));
    expect(won).toMatchObject({
      key: `division-won:${DIVISION}`,
      kind: "division-won",
      size: "bloom",
      share: "lead",
      medal: {
        metal: "gold",
        place: 1,
        shared: false,
        label: "1st",
        fieldSize: 16,
        marks: [],
      },
    });
    expect(won.accessibilityLabel).toBe(
      "You won. Sunset Open, Women's Open, 1st place",
    );
  });

  it("bursts in silver and bronze for 2nd and 3rd", () => {
    expect(only(placing(2))).toMatchObject({
      key: `placed:${DIVISION}`,
      kind: "placed",
      size: "burst",
      share: "lead",
      medal: { metal: "silver", label: "2nd" },
    });
    expect(only(placing(3))).toMatchObject({
      kind: "placed",
      size: "burst",
      medal: { metal: "bronze", label: "3rd" },
    });
  });

  it('labels a shared place "3rd, shared"', () => {
    const third = only(placing(3, { shared: true }));
    expect(third.medal).toMatchObject({ shared: true, label: "3rd, shared" });
    expect(third.title).toBe("You finished 3rd, shared");
    expect(momentsPlaceLabel(5, true)).toBe("5th, shared");
    expect(momentsPlaceLabel(11, false)).toBe("11th");
    expect(momentsPlaceLabel(22, false)).toBe("22nd");
  });

  it("gives 4th and below a clean place chip: no powder, no medal", () => {
    for (const place of [4, 5, 9, 17]) {
      const placed = only(placing(place));
      expect(placed).toMatchObject({
        kind: "placed",
        size: "none",
        share: "quiet",
        lift: false,
      });
      expect(placed.medal?.metal).toBeNull();
      expect(placed.medal?.place).toBe(place);
    }
  });

  it("adds earned marks beside a place", () => {
    expect(
      only(placing(2, { reached: "final", poolWinner: true })).medal?.marks,
    ).toEqual(["Finalist", "Pool winner"]);
    expect(
      only(placing(3, { reached: "semi-final", personalBest: true })).medal
        ?.marks,
    ).toEqual(["Semi-finalist", "Personal best finish"]);
    expect(only(placing(5, { reached: "quarter-final" })).medal?.marks).toEqual(
      ["Quarter-finalist"],
    );
    // The winner needs no "Finalist".
    expect(
      only(placing(1, { reached: "final", personalBest: true })).medal?.marks,
    ).toEqual([]);
  });

  it("carries a prize only when one is given", () => {
    expect(only(placing(1)).prize).toBeUndefined();
    expect(only(placing(1, { prizeLabel: "$400" })).prize).toEqual({
      label: "$400",
    });
  });
});

describe("moments: league", () => {
  it("blooms for a league win and stays quiet when a season just ends", () => {
    expect(
      only(
        momentsForLeague({
          leagueId: DIVISION,
          outcome: "won",
          league: "Tuesday Fours",
          occurredAt: at,
        }),
      ),
    ).toMatchObject({ kind: "league-won", size: "bloom", share: "lead" });
    expect(
      only(
        momentsForLeague({
          leagueId: DIVISION,
          outcome: "over",
          league: "Tuesday Fours",
          occurredAt: at,
        }),
      ),
    ).toMatchObject({ kind: "season-over", size: "none", share: "quiet" });
  });
});

describe("moments: rating milestones", () => {
  const day = (n: number) =>
    new Date(Date.UTC(2026, 9, 1) + n * 86_400_000).toISOString();
  const history = (values: readonly number[], step = 1) =>
    values.slice(1).map((after, index) => ({
      at: day(index * step),
      before: values[index]!,
      after,
    }));
  const run = (values: readonly number[], step = 1, isJunior = false) =>
    momentsForRatingHistory(history(values, step), {
      personId: PERSON,
      isJunior,
    });

  it("blooms with the number when a whole number is crossed upward", () => {
    const [moment] = run([3.9, 3.96, 4.03]);
    expect(moment).toMatchObject({
      key: "rating-milestone:whole:4",
      kind: "rating-milestone",
      size: "bloom",
      share: "lead",
      title: "Level 4 reached",
    });
    expect(moment!.detail).toContain("4.03");
  });

  it("names crossing 6 as becoming a Pro", () => {
    const [moment] = run([5.9, 6.04]);
    expect(moment).toMatchObject({
      key: "rating-milestone:whole:6",
      title: "You're a Pro",
    });
    expect(moment!.detail).toContain("professional level");
  });

  it("never fires on a drop, and only once per whole number", () => {
    expect(run([4.1, 3.9])).toEqual([]);
    const moments = run([3.9, 4.05, 3.95, 4.02, 4.2]);
    expect(
      moments.filter((item) => item.key === "rating-milestone:whole:4"),
    ).toHaveLength(1);
  });

  it("celebrates a personal best, at most one per seven days", () => {
    // Daily gains: every match is a new best.
    const daily = run([
      3.1, 3.12, 3.14, 3.16, 3.18, 3.2, 3.22, 3.24, 3.26, 3.28, 3.3, 3.32, 3.34,
      3.36, 3.38, 3.4,
    ]);
    const bests = daily.filter((item) => item.key.includes(":best:"));
    expect(bests.length).toBe(2);
    const [first, second] = bests;
    expect(
      Date.parse(second!.occurredAt) - Date.parse(first!.occurredAt),
    ).toBeGreaterThanOrEqual(7 * 86_400_000);
    expect(first).toMatchObject({ size: "bloom", share: "lead" });
    expect(first!.title).toMatch(/^New personal best: 3\.\d\d$/);
    expect(new Set(bests.map((item) => item.key)).size).toBe(2);
  });

  it("waits for a rating to settle before calling a best", () => {
    expect(run([3.1, 3.2, 3.3])).toEqual([]);
  });

  it("does not call a recovery below the old peak a best", () => {
    const moments = run([3.48, 3.5, 3.52, 3.54, 3.56, 3.58, 3.6, 3.3, 3.4], 8);
    expect(
      moments.every(
        (item) => Date.parse(item.occurredAt) <= Date.parse(day(40)),
      ),
    ).toBe(true);
    expect(moments.at(-1)!.title).toBe("New personal best: 3.60");
  });

  it("makes no rating moment shareable for a junior", () => {
    const moments = run([3.9, 3.92, 3.94, 3.96, 3.98, 4.01, 4.1], 8, true);
    expect(moments.length).toBeGreaterThan(1);
    for (const moment of moments) {
      expect(moment.share).toBe("none");
      expect(momentsShareable(moment)).toBe(false);
    }
  });
});

describe("moments: firsts, streaks, programs, membership, teams", () => {
  it("bursts for a first match, confirmed only", () => {
    const input = {
      matchId: MATCH,
      confirmed: true,
      won: true,
      occurredAt: at,
    };
    expect(only(momentsForFirstMatch(input))).toMatchObject({
      key: `first-match:${MATCH}`,
      size: "burst",
      share: "quiet",
    });
    expect(momentsForFirstMatch({ ...input, confirmed: false })).toEqual([]);
  });

  it("marks 4, 8 and 12 active weeks: puff, burst, burst", () => {
    const streak = (weeks: number) =>
      momentsForStreak({ personId: PERSON, weeks, occurredAt: at });
    expect(only(streak(4))).toMatchObject({
      key: "streak:4:2026-W49",
      size: "puff",
      share: "quiet",
    });
    expect(only(streak(8)).size).toBe("burst");
    expect(only(streak(12)).size).toBe("burst");
    for (const weeks of [0, 1, 3, 5, 7, 9, 11, 13, 16]) {
      expect(streak(weeks)).toEqual([]);
    }
  });

  it("counts weeks in a row ending this week", () => {
    const now = new Date(at);
    const weeksAgo = (n: number) =>
      new Date(now.getTime() - n * 7 * 86_400_000);
    expect(momentsActiveWeeks([0, 1, 2, 3].map(weeksAgo), now)).toBe(4);
    expect(momentsActiveWeeks([0, 1, 3, 4].map(weeksAgo), now)).toBe(2);
    expect(momentsActiveWeeks([1, 2, 3].map(weeksAgo), now)).toBe(0);
    expect(momentsIsoWeek(new Date("2027-01-01T12:00:00Z"))).toBe("2026-W53");
    expect(momentsIsoWeek(new Date("2026-12-28T00:00:00Z"))).toBe("2026-W53");
  });

  it("bursts for a finished program", () => {
    expect(
      only(
        momentsForProgramFinished({
          programId: DIVISION,
          program: "Serve and Pass",
          occurredAt: at,
          organization: club,
        }),
      ),
    ).toMatchObject({
      kind: "program-finished",
      size: "burst",
      tone: "#1F6F78",
    });
  });

  it("gives joining a club its own moment in the club's colour", () => {
    const joined = only(
      momentsForMembershipJoined({
        membershipId: DIVISION,
        plan: "Club",
        memberNumber: "0418",
        occurredAt: at,
        organization: club,
      }),
    );
    expect(joined).toMatchObject({
      key: `membership-joined:${DIVISION}`,
      kind: "membership-joined",
      size: "burst",
      share: "quiet",
      tone: "#1F6F78",
      title: "Welcome to Sunset Beach Club",
    });
    expect(joined.detail).toContain("Member 0418");
    const plain = only(
      momentsForMembershipJoined({
        membershipId: DIVISION,
        occurredAt: at,
        organization: { id: club.id, name: club.name },
      }),
    );
    expect(plain.detail).toBe("You are a member.");
    expect(plain.tone).toBeUndefined();
  });

  it("keeps the team reveal as a kind with a quiet share", () => {
    expect(
      only(
        momentsForTeamMade({ teamId: DIVISION, team: "Black", occurredAt: at }),
      ),
    ).toMatchObject({ kind: "team-made", share: "quiet" });
  });
});

describe("moments: everyday and staff", () => {
  it("puffs for everyday kinds and never offers a share card", () => {
    for (const kind of [
      "checked-in",
      "booking-confirmed",
      "credits-added",
      "team-complete",
      "pick-won",
      "first-film",
    ] as const) {
      const moment = only(
        momentsForEveryday({ kind, id: "x1", title: "Done", occurredAt: at }),
      );
      expect(moment).toMatchObject({ kind, size: "puff", share: "none" });
      expect(momentsShareable(moment)).toBe(false);
    }
  });

  it("puffs for staff kinds; a player's milestone is a note", () => {
    for (const kind of [
      "session-filled",
      "first-paid-booking",
      "event-published",
      "tournament-finished",
    ] as const) {
      expect(
        only(
          momentsForStaff({ kind, id: "x1", title: "Done", occurredAt: at }),
        ),
      ).toMatchObject({ kind, size: "puff", share: "none" });
    }
    expect(
      only(
        momentsForStaff({
          kind: "player-rating-milestone",
          id: PERSON,
          title: "Theo reached 4.0",
          occurredAt: at,
        }),
      ),
    ).toMatchObject({ size: "none", share: "none" });
  });

  it("never makes a moment of a payment, refund, cancellation or failure", () => {
    for (const kind of [
      "payment",
      "refund",
      "cancellation",
      "failure",
    ] as const) {
      expect(momentsForTransaction({ kind })).toBeNull();
    }
  });

  it("has a size and a share for every kind", () => {
    for (const kind of momentsKinds) {
      expect(momentsBase(kind).size).toBeTruthy();
      expect(momentsBase(kind).share).toBeTruthy();
    }
  });
});

describe("moments: pending is once only", () => {
  const now = new Date(at);
  const ago = (days: number) =>
    new Date(now.getTime() - days * 86_400_000).toISOString();
  const win = (n: number, occurredAt: string) =>
    only(
      momentsForMatch(
        match({
          matchId: `30000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`,
          occurredAt,
        }),
      ),
    );

  it("returns unseen moments, newest first, at most five", () => {
    const moments = [3, 1, 6, 2, 5, 4, 7].map((n) => win(n, ago(n)));
    const pending = momentsSelectPending(moments, { seen: new Set(), now });
    expect(pending).toHaveLength(5);
    expect(pending.map((item) => item.occurredAt)).toEqual(
      [1, 2, 3, 4, 5].map(ago),
    );
  });

  it("never shows a seen moment again", () => {
    const moments = [1, 2, 3].map((n) => win(n, ago(n)));
    const seen = new Set([moments[0]!.key]);
    const pending = momentsSelectPending(moments, { seen, now });
    expect(pending.map((item) => item.key)).toEqual([
      moments[1]!.key,
      moments[2]!.key,
    ]);
    const all = new Set(moments.map((item) => item.key));
    expect(momentsSelectPending(moments, { seen: all, now })).toEqual([]);
  });

  it("drops outcomes older than 14 days and anything in the future", () => {
    const moments = [win(1, ago(13.9)), win(2, ago(14.1)), win(3, ago(-1))];
    expect(
      momentsSelectPending(moments, { seen: new Set(), now }).map(
        (item) => item.key,
      ),
    ).toEqual([moments[0]!.key]);
  });

  it("can be asked about one thing", () => {
    const moments = [1, 2].map((n) => win(n, ago(n)));
    expect(
      momentsSelectPending(moments, {
        seen: new Set(),
        now,
        subject: moments[1]!.subject,
      }),
    ).toEqual([moments[1]]);
  });

  it("lets a first match stand in for that match's own moment", () => {
    const won = win(1, ago(1));
    const first = only(
      momentsForFirstMatch({
        matchId: won.subject.id,
        confirmed: true,
        won: true,
        occurredAt: won.occurredAt,
      }),
    );
    const other = win(2, ago(2));
    expect(
      momentsDedupe([won, first, other, other]).map((item) => item.key),
    ).toEqual([first.key, other.key]);
  });
});

describe("moments: helpers", () => {
  it("makes a two-letter mark from a club's name", () => {
    expect(momentsMonogram("South Bay Volleyball Club")).toBe("SB");
    expect(momentsMonogram("Duna")).toBe("DU");
    expect(momentsMonogram("  ")).toBe("");
  });
});
