import { describe, expect, it } from "vitest";
import {
  acknowledgeBatch,
  enqueueEntry,
  nextScoreBatch,
  parseStoredQueue,
  putEntriesAside,
  queueFromLog,
  rebaseQueue,
  sendWords,
  sheetTimeouts,
  shownEvents,
  timeoutAnnouncement,
  timeoutCount,
  timeoutLabel,
  type FoldedScore,
  type ScoreEngine,
  type ScoreSide,
  type ScorekeeperQueue,
} from "./scorekeeper";
import { createMemoryScoring } from "./scorekeeper-memory";

type Event =
  | { id: string; type: "match-started" }
  | { id: string; type: "rally-won"; winner: ScoreSide }
  | { id: string; type: "timeout"; team: ScoreSide }
  | { id: string; type: "undo"; targetEventId: string }
  | { id: string; type: "set-score-recorded" }
  | { id: string; type: "match-forfeited"; winner: ScoreSide };

interface Format {
  readonly target: number;
  readonly timeouts: number;
}

const live = (events: readonly Event[]) => {
  const undone = new Set(
    events.flatMap((event) =>
      event.type === "undo" ? [event.targetEventId] : [],
    ),
  );
  return events.filter(
    (event) => event.type !== "undo" && !undone.has(event.id),
  );
};

/** One set to `target`; a team's timeouts past the allowance are ignored. */
const engine: ScoreEngine<Event, Format> = {
  fold(events, format): FoldedScore {
    const set = { a: 0, b: 0 };
    const timeouts = { A: 0, B: 0 };
    let winner: ScoreSide | undefined;
    for (const event of live(events)) {
      if (winner) break;
      if (event.type === "rally-won") {
        if (event.winner === "A") set.a += 1;
        else set.b += 1;
        if (Math.max(set.a, set.b) >= format.target)
          winner = set.a > set.b ? "A" : "B";
      } else if (event.type === "timeout") {
        if (timeouts[event.team] < format.timeouts) timeouts[event.team] += 1;
      }
    }
    return {
      status: winner ? "complete" : "live",
      sets: [{ ...set, ...(winner ? { winner } : {}) }],
      setIndex: 0,
      setsWon: { A: winner === "A" ? 1 : 0, B: winner === "B" ? 1 : 0 },
      serving: "A",
      ...(winner ? { winner } : {}),
      timeouts,
    };
  },
  point: (winner, id) => ({ id, type: "rally-won", winner }),
  timeout: (team, id) => ({ id, type: "timeout", team }),
  timeoutsPerSet: (format) => format.timeouts,
  undo(events, id) {
    const target = live(events)
      .reverse()
      .find((event) => event.type === "rally-won" || event.type === "timeout");
    return target ? { id, type: "undo", targetEventId: target.id } : undefined;
  },
};

const FORMAT: Format = { target: 21, timeouts: 1 };
const START: Event = { id: "e-0", type: "match-started" };
const fresh = (): ScorekeeperQueue<Event> =>
  queueFromLog("match-1", [START], {
    nextSequence: 2,
    nextMonotonicCounter: 2,
  });
const server = () =>
  createMemoryScoring<Event, Format>({
    match: {
      id: "match-1",
      label: "Pool A",
      divisionName: "Open",
      state: "live",
      sideA: { team: { id: "a", name: "Ortega / Lim" } },
      sideB: { team: { id: "b", name: "Stone / Reyes" } },
    },
    format: FORMAT,
    engine,
    events: [START],
    capacity: "staff",
    keeping: true,
    make: {
      endSet: (_score, id) => ({ id, type: "set-score-recorded" }),
      retire: (side, id) => ({
        id,
        type: "match-forfeited",
        winner: side === "A" ? "B" : "A",
      }),
    },
  });
const send = async (
  queue: ScorekeeperQueue<Event>,
  api: ReturnType<typeof server>,
  key: string,
) => {
  const batch = nextScoreBatch(queue, () => key);
  if (!batch) return queue;
  const answer = await api.recordPoint({
    matchId: "match-1",
    deviceId: "device-1",
    surface: "pro",
    entries: batch.entries,
    idempotencyKey: batch.key,
  });
  return acknowledgeBatch(
    batch.queue,
    batch.entries.map((entry) => entry.event.id),
    answer,
  );
};

