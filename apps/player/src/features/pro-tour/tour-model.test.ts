import { describe, expect, it } from "vitest";
import {
  PREVIEW_TOUR_DELAYED_SLUG,
  PREVIEW_TOUR_SLUG,
  previewTourEvent,
  previewTourMarkets,
  previewWalletPicks,
} from "./preview-pro-tour";
import {
  TOUR_STALE_LIVE_MS,
  defaultDay,
  knownTeam,
  onCourtNow,
  orderOfPlay,
  searchTour,
  tourBracket,
  tourField,
  tourFreshness,
  tourMatchView,
  tourPath,
  tourPools,
  tourResults,
  tourTabs,
} from "./tour-model";

const NOW = Date.parse("2026-12-05T20:00:00.000Z");
const event = previewTourEvent(NOW, PREVIEW_TOUR_SLUG);
const delayed = previewTourEvent(NOW, PREVIEW_TOUR_DELAYED_SLUG);
const semi1 = event.matches.find((match) => match.status === "live")!;
const semi2 = event.matches.find(
  (match) => match.roundLabel === "Semifinal" && match.status === "scheduled",
)!;
const final = event.matches.find((match) => match.roundLabel === "Final")!;

describe("how old the tour's results are", () => {
  it("says minutes while the feed is fresh", () => {
    const fresh = tourFreshness(event, NOW);
    expect(fresh.stale).toBe(false);
    expect(fresh.updated).toBe("Updated 2 min ago");
    expect(fresh.text).toContain("the tour's published results");
    expect(fresh.text).toContain("not an official broadcast");
    expect(
      tourFreshness(
        { live: true, lastSyncedAt: new Date(NOW).toISOString() },
        NOW,
      ).updated,
    ).toBe("Updated just now");
  });

  it("says plainly when a live event's results stopped arriving", () => {
    const stale = tourFreshness(delayed, NOW);
    expect(stale.stale).toBe(true);
    expect(stale.missing).toBe(false);
    expect(stale.updated).toMatch(/^Last updated \d{1,2}:\d{2}\s?[AP]M$/);
    expect(stale.text).toContain("have not reached Duna since");
    expect(stale.text).toContain("may be behind");
  });

  it("is stale exactly past the limit, and only for a live event", () => {
    const at = new Date(NOW - TOUR_STALE_LIVE_MS - 1).toISOString();
    expect(tourFreshness({ live: true, lastSyncedAt: at }, NOW).stale).toBe(
      true,
    );
    expect(tourFreshness({ live: false, lastSyncedAt: at }, NOW).stale).toBe(
      false,
    );
    const edge = new Date(NOW - TOUR_STALE_LIVE_MS).toISOString();
    expect(tourFreshness({ live: true, lastSyncedAt: edge }, NOW).stale).toBe(
      false,
    );
  });

  it("says so when there is no update time at all", () => {
    for (const lastSyncedAt of [undefined, "not a date"]) {
      const missing = tourFreshness({ live: true, lastSyncedAt }, NOW);
      expect(missing.stale).toBe(true);
      expect(missing.missing).toBe(true);
      expect(missing.text).toContain("no update time");
    }
  });
});

describe("a match", () => {
  it("shows the score by set and who is ahead, without calling a set early", () => {
    const view = tourMatchView(semi1);
    expect(view.title).toBe("Ortega / Lim v Haas / Brandt");
    expect(view.line).toBe("Semifinal · Stadium court");
    expect(view.status).toEqual({ tone: "live", text: "Live" });
    expect(view.sides[0].sets).toEqual([21, 18]);
    expect(view.sides[1].sets).toEqual([17, 16]);
    // The second set is in play: one set won, not two.
    expect(view.sides[0].setsWon).toBe(1);
    expect(view.sides[0].won).toBe(false);
    expect(view.sentence).toContain("21 to 17, 18 to 16");
  });

  it("stops saying Live when the feed is stale", () => {
    expect(tourMatchView(semi1, { stale: true }).status).toEqual({
      tone: "warn",
      text: "Results delayed",
    });
    expect(onCourtNow(event, false).map((match) => match.id)).toEqual([
      semi1.id,
    ]);
    expect(onCourtNow(event, true)).toEqual([]);
  });

  it("shows no score for a match that has none (no 0-0)", () => {
    const view = tourMatchView(semi2, { timezone: "UTC" });
    expect(view.sides[0].sets).toEqual([]);
    expect(view.sides[0].setsWon).toBeUndefined();
    expect(view.status).toEqual({ tone: "neutral", text: "9:10 PM" });
    expect(view.day).toBe("Sat, Dec 5");
  });

  it("marks the winner of a finished match", () => {
    const quarter = event.matches.find(
      (match) => match.roundLabel === "Quarterfinal",
    )!;
    const view = tourMatchView(quarter);
    expect(view.status).toEqual({ tone: "ok", text: "Final" });
    expect(view.sides[0].won).toBe(true);
    expect(view.sides[0].setsWon).toBe(2);
    expect(view.sentence).toContain("Ortega / Lim won");
  });

  it("says when the tour gave no time", () => {
    const untimed = { ...semi2, scheduledAt: undefined };
    expect(tourMatchView(untimed).status.text).toBe("Time to be announced");
  });

  it("knows a team from a placeholder", () => {
    expect(knownTeam(semi1.teamA)).toBe(true);
    expect(knownTeam(final.teamA)).toBe(false);
  });
});

