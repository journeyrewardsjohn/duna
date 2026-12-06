import { describe, expect, it } from "vitest";
import {
  actionsFor,
  clubEventsToday,
  countChips,
  courtRows,
  deskCounts,
  filterRows,
  minutesBehind,
  proposalLines,
  scorableMatches,
  waitingQueue,
} from "./desk-model";
import {
  previewDesk,
  previewPublishedDesk,
  previewResultPreview,
  previewStaffSearch,
} from "./preview-desk";
import { previewWords } from "./result-words";
import {
  acknowledgeBatch,
  enqueueEntry,
  nextScoreBatch,
  pointOutcome,
  queueFromLog,
  sheetTimeouts,
  shownEvents,
} from "@duna/tideline-core/scorekeeper";
import { standardBeachFormat, type ScoreEvent } from "@duna/league-engine";
import {
  keeperActions,
  keeperConfirm,
  keeperLine,
  keeperView,
  parseSetScore,
  pointLogWords,
} from "./scorekeeper-model";
import { previewScoring, scoreEngine } from "./scoring";
import { canCallPlayer, staffFacts, staffStatus } from "./find-player-model";

const NOW = Date.parse("2026-11-30T18:32:00.000Z");

describe("courts, from the desk", () => {
  const desk = previewDesk("director", NOW);
  const rows = courtRows(desk, NOW);

  it("has one row per court the desk holds, live first by what is on it", () => {
    expect(rows.map((row) => [row.courtLabel, row.kind])).toEqual([
      ["1", "live"],
      ["2", "open"],
      ["3", "next"],
      ["4", "live"],
      ["5", "open"],
      ["6", "open"],
      ["7", "live"],
      ["8", "next"],
    ]);
    expect(rows[0]).toMatchObject({
      title: "Ortega / Lim v Haas / Brandt",
      detail:
        "Open Semi-final 1, set 2 · Mara Lewis keeping score (officiating team)",
      score: "18, 17",
      primary: "score",
    });
  });

  it("offers the ready match to an open court, and calling the teams up next", () => {
    expect(rows[4]).toMatchObject({
      kind: "open",
      primary: "assign",
      needsMe: true,
    });
    expect(rows[4]?.detail).toContain("Mara Lewis / Theo Park v Stone / Reyes");
    expect(rows[1]).toMatchObject({ kind: "open", needsMe: false });
    expect(rows[1]?.primary).toBeUndefined();
    expect(rows[2]).toMatchObject({ kind: "next", primary: "call" });
  });

  it("marks a delayed match and counts what needs the person", () => {
    // The minutes, and the new time in the row's words.
    expect(rows[7]?.chip).toEqual({ tone: "warn", text: "Delayed 10 min" });
    expect(rows[7]?.detail).toMatch(/^Up next, now \d{1,2}:\d{2} [AP]M$/);
    const counts = deskCounts(desk, rows, NOW);
    expect(counts).toMatchObject({ live: 3, delayed: 1, open: 3, next: 2 });
    // Court 3 (call), 5 (assign), 8 (delayed) and one score to rule on.
    expect(counts.needs).toBe(4);
    expect(filterRows(rows, "needs").map((row) => row.courtLabel)).toEqual([
      "3",
      "5",
      "8",
    ]);
    expect(filterRows(rows, "live")).toHaveLength(3);
    expect(filterRows(rows, "open")).toHaveLength(3);
  });

  it("says how far behind the day is from the most overdue match", () => {
    expect(minutesBehind(desk, NOW)).toBe(14);
    expect(countChips(deskCounts(desk, rows, NOW))).toEqual([
      "3 live",
      "1 delayed",
      "14 min behind",
    ]);
    expect(
      countChips({
        ...deskCounts(desk, rows, NOW),
        minutesBehind: 0,
        delayed: 0,
      }),
    ).toEqual(["3 live", "On time"]);
  });

  it("shows who opened a court call once the teams are called", () => {
    const called = previewDesk("director", NOW, new Set(["call:pv-m3"]));
    const row = courtRows(called, NOW)[2]!;
    expect(row.detail).toBe("Called, 1 of 4 opened it");
    expect(row.chip).toEqual({ tone: "ok", text: "Called" });
  });

  it("puts proposals to a person in words, and never to a scorer", () => {
    expect(proposalLines(desk)).toEqual([
      {
        matchId: "pv-m5",
        courtId: "pv-court-5",
        text: "Court 5: Open Pool B, match 6, Mara Lewis / Theo Park v Stone / Reyes",
      },
    ]);
    expect(proposalLines(previewDesk("scorer", NOW))).toEqual([]);
  });
});

