/**
 * Keeping score (M-LIVE-2): the queue of unsent points and its replay, the
 * words for every refusal, and the hook against an in-memory server.
 */
import { createElement } from "react";
import { act } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { HapticsProvider, type HapticsAdapter } from "../motion/haptics";
import { ScoreSheet } from "./ScoreSheet";
import { render } from "../test-support/render";
import {
  acknowledgeBatch,
  classifyScoringFailure,
  endedWords,
  enqueueEntry,
  nextScoreBatch,
  parseStoredQueue,
  pointOutcome,
  putEntriesAside,
  queueFromLog,
  rebaseQueue,
  refusalWords,
  scorekeeperLine,
  sendWords,
  shownEvents,
  targetLabel,
  type FoldedScore,
  type ScoreEngine,
  type ScoreSide,
  type ScorekeeperQueue,
  scorekeeperAsideKey,
  scorekeeperQueueKey,
  type ScorekeeperStorage,
} from "@duna/tideline-core/scorekeeper";
import {
  createMemoryScoring,
  networkFailure,
  type MemoryScoring,
} from "@duna/tideline-core/scorekeeper-memory";
import { useScorekeeper, type Scorekeeper } from "./use-scorekeeper";

type Event =
  | { id: string; type: "match-started" }
  | { id: string; type: "rally-won"; winner: ScoreSide }
  | { id: string; type: "timeout"; team: ScoreSide }
  | { id: string; type: "undo"; targetEventId: string }
  | { id: string; type: "set-score-recorded"; final: true }
  | { id: string; type: "match-forfeited"; winner: ScoreSide };

interface Format {
  readonly target: number;
  readonly sets: number;
}

/** A small rally-scoring engine: sets to `target`, win by two. */
const engine: ScoreEngine<Event, Format> = {
  fold(events, format): FoldedScore {
    const undone = new Set(
      events.flatMap((event) =>
        event.type === "undo" ? [event.targetEventId] : [],
      ),
    );
    const sets: { a: number; b: number; winner?: ScoreSide }[] = [
      { a: 0, b: 0 },
    ];
    const won = { A: 0, B: 0 };
    let winner: ScoreSide | undefined;
    let forfeit = false;
    const timeouts = { A: 0, B: 0 };
    const close = (side: ScoreSide) => {
      sets.at(-1)!.winner = side;
      won[side] += 1;
      timeouts.A = 0;
      timeouts.B = 0;
      if (won[side] >= format.sets) winner = side;
      else sets.push({ a: 0, b: 0 });
    };
    for (const event of events) {
      if (undone.has(event.id) || winner) continue;
      const set = sets.at(-1)!;
      if (event.type === "rally-won") {
        if (event.winner === "A") set.a += 1;
        else set.b += 1;
        const lead = Math.abs(set.a - set.b);
        if (Math.max(set.a, set.b) >= format.target && lead >= 2)
          close(set.a > set.b ? "A" : "B");
      } else if (event.type === "timeout") {
        if (timeouts[event.team] < 1) timeouts[event.team] += 1;
      } else if (event.type === "set-score-recorded" && set.a !== set.b) {
        close(set.a > set.b ? "A" : "B");
      } else if (event.type === "match-forfeited") {
        winner = event.winner;
        forfeit = true;
      }
    }
    return {
      status: forfeit ? "forfeit" : winner ? "complete" : "live",
      sets,
      setIndex: sets.length - 1,
      setsWon: won,
      serving: "A",
      ...(winner ? { winner } : {}),
      timeouts,
    };
  },
  point: (winner, id) => ({ id, type: "rally-won", winner }),
  timeout: (team, id) => ({ id, type: "timeout", team }),
  timeoutsPerSet: () => 1,
  undo(events, id) {
    const undone = new Set(
      events.flatMap((event) =>
        event.type === "undo" ? [event.targetEventId] : [],
      ),
    );
    const target = [...events]
      .reverse()
      .find(
        (event) =>
          (event.type === "rally-won" || event.type === "timeout") &&
          !undone.has(event.id),
      );
    return target ? { id, type: "undo", targetEventId: target.id } : undefined;
  },
};

