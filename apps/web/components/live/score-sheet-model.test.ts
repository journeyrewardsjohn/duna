import { standardBeachFormat } from "@duna/league-engine";
import { describe, expect, it } from "vitest";
import type { LiveEndPreview, LiveScoreSheet } from "./live-types";
import {
  addPoint,
  addTimeout,
  addUndo,
  advanceWords,
  deviceId,
  EMPTY_SHEET,
  nextNumbers,
  pointEndsMatch,
  readLocal,
  reconcile,
  sheetMode,
  sheetScore,
  timeoutWords,
  waitingWords,
  writeLocal,
  type LocalSheet,
} from "./score-sheet-model";

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const at = "2026-12-01T18:00:00.000Z";
const rally = (n: number, winner: "A" | "B") =>
  ({ id: uuid(n), type: "rally-won", winner, occurredAt: at }) as const;
const started = {
  id: uuid(1),
  type: "match-started",
  initialServer: "A",
  occurredAt: at,
} as const;

function server(events: LiveScoreSheet["events"]) {
  return {
    events,
    nextSequence: events.length + 1,
    nextMonotonicCounter: events.length + 1,
  };
}

function memory(): Storage {
  const held = new Map<string, string>();
  return {
    getItem: (key) => held.get(key) ?? null,
    setItem: (key, value) => void held.set(key, value),
    removeItem: (key) => void held.delete(key),
    clear: () => held.clear(),
    key: () => null,
    length: 0,
  };
}

describe("what the sheet shows", () => {
  const you = (scorekeeper: boolean, ended?: "taken_over") => ({
    capacity: "member" as const,
    scorekeeper,
    ...(ended ? { ended: { reason: ended, at } } : {}),
  });
  it("offers, refuses, resumes and ends only as the server says", () => {
    expect(
      sheetMode({ you: you(false), claim: { allowed: true } }, EMPTY_SHEET),
    ).toBe("offer");
    expect(
      sheetMode(
        { you: you(false), claim: { allowed: false, refusal: "taken" } },
        EMPTY_SHEET,
      ),
    ).toBe("refused");
    // A reload: the server still names this person and the device held it.
    expect(
      sheetMode(
        { you: you(true), claim: { allowed: false } },
        { holding: true },
      ),
    ).toBe("scoring");
    // The same person, on a browser that never claimed.
    expect(
      sheetMode({ you: you(true), claim: { allowed: false } }, EMPTY_SHEET),
    ).toBe("elsewhere");
    expect(
      sheetMode(
        { you: you(false, "taken_over"), claim: { allowed: false } },
        { holding: true },
      ),
    ).toBe("ended");
    // Stopping by choice is not an ended turn.
    expect(
      sheetMode(
        {
          you: { ...you(false), ended: { reason: "released", at } },
          claim: { allowed: true },
        },
        EMPTY_SHEET,
      ),
    ).toBe("offer");
    // Just claimed here: scoring before the next poll shows it.
    expect(
      sheetMode(
        { you: you(false), claim: { allowed: true } },
        EMPTY_SHEET,
        true,
      ),
    ).toBe("scoring");
  });
});

