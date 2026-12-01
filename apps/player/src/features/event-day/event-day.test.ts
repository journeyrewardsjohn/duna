import { describe, expect, it } from "vitest";
import {
  DAY_CACHE_MAX_AGE_MS,
  dayCacheKey,
  loadDayCache,
  parseDayCache,
  saveDayCache,
  showingAsOf,
  type KeyValueStore,
} from "./day-cache";
import {
  bracketView,
  courtChangeText,
  courtNumber,
  COURT_CHANGE_NOTICE_MS,
  dayAnswer,
  dayRows,
  detectCourtChange,
  eventDayView,
  matchesAhead,
  nextView,
  ordinal,
  poolView,
  resultText,
  upText,
  voiceOf,
} from "./day-model";
import { kobLine, kobViews } from "./kob-model";
import { parseSubject, subjectKey } from "./PlayerDay.subject";
import {
  previewLiveDay,
  previewSearch,
  previewSubjectDay,
} from "./preview-event-day";
import { liveEventReach, liveEventTarget, runsToday } from "./reach-model";

const NOW = Date.parse("2026-11-30T18:32:00.000Z");
const you = voiceOf("Mara Lewis", true);

function memoryStore(): KeyValueStore & { readonly data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: async (key) => data.get(key) ?? null,
    setItem: async (key, value) => void data.set(key, value),
    removeItem: async (key) => void data.delete(key),
  };
}

describe("the day model, from the API's answer", () => {
  const { day, snapshot } = previewLiveDay("normal", NOW);

  it("answers first: the court, the time, the opponent", () => {
    const answer = dayAnswer(day, you);
    expect(answer).toMatchObject({
      kind: "court",
      court: 7,
      courtName: "Court 7",
      opponent: "Haas / Brandt",
      state: "next",
      round: "Pool B",
    });
    expect(answer.kind === "court" && answer.time).toMatch(
      /^\d{1,2}:\d{2} [AP]M$/,
    );
  });

  it("says how soon from the matches still to play on that court", () => {
    const ahead = matchesAhead(snapshot, day.next!);
    expect(ahead).toBe(1);
    expect(upText(day.next!, ahead, you)).toBe(
      "You're up after the match on court now",
    );
    expect(upText(day.next!, 2, you)).toBe("You're up in 2 matches");
    expect(upText(day.next!, 0, you)).toBe("You're up next on this court");
    // Unknown is said as nothing, never guessed.
    expect(upText(day.next!, undefined, you)).toBeNull();
    expect(matchesAhead(undefined, day.next!)).toBeUndefined();
  });

  it("speaks about a junior by first name for a guardian", () => {
    const junior = voiceOf("Juno R.", false);
    expect(upText(day.next!, 2, junior)).toBe("Juno is up in 2 matches");
    expect(upText({ ...day.next!, state: "called" }, 0, junior)).toBe(
      "Juno has been called to the court.",
    );
    const next = nextView(
      previewLiveDay("bracket", NOW).day.entries[0]!.path,
      "UTC",
      junior,
      "11:30 AM",
    );
    expect(next?.branches[0]?.condition).toBe("If Juno wins at 11:30 AM");
  });

  it("puts the day in playing order with each match's state in words", () => {
    const rows = dayRows(day);
    expect(rows.map((row) => row.state)).toEqual(["done", "done", "now"]);
    expect(rows[0]).toMatchObject({
      title: "Ortega / Lim",
      detail: "Court 5, Pool B",
      status: { tone: "ok", text: "Won 21, 17" },
    });
    expect(rows[1]?.status).toEqual({ tone: "neutral", text: "Lost 19, 21" });
    expect(rows[2]?.status.text).toBe("Up next");
  });

  it("reads a finished score from either side", () => {
    const match = day.entries[0]!.matches[1]!;
    expect(resultText(match, "pv-team-1")).toEqual({
      text: "Lost 19, 21",
      won: false,
    });
    expect(resultText(match, "pv-team-4")).toEqual({
      text: "Won 21, 19",
      won: true,
    });
    expect(
      resultText(
        {
          ...match,
          score: {
            sets: [
              [21, 17],
              [18, 21],
              [15, 12],
            ],
            winnerTeamId: "pv-team-4",
          },
        },
        "pv-team-4",
      )?.text,
    ).toBe("Won 21-17, 18-21, 15-12");
  });

  it("says what the format fixes next, with no odds", () => {
    const next = nextView(day.entries[0]!.path, "UTC", you);
    expect(next?.summary).toBe(
      "2nd in Pool B now. Best 1st, worst 3rd. It depends on the other results.",
    );
    expect(next?.branches.map((branch) => branch.condition)).toEqual([
      "If you finish 1st",
      "If you finish 2nd",
      "If you finish 3rd",
    ]);
    expect(next?.branches[0]).toMatchObject({
      outcome: "Semi-final 1",
      lead: true,
    });
    expect(next?.branches[0]?.detail).toContain("against 2nd in Pool A");
    expect(next?.branches[0]?.then).toBe(
      "Win that: championship. Lose: 3rd place, shared.",
    );
    expect(next?.branches[2]?.outcome).toBe("Out, 3rd in Pool B");
    const words = JSON.stringify(next);
    expect(words).not.toMatch(/likely|chance|odds|%|probab/i);
  });

  it("builds the pool with the viewer's team followed and who advances", () => {
    const pool = poolView(snapshot.divisions[0], "B", "pv-team-1");
    expect(pool?.advance).toBe(2);
    expect(pool?.rows.find((row) => row.followed)?.team).toBe(
      "Mara Lewis / Theo Park",
    );
    expect(pool?.rows[1]).toMatchObject({ wins: 1, losses: 1, diff: 2 });
  });

  it("shows the bracket as my path plus one round at a time", () => {
    const playoffs = previewLiveDay("bracket", NOW);
    const bracket = bracketView(
      playoffs.snapshot.divisions[0],
      new Set(["pv-team-1"]),
      "UTC",
    );
    expect(bracket?.rounds.map((round) => round.name)).toEqual([
      "Semifinals",
      "Final",
    ]);
    expect(bracket?.path.map((match) => match.id)).toEqual(["pv-s2"]);
    expect(bracket?.rounds[0]?.matches[0]).toMatchObject({
      status: "live",
      note: "Set 1",
    });
    expect(bracket?.rounds[1]?.matches[0]?.status).toBe("tbd");
    // Pool matches are not bracket rounds.
    expect(
      bracket?.rounds.flatMap((round) => round.matches).map((m) => m.id),
    ).toEqual(["pv-s1", "pv-s2", "pv-f"]);
  });

  it("assembles the screen; someone not entered gets the event without an answer", () => {
    const view = eventDayView({ day, snapshot, self: true });
    expect(view?.line).toBe("Sunset Open: Qualifier, Pool B");
    expect(view?.courts).toMatchObject({ mine: 7, live: [2, 4, 7] });
    expect(view?.courts?.courts).toHaveLength(8);
    const watching = eventDayView({ snapshot, self: true });
    expect(watching?.answer).toEqual({ kind: "watching" });
    expect(watching?.rows).toEqual([]);
    expect(watching?.entries[0]?.bracket?.rounds.length).toBeGreaterThan(0);
    expect(eventDayView({ self: true })).toBeNull();
  });

  it("names courts and places", () => {
    expect(courtNumber("Court 12")).toBe(12);
    expect(courtNumber("Centre Court")).toBe("Centre Court");
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual([
      "1st",
      "2nd",
      "3rd",
      "4th",
      "11th",
      "12th",
      "13th",
      "21st",
      "22nd",
    ]);
  });
});