const FORMAT: Format = { target: 5, sets: 2 };
const MATCH = {
  id: "match-1",
  label: "Semi-final 1",
  divisionName: "Open",
  state: "live",
  sideA: { team: { id: "t-a", name: "Ortega / Lim" } },
  sideB: { team: { id: "t-b", name: "Stone / Reyes" } },
  court: { name: "Court 3" },
};
const START: Event = { id: "e-0", type: "match-started" };

const server = (
  options: Partial<
    Parameters<typeof createMemoryScoring<Event, Format>>[0]
  > = {},
): MemoryScoring<Event, Format> =>
  createMemoryScoring<Event, Format>({
    match: MATCH,
    format: FORMAT,
    engine,
    events: [START],
    capacity: "entrant",
    keeping: true,
    make: {
      endSet: (_score, id) => ({ id, type: "set-score-recorded", final: true }),
      retire: (side, id) => ({
        id,
        type: "match-forfeited",
        winner: side === "A" ? "B" : "A",
      }),
    },
    ...options,
  });

const point = (id: string, winner: ScoreSide = "A"): Event => ({
  id,
  type: "rally-won",
  winner,
});
const fresh = (): ScorekeeperQueue<Event> =>
  queueFromLog("match-1", [START], {
    nextSequence: 2,
    nextMonotonicCounter: 2,
  });
const keys = () => {
  let n = 0;
  return () => `key-${(n += 1)}`;
};

/** The hook's send loop, as plain steps. */
async function drain(
  queue: ScorekeeperQueue<Event>,
  api: MemoryScoring<Event, Format>,
  newKey: () => string,
): Promise<ScorekeeperQueue<Event>> {
  let current = queue;
  for (;;) {
    const batch = nextScoreBatch(current, newKey);
    if (!batch) return current;
    current = batch.queue;
    const answer = await api.recordPoint({
      matchId: "match-1",
      deviceId: "device-1",
      surface: "player",
      entries: batch.entries,
      idempotencyKey: batch.key,
    });
    current = acknowledgeBatch(
      current,
      batch.entries.map((entry) => entry.event.id),
      answer,
    );
  }
}