describe("the queue", () => {
  const log = server([started, rally(2, "A"), rally(3, "B")]);

  it("numbers entries after the server's log and after its own", () => {
    let local: LocalSheet = { ...EMPTY_SHEET, holding: true };
    local = addPoint(log, local, { id: uuid(10), winner: "A", occurredAt: at });
    local = addPoint(log, local, { id: uuid(11), winner: "A", occurredAt: at });
    expect(local.queue.map((entry) => entry.sequence)).toEqual([4, 5]);
    expect(nextNumbers(log, local)).toEqual({
      sequence: 6,
      monotonicCounter: 6,
    });
    const score = sheetScore(log.events, local, standardBeachFormat);
    expect([score.sets[0]!.a, score.sets[0]!.b]).toEqual([3, 1]);
  });

  it("keeps unsent entries when the server's log arrives, and drops what it holds", () => {
    const local: LocalSheet = {
      holding: true,
      sent: [{ sequence: 4, monotonicCounter: 4, event: rally(10, "A") }],
      queue: [{ sequence: 5, monotonicCounter: 5, event: rally(11, "B") }],
    };
    // The poll now shows the sent entry.
    const next = reconcile(server([...log.events, rally(10, "A")]), local);
    expect(next.sent).toEqual([]);
    expect(next.queue).toHaveLength(1);
    // A poll computed before the write landed keeps the sent entry on screen.
    expect(reconcile(log, local).sent).toHaveLength(1);
    // The club set the score: the log moved past an entry it does not hold.
    const moved = reconcile({ ...server(log.events), nextSequence: 9 }, local);
    expect(moved.sent).toEqual([]);
    expect(moved.queue).toHaveLength(1);
  });

  it("takes back an unsent point by removing it, and a sent one with an undo entry", () => {
    const unsent = addPoint(log, EMPTY_SHEET, {
      id: uuid(10),
      winner: "A",
      occurredAt: at,
    });
    expect(
      addUndo(log, unsent, { id: uuid(20), occurredAt: at })!.queue,
    ).toEqual([]);
    const undone = addUndo(log, EMPTY_SHEET, { id: uuid(20), occurredAt: at })!;
    expect(undone.queue[0]!.event).toMatchObject({
      type: "undo",
      targetEventId: uuid(3),
    });
    const score = sheetScore(log.events, undone, standardBeachFormat);
    expect([score.sets[0]!.a, score.sets[0]!.b]).toEqual([1, 0]);
    expect(
      addUndo(server([started]), EMPTY_SHEET, { id: uuid(21), occurredAt: at }),
    ).toBeUndefined();
  });

  it("queues a timeout with the points, counts it and takes it back", () => {
    const log = server([started, rally(2, "A")]);
    const called = addTimeout(log, EMPTY_SHEET, {
      id: uuid(30),
      team: "B",
      occurredAt: at,
    });
    expect(called.queue[0]).toMatchObject({
      sequence: log.nextSequence,
      event: { type: "timeout", team: "B" },
    });
    const score = sheetScore(log.events, called, standardBeachFormat);
    expect(score.timeouts).toEqual({ A: 0, B: 1 });
    expect([score.sets[0]!.a, score.sets[0]!.b]).toEqual([1, 0]);
    expect(timeoutWords(score.timeouts.B, 1)).toBe("1 of 1 taken this set");
    // Not sent yet: Undo simply removes it.
    expect(
      addUndo(log, called, { id: uuid(31), occurredAt: at })!.queue,
    ).toEqual([]);
  });

  it("knows the point that would end the match", () => {
    const events: LiveScoreSheet["events"] = [started];
    let n = 100;
    for (let set = 0; set < 2; set += 1) {
      for (let point = 0; point < (set === 0 ? 21 : 20); point += 1) {
        events.push(rally((n += 1), "A"));
      }
    }
    expect(pointEndsMatch(events, EMPTY_SHEET, standardBeachFormat, "A")).toBe(
      true,
    );
    expect(pointEndsMatch(events, EMPTY_SHEET, standardBeachFormat, "B")).toBe(
      false,
    );
  });
});

describe("on the device", () => {
  it("survives a reload and never throws when storage is blocked", () => {
    const storage = memory();
    const local = addPoint(
      server([started]),
      { ...EMPTY_SHEET, holding: true },
      {
        id: uuid(10),
        winner: "B",
        occurredAt: at,
      },
    );
    expect(writeLocal(storage, uuid(500), local)).toBe(true);
    expect(readLocal(storage, uuid(500))).toEqual(local);
    expect(readLocal(storage, uuid(501))).toEqual(EMPTY_SHEET);
    expect(writeLocal(storage, uuid(500), EMPTY_SHEET)).toBe(true);
    expect(storage.getItem(`duna.score.${uuid(500)}`)).toBeNull();
    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => undefined,
    };
    expect(readLocal(blocked, uuid(500))).toEqual(EMPTY_SHEET);
    expect(writeLocal(blocked, uuid(500), local)).toBe(false);
    expect(deviceId(blocked)).toMatch(/^web-/);
    const first = deviceId(storage);
    expect(deviceId(storage)).toBe(first);
  });

  it("always says how many entries are waiting", () => {
    expect(waitingWords(0, true)).toBe("Every point is sent.");
    expect(waitingWords(1, true)).toBe("1 entry waiting to send.");
    // F5: honest that the turn can be taken after three silent minutes.
    expect(waitingWords(3, false, 3)).toBe(
      "Offline. 3 entries saved on this device and sent when you are back online. After 3 minutes without signal someone else can take over the score, and entries not sent by then stay on this device only.",
    );
  });
});

describe("who advances", () => {
  it("names only the teams the server moved, and the match they go to", () => {
    const team = (n: number, name: string) => ({ id: uuid(n), name, seed: n });
    const preview = {
      endsMatch: true,
      standsAtOnce: true,
      score: sheetScore([started], EMPTY_SHEET, standardBeachFormat),
      downstream: [
        {
          match: { label: "Final" },
          change: "teams-set",
          before: { teamB: team(2, "Kai / Ana") },
          after: { teamA: team(1, "Mara / Theo"), teamB: team(2, "Kai / Ana") },
        },
      ],
    } as unknown as LiveEndPreview;
    expect(advanceWords(preview)).toEqual(["Mara / Theo to Final."]);
    expect(advanceWords({ ...preview, downstream: undefined })).toEqual([]);
  });
});