describe("a timeout in the scorekeeper's queue", () => {
  it("takes the next sequence like a point and shows at once", () => {
    let queue = enqueueEntry(fresh(), engine.point("A", "p1", ""));
    queue = enqueueEntry(queue, engine.timeout!("B", "t1", ""));
    queue = enqueueEntry(queue, engine.point("B", "p2", ""));
    expect(queue.pending.map((entry) => entry.sequence)).toEqual([2, 3, 4]);
    expect(queue.pending.map((entry) => entry.event.type)).toEqual([
      "rally-won",
      "timeout",
      "rally-won",
    ]);
    const score = engine.fold(shownEvents(queue), FORMAT);
    expect(score.timeouts).toEqual({ A: 0, B: 1 });
    expect(score.sets[0]).toMatchObject({ a: 1, b: 1 });
  });

  it("waits without signal, is sent in order, and a lost reply never doubles it", async () => {
    const api = server();
    let queue = enqueueEntry(fresh(), engine.point("A", "p1", ""));
    queue = enqueueEntry(queue, engine.timeout!("A", "t1", ""));
    api.control.offline(true);
    await expect(send(queue, api, "k1")).rejects.toThrow();
    expect(queue.pending).toHaveLength(2);
    api.control.offline(false);
    api.control.loseNextReply();
    const batch = nextScoreBatch(queue, () => "k1")!;
    await expect(
      api.recordPoint({
        matchId: "match-1",
        deviceId: "device-1",
        surface: "pro",
        entries: batch.entries,
        idempotencyKey: batch.key,
      }),
    ).rejects.toThrow();
    // Same batch, same key: the server answers as it did and stores nothing new.
    queue = await send(batch.queue, api, "k2");
    expect(queue.pending).toHaveLength(0);
    expect(api.control.log().map((event) => event.type)).toEqual([
      "match-started",
      "rally-won",
      "timeout",
    ]);
    expect(api.control.writes()).toBe(1);
  });

  it("is taken back by undo, on the phone and at the server", async () => {
    const api = server();
    let queue = enqueueEntry(fresh(), engine.timeout!("A", "t1", ""));
    const undo = engine.undo(shownEvents(queue), "u1", "");
    expect(undo).toMatchObject({ type: "undo", targetEventId: "t1" });
    queue = enqueueEntry(queue, undo!);
    expect(engine.fold(shownEvents(queue), FORMAT).timeouts).toEqual({
      A: 0,
      B: 0,
    });
    queue = await send(queue, api, "k1");
    expect(engine.fold(api.control.log(), FORMAT).timeouts).toEqual({
      A: 0,
      B: 0,
    });
    // Nothing is left to take back.
    expect(engine.undo(shownEvents(queue), "u2", "")).toBeUndefined();
  });

  it("survives a reload of the phone's stored queue and a rebase on the server's log", () => {
    let queue = enqueueEntry(fresh(), engine.timeout!("B", "t1", ""));
    queue = enqueueEntry(queue, engine.point("A", "p1", ""));
    const stored = parseStoredQueue<Event>(
      JSON.parse(JSON.stringify(queue)),
      "match-1",
    )!;
    expect(stored.pending.map((entry) => entry.event.id)).toEqual(["t1", "p1"]);
    // The server already holds the timeout: only the point still waits.
    const rebased = rebaseQueue(
      stored,
      [START, { id: "t1", type: "timeout", team: "B" }],
      { nextSequence: 3, nextMonotonicCounter: 3 },
    );
    expect(rebased.pending.map((entry) => entry.event.id)).toEqual(["p1"]);
    expect(rebased.pending[0]?.sequence).toBe(3);
  });

  it("can only be put aside once the turn has ended", () => {
    const queue = enqueueEntry(fresh(), engine.timeout!("A", "t1", ""));
    const { queue: emptied, aside } = putEntriesAside(queue);
    expect(aside.map((event) => event.type)).toEqual(["timeout"]);
    expect(emptied.pending).toHaveLength(0);
    expect(emptied.nextSequence).toBe(2);
  });
});

describe("timeouts on the sheet", () => {
  const score = (a: number, b: number): FoldedScore => ({
    status: "live",
    sets: [{ a: 3, b: 2 }],
    setIndex: 0,
    setsWon: { A: 0, B: 0 },
    serving: "A",
    timeouts: { A: a, B: b },
  });

  it("counts what each team has taken and has left this set", () => {
    expect(sheetTimeouts(score(1, 0), 1)).toEqual({
      allowed: 1,
      taken: [1, 0],
      left: [0, 1],
    });
    expect(sheetTimeouts(score(0, 1), 2)?.left).toEqual([2, 1]);
  });

  it("shows no control when the format has none or the engine does not count them", () => {
    expect(sheetTimeouts(score(0, 0), 0)).toBeNull();
    expect(sheetTimeouts(score(0, 0), undefined)).toBeNull();
    const bare: FoldedScore = { ...score(0, 0), timeouts: undefined };
    expect(sheetTimeouts(bare, 1)).toBeNull();
  });

  it("never shows more taken than the format allows", () => {
    expect(sheetTimeouts(score(3, 0), 1)?.taken).toEqual([1, 0]);
  });

  it("says a timeout in whole words for VoiceOver", () => {
    expect(timeoutCount(0, 1)).toBe("0 of 1 taken");
    expect(timeoutLabel("Ortega / Lim", 0, 1)).toBe(
      "Timeout for Ortega / Lim. None taken this set, 1 left.",
    );
    expect(timeoutLabel("Ortega / Lim", 1, 1)).toBe(
      "Timeout for Ortega / Lim. 1 of 1 taken this set, none left.",
    );
    expect(timeoutAnnouncement("Stone / Reyes", 1, 1)).toBe(
      "Timeout, Stone / Reyes. 1 of 1 this set.",
    );
  });
});

describe("the offline words on the score sheet", () => {
  it("F5: beach, poor signal: the sheet keeping a set offline says the turn can be taken after three minutes", () => {
    const offline = sendWords({ kind: "offline", waiting: 4 }, 3);
    expect(offline).toMatchObject({ tone: "warn", chip: "Waiting to send: 4" });
    expect(offline.note).toBe(
      "No signal. Points are kept on this phone and sent in order when it returns. After 3 minutes without signal someone else can take over the score, and points not sent by then stay on this phone only.",
    );
    expect(offline.note).not.toContain("Keep scoring");
    // The server's own minutes are used when the sheet has them.
    expect(sendWords({ kind: "offline", waiting: 1 }, 5).note).toContain(
      "After 5 minutes without signal",
    );
  });
});