describe("the queue of unsent points", () => {
  it("numbers entries in tap order and ignores one it already holds", () => {
    let queue = fresh();
    queue = enqueueEntry(queue, point("p1"));
    queue = enqueueEntry(queue, point("p2", "B"));
    queue = enqueueEntry(queue, point("p1"));
    expect(queue.pending.map((entry) => entry.sequence)).toEqual([2, 3]);
    expect(queue.nextSequence).toBe(4);
    expect(shownEvents(queue).map((event) => event.id)).toEqual([
      "e-0",
      "p1",
      "p2",
    ]);
  });

  it("sends points made without signal in the order they were tapped", async () => {
    const api = server();
    api.control.offline(true);
    let queue = fresh();
    for (const id of ["p1", "p2", "p3"])
      queue = enqueueEntry(queue, point(id, id === "p2" ? "B" : "A"));
    await expect(drain(queue, api, keys())).rejects.toThrow();
    expect(api.control.log()).toHaveLength(1);
    api.control.offline(false);
    queue = await drain(queue, api, keys());
    expect(queue.pending).toHaveLength(0);
    expect(api.control.log().map((event) => event.id)).toEqual([
      "e-0",
      "p1",
      "p2",
      "p3",
    ]);
    expect(queue.log).toEqual(api.control.log());
  });

  it("a lost reply is sent again with the same key and never doubles a point", async () => {
    const api = server();
    const newKey = keys();
    let queue = enqueueEntry(fresh(), point("p1"));
    const first = nextScoreBatch(queue, newKey)!;
    queue = first.queue;
    api.control.loseNextReply();
    await expect(
      api.recordPoint({
        matchId: "match-1",
        deviceId: "device-1",
        surface: "player",
        entries: first.entries,
        idempotencyKey: first.key,
      }),
    ).rejects.toThrow();
    // The phone does not know the server stored it: the batch stays, with its key.
    const again = nextScoreBatch(queue, newKey)!;
    expect(again.key).toBe(first.key);
    queue = await drain(queue, api, newKey);
    expect(api.control.writes()).toBe(1);
    expect(api.control.log().filter((event) => event.id === "p1")).toHaveLength(
      1,
    );
    expect(queue.pending).toHaveLength(0);
  });

  it("a point tapped while a batch is in the air follows it", async () => {
    const api = server();
    const newKey = keys();
    let queue = enqueueEntry(fresh(), point("p1"));
    const batch = nextScoreBatch(queue, newKey)!;
    queue = enqueueEntry(batch.queue, point("p2", "B"));
    const answer = await api.recordPoint({
      matchId: "match-1",
      deviceId: "device-1",
      surface: "player",
      entries: batch.entries,
      idempotencyKey: batch.key,
    });
    queue = acknowledgeBatch(queue, ["p1"], answer);
    expect(
      queue.pending.map((entry) => [entry.event.id, entry.sequence]),
    ).toEqual([["p2", 3]]);
    queue = await drain(queue, api, newKey);
    expect(queue.pending).toHaveLength(0);
    expect(api.control.log().map((event) => event.id)).toEqual([
      "e-0",
      "p1",
      "p2",
    ]);
  });

  it("survives a restart: the stored queue resends the batch it was sending", () => {
    const newKey = keys();
    const batch = nextScoreBatch(enqueueEntry(fresh(), point("p1")), newKey)!;
    const stored = parseStoredQueue<Event>(
      JSON.parse(JSON.stringify(batch.queue)),
      "match-1",
    )!;
    expect(nextScoreBatch(stored, newKey)!.key).toBe(batch.key);
    expect(parseStoredQueue({ matchId: "other" }, "match-1")).toBeNull();
    expect(parseStoredQueue("nonsense", "match-1")).toBeNull();
  });

  it("lines up with the server's log after the club set the score", async () => {
    const api = server();
    const newKey = keys();
    let queue = enqueueEntry(fresh(), point("p1"));
    queue = await drain(queue, api, newKey);
    queue = enqueueEntry(queue, point("p2"));
    // The club overrides the set while p2 waits: the log grows by one entry.
    api.control.setLog([...api.control.log(), point("club-1", "B")]);
    await expect(drain(queue, api, newKey)).rejects.toMatchObject({
      data: { code: "CONFLICT" },
    });
    queue = rebaseQueue(queue, api.control.log(), {
      nextSequence: 4,
      nextMonotonicCounter: 4,
    });
    expect(queue.pending.map((entry) => entry.sequence)).toEqual([4]);
    queue = await drain(queue, api, newKey);
    expect(queue.log.map((event) => event.id)).toEqual([
      "e-0",
      "p1",
      "club-1",
      "p2",
    ]);
    expect(api.control.log()).toEqual(queue.log);
  });

  it("after a takeover the unsent points are refused and can only be put aside", async () => {
    const api = server();
    let queue = enqueueEntry(enqueueEntry(fresh(), point("p1")), point("p2"));
    api.control.end("taken_over");
    await expect(drain(queue, api, keys())).rejects.toThrow(
      /can only be put aside/,
    );
    const { queue: emptied, aside } = putEntriesAside(queue);
    queue = emptied;
    expect(aside.map((event) => event.id)).toEqual(["p1", "p2"]);
    expect(queue.pending).toHaveLength(0);
    expect(queue.nextSequence).toBe(2);
    expect(api.control.log()).toHaveLength(1);
  });
});