describe("roles", () => {
  it("a director may do everything a court's match allows", () => {
    const desk = previewDesk("director", NOW);
    const rows = courtRows(desk, NOW);
    expect(actionsFor(rows[0]!, desk.can)).toEqual([
      "score",
      "result",
      "forfeit",
    ]);
    expect(actionsFor(rows[2]!, desk.can)).toEqual([
      "score",
      "call",
      "move",
      "delay",
      "result",
      "forfeit",
    ]);
    expect(actionsFor(rows[4]!, desk.can)).toEqual(["assign"]);
    expect(actionsFor(rows[1]!, desk.can)).toEqual([]);
  });

  it("a scorer sees only their court, and only the score sheet", () => {
    const desk = previewDesk("scorer", NOW);
    const rows = courtRows(desk, NOW);
    expect(rows.map((row) => row.courtLabel)).toEqual(["1"]);
    expect(actionsFor(rows[0]!, desk.can)).toEqual(["score"]);
    expect(waitingQueue(desk)).toEqual([]);
    expect(deskCounts(desk, rows, NOW).needs).toBe(0);
    expect(scorableMatches(desk).map((match) => match.id)).toEqual(["pv-m1"]);
  });

  it("someone who can only watch gets no actions at all", () => {
    const desk = previewDesk("director", NOW);
    const watch = {
      assignCourts: false,
      recordResults: false,
      callTeams: false,
      delay: false,
      score: false,
    };
    for (const row of courtRows({ ...desk, can: watch }, NOW)) {
      expect(actionsFor(row, watch)).toEqual([]);
      expect(row.primary).toBeUndefined();
    }
    expect(scorableMatches({ ...desk, can: watch })).toEqual([]);
  });

  it("no money field is in anything the day's screens read", () => {
    const keys = new Set<string>();
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) return value.forEach(walk);
      if (value && typeof value === "object")
        for (const [key, inner] of Object.entries(value)) {
          keys.add(key);
          walk(inner);
        }
    };
    walk([
      previewDesk("director", NOW),
      courtRows(previewDesk("director", NOW), NOW),
      previewStaffSearch("ma", previewDesk("director", NOW)),
    ]);
    expect(
      [...keys].filter((key) =>
        /amount|price|fee|paid|minor|currency|money|balance/i.test(key),
      ),
    ).toEqual([]);
  });
});

describe("find a player, for staff", () => {
  const desk = previewDesk("director", NOW, new Set(["call:pv-m3"]));

  it("shows check-in and whether the court call was opened", () => {
    const [ana] = previewStaffSearch("ana", desk);
    expect(ana).toMatchObject({ name: "Ana Lim", status: { kind: "called" } });
    expect(staffStatus(ana!, "UTC")).toEqual({
      tone: "warn",
      text: "Called, Court 3",
    });
    expect(staffFacts(ana!, "UTC")).toMatch(/not opened yet$/);
    expect(
      staffFacts(
        {
          ...ana!,
          checkedInAt: "2026-11-30T17:12:00.000Z",
          call: {
            calledAt: "2026-11-30T18:30:00.000Z",
            openedAt: "2026-11-30T18:31:00.000Z",
          },
        },
        "UTC",
      ),
    ).toBe("Checked in 5:12 PM. Opened the court call 6:31 PM");
  });

  it("offers Call to court only to a role that may call, for a match with a court", () => {
    const [ana] = previewStaffSearch("ana", desk);
    expect(canCallPlayer(ana!, desk)).toBe(true);
    expect(canCallPlayer(ana!, previewDesk("scorer", NOW))).toBe(false);
    expect(canCallPlayer({ ...ana!, status: { kind: "live" } }, desk)).toBe(
      false,
    );
    expect(canCallPlayer({ ...ana!, matchId: undefined }, desk)).toBe(false);
  });
});

describe("reach: the club's event today", () => {
  const session = {
    id: "s1",
    title: "Golden Hour Open",
    kind: "tournament",
    status: "published",
    startsAt: "2026-11-30T16:00:00.000Z",
    endsAt: "2026-12-01T02:00:00.000Z",
    timezone: "America/Los_Angeles",
  };
  it("finds a tournament on today's date or live, live first", () => {
    expect(clubEventsToday([session], NOW)).toEqual([
      { sessionId: "s1", title: "Golden Hour Open", live: false },
    ]);
    expect(
      clubEventsToday(
        [
          session,
          {
            ...session,
            id: "s2",
            status: "live",
            startsAt: "2026-11-01T16:00:00.000Z",
          },
        ],
        NOW,
      ).map((event) => event.sessionId),
    ).toEqual(["s2", "s1"]);
  });
  it("ignores other days, other kinds and finished events", () => {
    expect(clubEventsToday([session], NOW + 3 * 86_400_000)).toEqual([]);
    expect(clubEventsToday([{ ...session, kind: "clinic" }], NOW)).toEqual([]);
    expect(clubEventsToday([{ ...session, status: "cancelled" }], NOW)).toEqual(
      [],
    );
  });
});