describe("court-change detection", () => {
  const before = previewLiveDay("changed", NOW).day.next!;
  const after = previewLiveDay("changed", NOW, true).day.next!;

  it("sees the next match's court move while the screen is open", () => {
    const change = detectCourtChange(before, after, NOW);
    expect(change).toEqual({
      matchId: before.id,
      from: "Court 7",
      to: "Court 5",
      fresh: true,
    });
    expect(courtChangeText(change!)).toBe("Court changed: 7 to 5");
  });

  it("says nothing when the court is the same or the next match is another", () => {
    expect(detectCourtChange(before, before, NOW)).toBeNull();
    expect(
      detectCourtChange(before, { ...after, id: "another" }, NOW),
    ).toBeNull();
    expect(detectCourtChange(before, undefined, NOW)).toBeNull();
  });

  it("on opening, says a move the API reports from the last few minutes only", () => {
    expect(detectCourtChange(undefined, after, NOW)).toMatchObject({
      from: "Court 7",
      to: "Court 5",
      fresh: false,
    });
    expect(
      detectCourtChange(undefined, after, NOW + COURT_CHANGE_NOTICE_MS + 1),
    ).toBeNull();
    expect(detectCourtChange(undefined, before, NOW)).toBeNull();
  });
});

describe("the saved day (offline)", () => {
  const { day, snapshot } = previewLiveDay("normal", NOW);

  it("saves under the event's id and its link name, and reads back either", async () => {
    const store = memoryStore();
    await saveDayCache(store, { day, snapshot, now: new Date(NOW) });
    expect([...store.data.keys()].sort()).toEqual(
      [dayCacheKey(day.event.id), dayCacheKey(day.event.slug)].sort(),
    );
    const bySlug = await loadDayCache(store, day.event.slug, undefined, NOW);
    const byId = await loadDayCache(store, day.event.id, undefined, NOW);
    expect(bySlug?.day?.next?.court?.name).toBe("Court 7");
    expect(byId?.savedAt).toBe(new Date(NOW).toISOString());
  });

  it("keeps a junior's day apart from the guardian's own", async () => {
    const store = memoryStore();
    await saveDayCache(store, {
      day,
      personId: "junior-1",
      now: new Date(NOW),
    });
    expect(
      await loadDayCache(store, day.event.slug, undefined, NOW),
    ).toBeNull();
    expect(
      await loadDayCache(store, day.event.slug, "junior-1", NOW),
    ).not.toBeNull();
  });

  it('says when the answer was last good: "Showing 10:32 AM"', () => {
    const envelope = parseDayCache(
      JSON.stringify({
        v: 1,
        savedAt: "2026-11-30T18:32:00.000Z",
        day: {
          ...day,
          event: { ...day.event, timezone: "America/Los_Angeles" },
        },
      }),
      NOW,
    );
    expect(showingAsOf(envelope!)).toBe("10:32 AM");
  });

  it("drops what is unreadable, from another version, or too old", async () => {
    expect(parseDayCache(null, NOW)).toBeNull();
    expect(parseDayCache("{not json", NOW)).toBeNull();
    expect(
      parseDayCache(JSON.stringify({ v: 0, savedAt: "x", day }), NOW),
    ).toBeNull();
    expect(
      parseDayCache(
        JSON.stringify({ v: 1, savedAt: new Date(NOW).toISOString() }),
        NOW,
      ),
    ).toBeNull();
    const store = memoryStore();
    await saveDayCache(store, { day, now: new Date(NOW) });
    expect(
      await loadDayCache(
        store,
        day.event.slug,
        undefined,
        NOW + DAY_CACHE_MAX_AGE_MS + 1,
      ),
    ).toBeNull();
    // The stale entry is removed, not left to be read again.
    expect(store.data.has(dayCacheKey(day.event.slug))).toBe(false);
  });
});