describe("the words", () => {
  it("names the scorekeeper only as far as the server did", () => {
    expect(
      scorekeeperLine({
        displayName: "Mara Lewis",
        capacity: "officiating_team",
      }),
    ).toBe("Mara Lewis is keeping score (officiating team)");
    expect(scorekeeperLine({ capacity: "entrant" })).toBe(
      "A player in the match is keeping score",
    );
    expect(scorekeeperLine({ capacity: "staff" })).toBe(
      "Club staff are keeping score",
    );
  });

  it("says each refusal in plain words", () => {
    expect(refusalWords({ allowed: true })).toBeNull();
    expect(
      refusalWords({
        allowed: false,
        refusal: "taken",
        message: "Mara Lewis is keeping score of this match.",
        heldBy: { displayName: "Mara Lewis", capacity: "entrant" },
      }),
    ).toEqual({
      title: "Someone else is keeping score",
      text: "Mara Lewis is keeping score of this match.",
    });
    // A hidden person is never named: the capacity alone.
    expect(
      refusalWords({
        allowed: false,
        refusal: "taken",
        heldBy: { capacity: "entrant" },
      })?.text,
    ).toBe("A player in the match is keeping score.");
    expect(
      refusalWords(
        {
          allowed: false,
          refusal: "taken",
          heldBy: { capacity: "member" },
          replaceableAt: "2026-12-01T10:42:00.000Z",
        },
        () => "10:42 AM",
      )?.text,
    ).toMatch(/you can take over at 10:42 AM\.$/);
    expect(
      refusalWords({ allowed: false, refusal: "locked_to_staff" })?.title,
    ).toBe("Locked to club staff");
    expect(
      refusalWords({ allowed: false, refusal: "adult_required" })?.title,
    ).toBe("Juniors need an adult account");
    expect(refusalWords({ allowed: false, refusal: "staff_only" })?.text).toBe(
      "At this event only club staff keep score.",
    );
    expect(
      refusalWords({ allowed: false, refusal: "entrants_and_officials_only" })
        ?.title,
    ).toBe("Players and officials keep score here");
    expect(
      refusalWords({ allowed: false, refusal: "event_finished" })?.title,
    ).toBe("Scoring is closed");
    expect(
      refusalWords({ allowed: false, refusal: "match_not_playable" })?.title,
    ).toBe("This match cannot be scored now");
    expect(refusalWords({ allowed: false })?.title).toBe(
      "You cannot keep score",
    );
  });

  it("says how a turn ended and what becomes of unsent points", () => {
    expect(endedWords("taken_over", 2)).toEqual({
      title: "The club has taken over scoring",
      text: "Club staff are keeping the score of this match now.",
      unsent:
        "2 points from this phone were not sent. They can only be put aside.",
    });
    expect(endedWords("locked_to_staff", 0).unsent).toBeUndefined();
    expect(endedWords("removed", 1, "Server words.").text).toBe(
      "Server words.",
    );
    expect(endedWords("replaced_stale", 1).unsent).toMatch(/^1 point /);
  });

  it("sorts a failed call into wait, refused or error", () => {
    expect(classifyScoringFailure(networkFailure())).toBe("network");
    expect(classifyScoringFailure({ data: { code: "CONFLICT" } })).toBe(
      "refused",
    );
    expect(classifyScoringFailure({ data: { code: "FORBIDDEN" } })).toBe(
      "refused",
    );
    expect(classifyScoringFailure({ data: { code: "UNAUTHORIZED" } })).toBe(
      "signed-out",
    );
    expect(
      classifyScoringFailure({ data: { code: "INTERNAL_SERVER_ERROR" } }),
    ).toBe("error");
  });

  it("labels a target for VoiceOver and the send state in words", () => {
    expect(targetLabel("Ortega / Lim", 18)).toBe(
      "Point to Ortega / Lim, now 18",
    );
    expect(sendWords({ kind: "sent" }).chip).toBe("Sent");
    expect(sendWords({ kind: "offline", waiting: 3 }).chip).toBe(
      "Waiting to send: 3",
    );
    expect(
      sendWords({ kind: "failed", waiting: 1, reference: "err_1" }).note,
    ).toMatch(/Reference err_1\.$/);
  });

  it("knows the point that takes a set and the one that ends the match", () => {
    const log = (a: number, b: number, sets = 0): Event[] => [
      START,
      ...Array.from({ length: sets * 5 }, (_, i) => point(`s${i}`)),
      ...Array.from({ length: a }, (_, i) => point(`a${i}`)),
      ...Array.from({ length: b }, (_, i) => point(`b${i}`, "B")),
    ];
    expect(pointOutcome(engine, log(2, 1), FORMAT, "A")).toBe("point");
    expect(pointOutcome(engine, log(4, 1), FORMAT, "A")).toBe("set");
    expect(pointOutcome(engine, log(4, 1, 1), FORMAT, "A")).toBe("match");
    expect(pointOutcome(engine, log(4, 1, 1), FORMAT, "B")).toBe("point");
  });
});