describe("the order of play", () => {
  const days = orderOfPlay({ ...event, editorial: { timezone: "UTC" } });

  it("groups matches by day, each in playing order", () => {
    expect(days.map((day) => day.key)).toEqual([
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
    expect(days[1]!.label).toBe("Sat, Dec 5");
    const times = days[1]!.matches.map((match) => match.scheduledAt!);
    expect([...times].sort()).toEqual(times);
  });

  it("opens on today, else the next day of play, else the last", () => {
    expect(defaultDay(days, NOW, "UTC")).toBe("2026-12-05");
    expect(defaultDay(days, NOW - 3 * 86_400_000, "UTC")).toBe("2026-12-04");
    expect(defaultDay(days, NOW + 9 * 86_400_000, "UTC")).toBe("2026-12-06");
    expect(defaultDay([], NOW, "UTC")).toBeUndefined();
  });

  it("puts matches with no time last, under their own heading", () => {
    const untimed = { ...final, scheduledAt: undefined };
    const withUntimed = orderOfPlay({
      matches: [...event.matches.filter((m) => m.id !== final.id), untimed],
      editorial: { timezone: "UTC" },
    });
    expect(withUntimed.at(-1)).toMatchObject({
      key: "unscheduled",
      label: "Time to be announced",
    });
  });

  it("lists results the latest first", () => {
    const results = tourResults(event);
    expect(results).toHaveLength(12);
    expect(results[0]!.roundLabel).toBe("Quarterfinal");
    expect(results.at(-1)!.roundLabel).toBe("Pool A");
  });
});

describe("the draw", () => {
  it("builds the bracket for the Duna Live bracket part", () => {
    const rounds = tourBracket(event, { stale: false, followed: "t-ortega" });
    expect(rounds.map((round) => round.name)).toEqual([
      "Quarterfinals",
      "Semifinals",
      "Final",
    ]);
    const live = rounds[1]!.matches[0]!;
    expect(live.status).toBe("live");
    expect(live.note).toBe("Set 2");
    expect(live.teams[0]).toMatchObject({
      name: "Ortega / Lim",
      score: 1,
      followed: true,
    });
    // A match nobody has reached is "to be decided", with no score.
    expect(rounds[2]!.matches[0]).toMatchObject({
      status: "tbd",
      teams: [{ name: "To be decided" }, { name: "To be decided" }],
    });
    expect(rounds[2]!.matches[0]!.teams[0]!.score).toBeUndefined();
    // A scheduled match carries where and when, and no score.
    expect(rounds[1]!.matches[1]).toMatchObject({ status: "scheduled" });
    expect(rounds[1]!.matches[1]!.teams[0]!.score).toBeUndefined();
  });

  it("carries no live ring when the feed is stale", () => {
    const rounds = tourBracket(delayed, { stale: true });
    expect(rounds[1]!.matches[0]).toMatchObject({
      status: "scheduled",
      note: "Results delayed",
    });
  });

  it("builds pool rows with point difference and marks the followed team", () => {
    const pools = tourPools(event, "t-haas");
    expect(pools.map((pool) => pool.caption)).toEqual(["Pool A", "Pool B"]);
    expect(pools[0]!.progress).toBe("4 of 4 played");
    const ortega = pools[0]!.rows.find((row) => row.id === "t-ortega")!;
    expect(ortega).toMatchObject({ wins: 2, losses: 0, diff: 24 });
    expect(pools[0]!.rows.find((row) => row.id === "t-haas")!.followed).toBe(
      true,
    );
  });
});

describe("a team's path", () => {
  it("lists its matches in order with what is now and next", () => {
    const path = tourPath(event, "t-ortega", false)!;
    expect(path.matches.map((match) => match.roundLabel)).toEqual([
      "Pool A",
      "Pool A",
      "Quarterfinal",
      "Semifinal",
    ]);
    expect(path.live?.id).toBe(semi1.id);
    expect(path.next).toBeUndefined();
    expect(path.record).toBe("3 won, 0 lost");
    expect(path.finish).toBeUndefined();
    expect(path.pool?.caption).toBe("Pool A");
    expect(path.pool?.rows.find((row) => row.followed)?.id).toBe("t-ortega");
  });

  it("has no record before a match is finished, and no live match when stale", () => {
    const fresh = {
      ...event,
      matches: [semi1],
      pools: [],
    };
    const path = tourPath(fresh, "t-ortega", true)!;
    expect(path.record).toBeUndefined();
    expect(path.live).toBeUndefined();
    expect(path.pool).toBeUndefined();
  });

  it("states a final place only when the results fix it", () => {
    const done = {
      ...event,
      podium: { champion: semi1.teamA, runnerUp: semi1.teamB },
    };
    expect(tourPath(done, "t-ortega", false)!.finish).toBe("Champion");
    expect(tourPath(done, "t-haas", false)!.finish).toBe("Runner-up");
    expect(tourPath(done, "t-rivera", false)!.finish).toBeUndefined();
  });

  it("is nothing for a team with no match", () => {
    expect(tourPath(event, "tbd", false)).toBeUndefined();
    expect(tourPath(event, "nobody", false)).toBeUndefined();
  });
});

describe("find a player or a team", () => {
  it("needs two letters", () => {
    expect(searchTour(event, "o", false)).toEqual([]);
    expect(searchTour(event, "  ", false)).toEqual([]);
  });

  it("matches the start of a first name, a last name or a team", () => {
    expect(searchTour(event, "or", false).map((r) => r.label)).toEqual([
      "Ortega / Lim",
    ]);
    // A first name.
    expect(searchTour(event, "dani", false).map((r) => r.key)).toEqual([
      "t-ortega",
    ]);
    // The partner's last name.
    expect(searchTour(event, "LIM", false).map((r) => r.key)).toEqual([
      "t-ortega",
    ]);
    // Not the middle of a name.
    expect(searchTour(event, "tega", false)).toEqual([]);
  });

  it("says where each team is now", () => {
    expect(searchTour(event, "ortega", false)[0]!.status).toEqual({
      tone: "live",
      text: "Playing now, Stadium court",
    });
    expect(searchTour(event, "ortega", true)[0]!.status.tone).toBe("neutral");
    expect(
      searchTour(
        { ...event, editorial: { timezone: "UTC" } },
        "rivera",
        false,
      )[0]!.status.text,
    ).toBe("Sat, Dec 5, 9:10 PM, Court 2");
    expect(searchTour(event, "chen", false)[0]!.status.text).toBe(
      "No match left to play",
    );
  });

  it("finds an entered team that has no match yet, without a path", () => {
    const withEntry = {
      ...event,
      teamEntries: [
        ...event.teamEntries,
        {
          externalTeamId: "x-1",
          label: "Quill / Yarrow",
          players: [{ name: "Pat Quill" }, { name: "Kai Yarrow" }],
        },
      ],
    };
    const [hit] = searchTour(withEntry, "yarrow", false);
    expect(hit).toMatchObject({ label: "Quill / Yarrow" });
    expect(hit!.key).toBeUndefined();
    expect(hit!.status.text).toBe("No match yet");
  });

  it("lists the field by seed, each entry joined to its team in the draw", () => {
    const field = tourField(event);
    expect(field).toHaveLength(8);
    expect(field.map((team) => team.seed)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(field.every((team) => team.key)).toBe(true);
  });
});

describe("an event's tabs", () => {
  it("shows only the tabs with something in them", () => {
    expect(tourTabs(event, { picks: true })).toEqual([
      "today",
      "draw",
      "schedule",
      "teams",
      "picks",
      "about",
    ]);
    expect(
      tourTabs(
        {
          matches: [],
          bracket: [],
          pools: [],
          teamEntries: [],
          liveStandings: [],
        },
        { picks: false },
      ),
    ).toEqual(["today", "about"]);
  });
});

describe("the preview's example", () => {
  it("carries no tour's name and has every pick state", () => {
    expect(event.source).toBe("preview");
    const markets = Object.values(previewTourMarkets(event));
    expect(markets.map((market) => market.status).sort()).toEqual([
      "locked",
      "open",
      "settled",
      "settled",
      "void",
    ]);
    const picks = previewWalletPicks(event, NOW);
    expect(picks.map((pick) => pick.status).sort()).toEqual([
      "lost",
      "open",
      "void",
      "won",
    ]);
  });
});