describe("reach: an event today or live", () => {
  const booking = {
    id: "b1",
    sessionId: "s1",
    sessionSlug: "golden-hour-open",
    title: "Golden Hour Open",
    kind: "tournament" as const,
    startsAt: "2026-11-30T16:00:00.000Z",
    endsAt: "2026-12-01T02:00:00.000Z",
    venueName: "The Strand",
    venueTimezone: "America/Los_Angeles",
    status: "confirmed" as const,
    amount: { amountMinor: 0, currency: "USD" },
    participantNames: [],
  };

  it("finds the tournament the person is entered in today", () => {
    const reach = liveEventReach({
      bookings: [booking as never],
      events: [],
      playerId: "me",
      nowMs: NOW,
    });
    expect(reach).toMatchObject({
      target: "golden-hour-open",
      title: "Golden Hour Open",
      live: false,
    });
    expect(reach?.personId).toBeUndefined();
  });

  it("ignores other days, other kinds and the waiting list", () => {
    const none = (override: object, nowMs = NOW) =>
      liveEventReach({
        bookings: [{ ...booking, ...override } as never],
        events: [],
        playerId: "me",
        nowMs,
      });
    expect(none({}, NOW + 3 * 86_400_000)).toBeNull();
    expect(none({ kind: "clinic" })).toBeNull();
    expect(none({ status: "waitlisted" })).toBeNull();
    expect(none({ sessionId: undefined, sessionSlug: undefined })).toBeNull();
  });

  it("a live event counts whatever the clock says, and comes first", () => {
    const reach = liveEventReach({
      bookings: [
        booking as never,
        {
          ...booking,
          id: "b2",
          sessionId: "s2",
          sessionSlug: "night-league",
          title: "Night League",
          startsAt: "2026-11-20T16:00:00.000Z",
          endsAt: "2026-11-20T20:00:00.000Z",
        } as never,
      ],
      events: [{ id: "s2", slug: "night-league", live: true } as never],
      playerId: "me",
      nowMs: NOW,
    });
    expect(reach).toMatchObject({ target: "night-league", live: true });
  });

  it("opens a junior's day for the guardian who entered them", () => {
    const reach = liveEventReach({
      bookings: [
        {
          ...booking,
          participants: [
            {
              id: "p1",
              personId: "junior-1",
              displayName: "Juno Reyes",
              status: "confirmed",
            },
          ],
        } as never,
      ],
      events: [],
      playerId: "me",
      nowMs: NOW,
    });
    expect(reach).toMatchObject({
      personId: "junior-1",
      personName: "Juno Reyes",
    });
  });

  it("knows a day in the event's own timezone", () => {
    // 05:00 UTC on 1 December is still 30 November in Los Angeles.
    expect(
      runsToday(
        booking.startsAt,
        "2026-11-30T23:00:00.000Z",
        Date.parse("2026-12-01T05:00:00.000Z"),
        "America/Los_Angeles",
      ),
    ).toBe(true);
    expect(
      runsToday(
        booking.startsAt,
        "2026-11-30T23:00:00.000Z",
        Date.parse("2026-12-01T09:00:00.000Z"),
        "America/Los_Angeles",
      ),
    ).toBe(false);
  });

  it("a live event in Find's results opens by its link name", () => {
    expect(
      liveEventTarget({
        live: true,
        title: "Golden Hour Open",
        item: { kind: "tournament", href: "/events/golden-hour-open" },
      }),
    ).toEqual({ target: "golden-hour-open", title: "Golden Hour Open" });
    expect(
      liveEventTarget({
        live: false,
        title: "x",
        item: { kind: "tournament", href: "/events/x" },
      }),
    ).toBeNull();
    expect(
      liveEventTarget({
        live: true,
        title: "x",
        item: { kind: "clinic", href: "/events/x" },
      }),
    ).toBeNull();
  });
});