// --- The hook -----------------------------------------------------------------

function memoryStorage(): ScorekeeperStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: async (key) => data.get(key) ?? null,
    set: async (key, value) => void data.set(key, value),
    remove: async (key) => void data.delete(key),
  };
}

function mount(api: MemoryScoring<Event, Format>, storage = memoryStorage()) {
  const seen: { current: Scorekeeper | null } = { current: null };
  let n = 0;
  const newId = () => `id-${(n += 1)}`;
  function Probe() {
    seen.current = useScorekeeper<Event, Format>({
      api,
      matchId: "match-1",
      deviceId: "device-1",
      surface: "player",
      engine,
      storage,
      newId,
      report: () => "err_test",
    });
    return null;
  }
  const renderer = render(createElement(Probe));
  const settle = async () => {
    for (let i = 0; i < 6; i += 1)
      await act(async () => {
        await Promise.resolve();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
  };
  return {
    sheet: () => seen.current!,
    settle,
    storage,
    unmount: () => act(() => renderer.unmount()),
  };
}

describe("useScorekeeper", () => {
  it("claims, scores, and shows a point at once", async () => {
    const api = server({ keeping: false });
    const view = mount(api);
    await view.settle();
    expect(view.sheet().phase).toBe("watching");
    expect(view.sheet().canClaim).toBe(true);
    act(() => view.sheet().claim());
    await view.settle();
    expect(view.sheet().phase).toBe("keeping");
    act(() => view.sheet().point("A"));
    expect(view.sheet().score.points).toEqual([1, 0]);
    await view.settle();
    expect(api.control.log()).toHaveLength(2);
    expect(view.sheet().send.kind).toBe("sent");
    act(() => view.sheet().undo());
    await view.settle();
    expect(view.sheet().score.points).toEqual([0, 0]);
    expect(api.control.log().at(-1)?.type).toBe("undo");
    view.unmount();
  });

  it("a timeout goes through the queue, is counted for the set, and Undo takes it back", async () => {
    const api = server();
    const view = mount(api);
    await view.settle();
    expect(view.sheet().timeouts).toEqual({
      allowed: 1,
      taken: [0, 0],
      left: [1, 1],
    });
    act(() => view.sheet().timeout("B"));
    // Shown at once, before the server answers.
    expect(view.sheet().timeouts?.taken).toEqual([0, 1]);
    expect(view.sheet().score.points).toEqual([0, 0]);
    await view.settle();
    expect(api.control.log().at(-1)).toMatchObject({
      type: "timeout",
      team: "B",
    });
    // The allowance is spent: a second tap queues nothing.
    act(() => view.sheet().timeout("B"));
    await view.settle();
    expect(api.control.log()).toHaveLength(2);
    expect(view.sheet().canUndo).toBe(true);
    act(() => view.sheet().undo());
    await view.settle();
    expect(view.sheet().timeouts?.taken).toEqual([0, 0]);
    expect(api.control.log().at(-1)?.type).toBe("undo");
    view.unmount();
  });

  it("a timeout entered without signal waits on the phone and is sent in order", async () => {
    const api = server();
    const view = mount(api);
    await view.settle();
    api.control.offline(true);
    act(() => view.sheet().point("A"));
    act(() => view.sheet().timeout("A"));
    act(() => view.sheet().point("B"));
    await view.settle();
    expect(view.sheet().unsent).toBe(3);
    expect(view.sheet().timeouts?.taken).toEqual([1, 0]);
    api.control.offline(false);
    act(() => view.sheet().sendNow());
    await view.settle();
    expect(view.sheet().unsent).toBe(0);
    expect(
      api.control
        .log()
        .slice(1)
        .map((event) => event.type),
    ).toEqual(["rally-won", "timeout", "rally-won"]);
    view.unmount();
  });

  it("keeps points without signal, says so, and sends them when it returns", async () => {
    const api = server();
    const view = mount(api);
    await view.settle();
    api.control.offline(true);
    act(() => view.sheet().point("A"));
    act(() => view.sheet().point("B"));
    await view.settle();
    expect(view.sheet().send).toEqual({ kind: "offline", waiting: 2 });
    expect(view.sheet().score.points).toEqual([1, 1]);
    // Stored on the phone: a restart would still hold them.
    expect(view.storage.data.get(scorekeeperQueueKey("match-1"))).toContain(
      "rally-won",
    );
    api.control.offline(false);
    act(() => view.sheet().sendNow());
    await view.settle();
    expect(view.sheet().send.kind).toBe("sent");
    expect(api.control.log().map((event) => event.type)).toEqual([
      "match-started",
      "rally-won",
      "rally-won",
    ]);
    expect(view.storage.data.has(scorekeeperQueueKey("match-1"))).toBe(false);
    view.unmount();
  });

  it("a club takeover ends the turn; unsent points can only be put aside", async () => {
    const api = server();
    const view = mount(api);
    await view.settle();
    api.control.offline(true);
    act(() => view.sheet().point("A"));
    await view.settle();
    api.control.offline(false);
    api.control.end("taken_over", {
      allowed: false,
      refusal: "taken",
      heldBy: { displayName: "Dana Cole", capacity: "staff" },
    });
    act(() => view.sheet().sendNow());
    await view.settle();
    expect(view.sheet().phase).toBe("displaced");
    expect(view.sheet().ended?.title).toBe("The club has taken over scoring");
    expect(view.sheet().ended?.unsent).toMatch(/^1 point /);
    expect(api.control.log()).toHaveLength(1);
    act(() => view.sheet().putAside());
    await view.settle();
    expect(view.sheet().phase).toBe("watching");
    expect(view.sheet().unsent).toBe(0);
    expect(view.sheet().score.points).toEqual([0, 0]);
    expect(view.sheet().refusal?.text).toBe(
      "Dana Cole is keeping score (club staff).",
    );
    expect(view.storage.data.get(scorekeeperAsideKey("match-1"))).toContain(
      "rally-won",
    );
    view.unmount();
  });

  it("a refused claim says why, in the server's words", async () => {
    const api = server({
      keeping: false,
      claim: {
        allowed: false,
        refusal: "adult_required",
        message:
          "In a junior division, a scorekeeper who is not playing, officiating or club staff must be an adult.",
      },
    });
    const view = mount(api);
    await view.settle();
    expect(view.sheet().canClaim).toBe(false);
    expect(view.sheet().refusal?.title).toBe("Juniors need an adult account");
    view.unmount();
  });

  it("the winning point ends the match and a player's score waits to be confirmed", async () => {
    const start: Event[] = [
      START,
      ...Array.from({ length: 5 }, (_, i) => point(`s${i}`)),
      ...Array.from({ length: 4 }, (_, i) => point(`t${i}`)),
    ];
    const api = server({ events: start });
    const view = mount(api);
    await view.settle();
    expect(view.sheet().outcomeOf("A")).toBe("match");
    act(() => view.sheet().point("A"));
    await view.settle();
    expect(view.sheet().phase).toBe("finished");
    expect(view.sheet().score.winner).toBe("A");
    expect(view.sheet().standsAtOnce).toBe(false);
    view.unmount();
  });
});

describe("ScoreSheet", () => {
  function show(api: MemoryScoring<Event, Format>) {
    const haptics: HapticsAdapter = {
      selection: vi.fn(),
      impact: vi.fn(),
      notification: vi.fn(),
    };
    const done = vi.fn();
    let n = 0;
    function Screen() {
      const sheet = useScorekeeper<Event, Format>({
        api,
        matchId: "match-1",
        deviceId: "device-1",
        surface: "pro",
        engine,
        storage: memoryStorage(),
        newId: () => `id-${(n += 1)}`,
        report: () => "err_test",
      });
      return createElement(ScoreSheet, {
        sheet,
        top: null,
        insets: { top: 0, bottom: 0, left: 0, right: 0 },
        onDone: done,
        doneLabel: "Back to Courts",
      });
    }
    const renderer = render(
      createElement(
        HapticsProvider,
        { adapter: haptics },
        createElement(Screen),
      ),
    );
    const settle = async () => {
      for (let i = 0; i < 6; i += 1)
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
    };
    const node = (testID: string) =>
      renderer.root.findAll(
        (item) => typeof item.type !== "string" && item.props.testID === testID,
      )[0];
    return { haptics, node, settle, renderer };
  }

  it("names each target for VoiceOver and ticks once per point", async () => {
    const view = show(server());
    await view.settle();
    const target = view.node("score-target-A")!;
    expect(target.props.accessibilityLabel).toBe(
      "Point to Ortega / Lim, now 0",
    );
    expect(target.props.accessibilityRole).toBe("button");
    act(() => target.props.onPress());
    await view.settle();
    expect(view.node("score-target-A")!.props.accessibilityLabel).toBe(
      "Point to Ortega / Lim, now 1",
    );
    expect(view.haptics.impact).toHaveBeenCalledTimes(1);
    expect(view.haptics.impact).toHaveBeenLastCalledWith("light");
    // Undo gives no tick of its own beyond the button's selection.
    act(() => view.node("score-undo")!.props.onPress());
    await view.settle();
    expect(view.haptics.impact).toHaveBeenCalledTimes(1);
    act(() => view.renderer.unmount());
  });

  it("gives a stronger tick for the point that takes a set, and asks before the match ends", async () => {
    const api = server({
      events: [START, ...Array.from({ length: 4 }, (_, i) => point(`a${i}`))],
    });
    const view = show(api);
    await view.settle();
    act(() => view.node("score-target-A")!.props.onPress());
    await view.settle();
    expect(view.haptics.impact).toHaveBeenLastCalledWith("medium");
    // Four more: the next point for A would end the match.
    for (let i = 0; i < 4; i += 1) {
      act(() => view.node("score-target-A")!.props.onPress());
      await view.settle();
    }
    const before = api.control.log().length;
    act(() => view.node("score-target-A")!.props.onPress());
    await view.settle();
    expect(view.node("score-ask-final")).toBeDefined();
    expect(api.control.log()).toHaveLength(before);
    act(() => view.node("score-ask-confirm")!.props.onPress());
    await view.settle();
    expect(view.haptics.notification).toHaveBeenCalledWith("success");
    expect(view.node("score-final")).toBeDefined();
    act(() => view.renderer.unmount());
  });

  it("has a Timeout control per team, said in words, that Undo takes back", async () => {
    const api = server();
    const view = show(api);
    await view.settle();
    const control = view.node("score-timeout-B")!;
    expect(control.props.accessibilityRole).toBe("button");
    expect(control.props.accessibilityLabel).toBe(
      "Timeout for Stone / Reyes. None taken this set, 1 left.",
    );
    expect(control.props.accessibilityState).toEqual({ disabled: false });
    act(() => control.props.onPress());
    await view.settle();
    expect(api.control.log().at(-1)).toMatchObject({
      type: "timeout",
      team: "B",
    });
    const spent = view.node("score-timeout-B")!;
    expect(spent.props.accessibilityLabel).toBe(
      "Timeout for Stone / Reyes. 1 of 1 taken this set, none left.",
    );
    expect(spent.props.accessibilityState).toEqual({ disabled: true });
    // The other team's allowance is its own.
    expect(view.node("score-timeout-A")!.props.accessibilityLabel).toBe(
      "Timeout for Ortega / Lim. None taken this set, 1 left.",
    );
    // The sheet's own button: its hint becomes the control's accessibility hint.
    expect(view.node("score-undo")!.props.hint).toBe(
      "Takes back the last point or timeout",
    );
    act(() => view.node("score-undo")!.props.onPress());
    await view.settle();
    expect(view.node("score-timeout-B")!.props.accessibilityLabel).toBe(
      "Timeout for Stone / Reyes. None taken this set, 1 left.",
    );
    act(() => view.renderer.unmount());
  });

  it("shows a refusal instead of the targets", async () => {
    const view = show(
      server({
        keeping: false,
        claim: { allowed: false, refusal: "locked_to_staff" },
      }),
    );
    await view.settle();
    expect(view.node("score-refusal")).toBeDefined();
    expect(view.node("score-target-A")).toBeUndefined();
    expect(view.node("score-claim")).toBeUndefined();
    act(() => view.renderer.unmount());
  });
});
