import {
  foldScore,
  standardBeachFormat,
  type ScoreEvent,
} from "@duna/league-engine";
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
  previewResultPreview,
  previewStaffSearch,
} from "./preview-desk";
import { previewWords } from "./result-words";
import {
  acknowledge,
  enqueue,
  keepMine,
  nextBatch,
  pointEndsMatch,
  queueFromServer,
  reconcile,
  summarize,
  summaryText,
  type ScoreQueue,
  type ServerLog,
} from "./score-queue";
import { canCallPlayer, staffFacts, staffStatus } from "./find-player-model";
import { seedEvents } from "./seed-events";

const NOW = Date.parse("2026-11-30T18:32:00.000Z");

const rally = (id: string, winner: "A" | "B"): ScoreEvent => ({
  id,
  type: "rally-won",
  winner,
  occurredAt: "2026-11-30T18:00:00.000Z",
});
const server = (
  events: readonly ScoreEvent[],
  deviceId = "this",
): ServerLog => ({
  deviceId,
  events,
  nextSequence: events.length + 1,
  nextMonotonicCounter: events.length + 1,
});
const start: ScoreEvent = {
  id: "start",
  type: "match-started",
  initialServer: "A",
  occurredAt: "2026-11-30T18:00:00.000Z",
};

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
      detail: "Open Semi-final 1, set 2",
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
    expect(rows[7]?.chip).toEqual({ tone: "warn", text: "Delayed" });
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

describe("the score queue: ordering", () => {
  it("entries take consecutive sequences and are sent oldest first", () => {
    let queue = queueFromServer(server([start]));
    for (const [index, side] of (["A", "B", "A"] as const).entries())
      queue = enqueue(queue, rally(`r${index}`, side));
    expect(queue.pending.map((entry) => entry.sequence)).toEqual([2, 3, 4]);
    expect(queue.pending.map((entry) => entry.monotonicCounter)).toEqual([
      2, 3, 4,
    ]);
    const shuffled: ScoreQueue = {
      ...queue,
      pending: [queue.pending[2]!, queue.pending[0]!, queue.pending[1]!],
    };
    expect(nextBatch(shuffled).map((entry) => entry.event.id)).toEqual([
      "r0",
      "r1",
      "r2",
    ]);
    expect(nextBatch(queue, 2).map((entry) => entry.sequence)).toEqual([2, 3]);
  });

  it("an accepted batch leaves later entries waiting, still in order", () => {
    let queue = queueFromServer(server([start]));
    queue = enqueue(queue, rally("r0", "A"));
    queue = enqueue(queue, rally("r1", "B"));
    // The server took r0 while r1 and a new point were made.
    queue = enqueue(queue, rally("r2", "A"));
    const after = acknowledge(queue, server([start, rally("r0", "A")]));
    expect(after.pending.map((entry) => entry.event.id)).toEqual(["r1", "r2"]);
    expect(after.events.map((event) => event.id)).toEqual([
      "start",
      "r0",
      "r1",
      "r2",
    ]);
    expect(after.nextSequence).toBe(5);
    const done = acknowledge(
      after,
      server([start, rally("r0", "A"), rally("r1", "B"), rally("r2", "A")]),
    );
    expect(done.pending).toEqual([]);
    expect(done.nextSequence).toBe(5);
  });
});

describe("the score queue: the conflict rule", () => {
  const base = [start, rally("s1", "A"), rally("s2", "B")];
  const offline = (): ScoreQueue => {
    let queue = queueFromServer(server(base));
    queue = enqueue(queue, rally("m1", "A"));
    return enqueue(queue, rally("m2", "A"));
  };

  it("nothing saved and this device scoring: clean", () => {
    expect(reconcile(null, server(base), "this").kind).toBe("clean");
  });

  it("waiting entries that continue the server's log are resumed, in order", () => {
    const outcome = reconcile(offline(), server(base), "this");
    expect(outcome.kind).toBe("resume");
    expect(
      outcome.kind === "resume" &&
        outcome.queue.pending.map((entry) => entry.sequence),
    ).toEqual([4, 5]);
  });

  it("another device scoring: its score stands and this phone's cannot be forced", () => {
    const outcome = reconcile(offline(), server(base, "other"), "this");
    expect(outcome).toMatchObject({
      kind: "conflict",
      reason: "other-device",
      canKeepMine: false,
    });
    expect(reconcile(null, server(base, "other"), "this")).toMatchObject({
      kind: "conflict",
      reason: "other-device",
    });
  });

  it("the server moved on without these entries: a person chooses", () => {
    const theirs = server([...base, rally("t1", "B")]);
    const outcome = reconcile(offline(), theirs, "this");
    expect(outcome).toMatchObject({
      kind: "conflict",
      reason: "moved-on",
      canKeepMine: true,
    });
    if (outcome.kind !== "conflict") throw new Error("expected a conflict");
    expect(
      summaryText(summarize(outcome.mine.events, standardBeachFormat)),
    ).toBe("3-1");
    expect(
      summaryText(summarize(outcome.theirs.events, standardBeachFormat)),
    ).toBe("1-2");
  });

  it("\"keep this phone's score\" takes back what was sent since and ends on this phone's score", () => {
    const theirs = server([...base, rally("t1", "B"), rally("t2", "B")]);
    const outcome = reconcile(offline(), theirs, "this");
    if (outcome.kind !== "conflict") throw new Error("expected a conflict");
    let ids = 0;
    const kept = keepMine(outcome.mine, theirs, {
      id: () => `new-${(ids += 1)}`,
      now: () => "2026-11-30T18:30:00.000Z",
    });
    // Two undos (one per point sent since), then this phone's two points.
    expect(kept.pending.map((entry) => entry.event.type)).toEqual([
      "undo",
      "undo",
      "rally-won",
      "rally-won",
    ]);
    expect(kept.pending.map((entry) => entry.sequence)).toEqual([6, 7, 8, 9]);
    const folded = foldScore(kept.events, standardBeachFormat);
    expect([folded.sets[0]?.a, folded.sets[0]?.b]).toEqual([3, 1]);
  });

  it("cannot keep this phone's score when the server's log no longer begins with it", () => {
    const rewritten = server([start, rally("x1", "B"), rally("x2", "B")]);
    expect(reconcile(offline(), rewritten, "this")).toMatchObject({
      kind: "conflict",
      reason: "moved-on",
      canKeepMine: false,
    });
  });
});

describe("the score sheet's score", () => {
  it("folds a log into sets, the set in play and who won", () => {
    const events = seedEvents([
      [21, 17],
      [18, 17],
    ]);
    const summary = summarize(events, standardBeachFormat);
    expect(summary).toMatchObject({
      setsWon: [1, 0],
      current: [18, 17],
      setNumber: 2,
      complete: false,
    });
    expect(summaryText(summary)).toBe("21-17, 18-17");
  });

  it("knows the point that ends the match, so it can ask first", () => {
    const events = seedEvents([
      [21, 17],
      [20, 17],
    ]);
    expect(pointEndsMatch(events, standardBeachFormat, "A")).toBe(true);
    expect(pointEndsMatch(events, standardBeachFormat, "B")).toBe(false);
    expect(
      pointEndsMatch(seedEvents([[20, 17]]), standardBeachFormat, "A"),
    ).toBe(false);
  });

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