describe("the score sheet's result", () => {
  it("says what a result advances, from the preview", () => {
    const desk = previewDesk("director", NOW);
    const words = previewWords(previewResultPreview(desk, "pv-m1", "A"), "UTC");
    expect(words.headline).toBe("Ortega / Lim win Semi-final 1.");
    expect(words.advances).toHaveLength(1);
    expect(words.advances[0]).toMatch(
      /^Championship gets Ortega \/ Lim \(Court 1, /,
    );
    expect(words.blocked).toEqual([]);
    const none = previewWords(previewResultPreview(desk, "pv-m4", "B"), "UTC");
    expect(none.notes).toContain("No later match changes.");
  });
});

describe("scorekeepers on the desk (M-LIVE-2)", () => {
  const desk = previewDesk("director", NOW);
  const rows = courtRows(desk, NOW);
  const court1 = rows.find((row) => row.courtLabel === "1")!;
  const court4 = rows.find((row) => row.courtLabel === "4")!;
  const tz = desk.event.timezone;

  it("says who keeps score on each court and in what capacity", () => {
    expect(court1.detail).toContain(
      "Mara Lewis keeping score (officiating team)",
    );
    // Hidden from event search: the capacity alone.
    expect(court4.detail).toContain("A player in the match keeping score");
    const view = keeperView(court1.match, tz)!;
    expect(view.who).toBe("Mara Lewis");
    expect(view.capacity).toBe("officiating team");
    expect(view.detail).toMatch(/^From the Player app\. Last heard /);
    expect(keeperLine({ ...court1.match!, scorekeeper: undefined }, tz)).toBe(
      "Nobody is keeping score",
    );
  });

  it("gives the club its four actions, and only where they apply", () => {
    expect(keeperActions(court1.match, desk.can)).toEqual([
      "take-over",
      "remove",
      "lock",
      "override",
    ]);
    // Locked already: unlock instead of lock.
    expect(keeperActions(court4.match, desk.can)).toContain("unlock");
    // Staff already keep it: nothing to take over.
    expect(
      keeperActions(
        {
          ...court1.match!,
          scorekeeper: { displayName: "Dana Cole", capacity: "staff" },
        },
        desk.can,
      ),
    ).toEqual(["remove", "lock", "override"]);
    // A finished event: none.
    expect(keeperActions(court1.match, desk.can, "finished")).toEqual([]);
  });

  it("a coach, the front desk and a scorer get none of them", () => {
    const none = {
      assignCourts: false,
      recordResults: false,
      callTeams: false,
      delay: false,
      score: false,
    };
    // Coach: reads the day, changes nothing.
    expect(keeperActions(court1.match, none)).toEqual([]);
    // Front desk: sessions:write without matches:score.
    expect(
      keeperActions(court1.match, {
        ...none,
        assignCourts: true,
        callTeams: true,
        delay: true,
      }),
    ).toEqual([]);
    // Scorer: matches:score only.
    expect(keeperActions(court1.match, { ...none, score: true })).toEqual([]);
    expect(keeperActions(court1.match, previewDesk("scorer", NOW).can)).toEqual(
      [],
    );
  });

  it("each confirmation says what the other person will see", () => {
    const over = keeperConfirm("take-over", court1.match!, tz);
    expect(over.description).toContain(
      'Mara Lewis sees "The club has taken over scoring"',
    );
    expect(over.description).toContain("can only be put aside");
    expect(over.reasonRequired).toBe(false);
    expect(keeperConfirm("remove", court1.match!, tz).description).toContain(
      "Nobody keeps score until someone starts again",
    );
    expect(keeperConfirm("lock", court1.match!, tz).description).toContain(
      "Mara Lewis is removed",
    );
    // Never a name the server did not give.
    expect(keeperConfirm("override", court4.match!, tz).description).toContain(
      "A player in the match keeps their turn",
    );
    for (const action of ["remove", "lock", "unlock", "override"] as const)
      expect(keeperConfirm(action, court1.match!, tz).reasonRequired).toBe(
        true,
      );
  });

  it("reads an override's numbers and the point log", () => {
    expect(parseSetScore("18", "17")).toEqual({ a: 18, b: 17 });
    expect(parseSetScore("", "17")).toBeNull();
    expect(parseSetScore("1x", "2")).toBeNull();
    expect(
      pointLogWords([{ winner: "A" }, { winner: "B" }], {
        a: "Ortega / Lim",
        b: "Haas / Brandt",
      }),
    ).toBe("Last 2 points: Ortega / Lim, Haas / Brandt.");
    expect(pointLogWords([], { a: "A", b: "B" })).toBeNull();
  });

  it("a finished event offers no score sheet and no call to court", () => {
    for (const row of rows) {
      expect(actionsFor(row, desk.can, "confirmed")).toEqual([]);
      const finished = actionsFor(row, desk.can, "finished");
      expect(finished).not.toContain("score");
      expect(finished).not.toContain("call");
    }
  });
});

describe("the score sheet on the shared queue (M-LIVE-2)", () => {
  it("staff keep score with surface pro and their final score stands", async () => {
    const desk = previewDesk("director", NOW);
    const match = courtRows(desk, NOW).find(
      (row) => row.courtLabel === "1",
    )!.match!;
    const { api } = previewScoring("final", match);
    const state = await api.state({ matchId: match.id, deviceId: "d" });
    if (!state.changed) throw new Error("expected the sheet");
    expect(state.you.capacity).toBe("staff");
    expect(pointOutcome(scoreEngine, state.events, state.format, "A")).toBe(
      "match",
    );
    const preview = await api.endMatchPreview({
      matchId: match.id,
      how: { kind: "point", winner: "A" },
    });
    expect(preview.standsAtOnce).toBe(true);
    let queue = enqueueEntry(
      queueFromLog(match.id, state.events, state),
      scoreEngine.point(
        "A",
        "10000000-0000-4000-8000-000000000001",
        new Date(NOW).toISOString(),
      ),
    );
    const batch = nextScoreBatch(
      queue,
      () => "20000000-0000-4000-8000-000000000001",
    )!;
    const answer = await api.recordPoint({
      matchId: match.id,
      deviceId: "d",
      surface: "pro",
      entries: batch.entries,
      idempotencyKey: batch.key,
    });
    queue = acknowledgeBatch(
      batch.queue,
      ["10000000-0000-4000-8000-000000000001"],
      answer,
    );
    expect(answer.ended).toBe(true);
    expect(answer.matchStatus).toBe("decided");
    expect(queue.pending).toHaveLength(0);
  });
});

describe("the desk before the event is live (schedule published)", () => {
  const desk = previewPublishedDesk(previewDesk("director", NOW), NOW);
  const rows = courtRows(desk, NOW);

  it("holds every court's first match with its time and nothing in play", () => {
    expect(desk.event.phase).toBe("upcoming");
    expect(desk.event.schedulePublishedAt).toBeDefined();
    expect(rows.some((row) => row.kind === "live")).toBe(false);
    expect(rows.filter((row) => row.kind === "next").length).toBeGreaterThan(0);
    for (const row of rows)
      if (row.match) {
        expect(row.match.score).toBeUndefined();
        expect(["ready", "waiting"]).toContain(row.match.state);
      }
    expect(desk.needsDecision).toEqual([]);
    expect(scorableMatches(desk)).toEqual(
      scorableMatches(desk).filter((match) => match.state !== "live"),
    );
  });
});

describe("a timeout from Pro's score sheet", () => {
  const START: ScoreEvent = {
    id: "s",
    type: "match-started",
    initialServer: "A",
    occurredAt: new Date(0).toISOString(),
  };
  const at = new Date(NOW).toISOString();

  it("is an engine entry counted for the set and taken back by undo", () => {
    expect(scoreEngine.timeoutsPerSet?.(standardBeachFormat)).toBe(
      standardBeachFormat.timeoutsPerTeamPerSet,
    );
    let queue = queueFromLog<ScoreEvent>("m", [START], {
      nextSequence: 2,
      nextMonotonicCounter: 2,
    });
    queue = enqueueEntry(queue, scoreEngine.point("A", "p1", at));
    queue = enqueueEntry(queue, scoreEngine.timeout!("B", "t1", at));
    expect(queue.pending.map((entry) => entry.event.type)).toEqual([
      "rally-won",
      "timeout",
    ]);
    const folded = scoreEngine.fold(shownEvents(queue), standardBeachFormat);
    expect(
      sheetTimeouts(folded, standardBeachFormat.timeoutsPerTeamPerSet),
    ).toEqual({
      allowed: standardBeachFormat.timeoutsPerTeamPerSet,
      taken: [0, 1],
      left: [
        standardBeachFormat.timeoutsPerTeamPerSet,
        standardBeachFormat.timeoutsPerTeamPerSet - 1,
      ],
    });
    // Undo takes back the timeout (the last entry), not the point before it.
    const undo = scoreEngine.undo(shownEvents(queue), "u1", at);
    expect(undo).toMatchObject({ type: "undo", targetEventId: "t1" });
    queue = enqueueEntry(queue, undo!);
    const after = scoreEngine.fold(shownEvents(queue), standardBeachFormat);
    expect(after.timeouts).toEqual({ A: 0, B: 0 });
    expect(after.sets[0]).toMatchObject({ a: 1, b: 0 });
  });
});