describe("find a player (preview data) and subjects", () => {
  it("matches the start of a first name, a last name or a team", () => {
    const names = (query: string) =>
      previewSearch(query, NOW).map((result) => result.name);
    expect(names("ma")).toEqual(["Mara Lewis", "Mara Lewis / Theo Park"]);
    expect(names("park")).toEqual(["Theo Park"]);
    expect(names("haas")).toEqual(["Haas / Brandt"]);
    expect(names("m")).toEqual([]);
  });

  it("each result carries the team, the status and the court", () => {
    const [mara] = previewSearch("mara", NOW);
    expect(mara).toMatchObject({
      kind: "player",
      team: { name: "Mara Lewis / Theo Park" },
      status: { kind: "next", court: { name: "Court 7" } },
    });
    const [haas] = previewSearch("haas", NOW);
    expect(haas?.status).toMatchObject({
      kind: "live",
      court: { name: "Court 7" },
    });
  });

  it("carries a subject through a route and back", () => {
    const player = { kind: "player", playerKey: "pk_a:b" } as const;
    expect(parseSubject(subjectKey(player))).toEqual(player);
    expect(parseSubject("team:t1")).toEqual({ kind: "team", teamId: "t1" });
    expect(parseSubject("other:1")).toBeNull();
    expect(parseSubject(undefined)).toBeNull();
    expect(
      previewSubjectDay({ kind: "player", playerKey: "pv-pv-team-1-1" }, NOW)
        .person.name,
    ).toBe("Theo Park");
  });
});

describe("King / Queen of the Beach standing", () => {
  const competition = {
    myNextMatch: {
      id: "h3",
      label: "Heat 3",
      courtName: "Court 2",
      scheduledAt: "2026-11-30T19:20:00.000Z",
      heat: { participants: [] },
    },
    divisions: [
      {
        id: "d1",
        name: "Queen of the Beach",
        matches: [{ id: "h3" }],
        kobStandings: [
          { name: "Round 1", complete: true, players: [] },
          {
            name: "Round 2",
            complete: false,
            players: [
              {
                personId: "p2",
                name: "Noa Williams",
                rank: 1,
                wins: 6,
                points: 48,
              },
              {
                personId: "me",
                name: "Mara Lewis",
                rank: 2,
                wins: 5,
                points: 41,
              },
            ],
          },
        ],
      },
      { id: "d2", name: "Open", matches: [] },
    ],
  } as never;

  it("gives the rotation, points, rank and next heat with its court", () => {
    const [view] = kobViews(competition, "me", "UTC");
    expect(view).toMatchObject({
      division: "Queen of the Beach",
      rotation: "Round 2",
      complete: false,
      mine: { rank: 2, points: 41, wins: 5, of: 2 },
      nextHeat: "Heat 3, Court 2, 7:20 PM",
    });
    expect(view!.rows.map((row) => row.me)).toEqual([false, true]);
    expect(kobLine(view!.mine!)).toBe("2nd of 2, 41 points, 5 wins");
  });

  it("is absent for divisions without individual points, and without a read", () => {
    expect(kobViews(competition, "me", "UTC")).toHaveLength(1);
    expect(kobViews(undefined, "me", "UTC")).toEqual([]);
    expect(kobViews(competition, "someone", "UTC")[0]?.mine).toBeUndefined();
  });
});
