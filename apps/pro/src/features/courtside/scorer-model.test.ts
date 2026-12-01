import { describe, expect, it } from "vitest";
import type { ScoreEvent } from "@duna/league-engine";
import {
  asideKey,
  formatLine,
  isEventMatch,
  pickerAction,
  restoreQueue,
  scoreKey,
  sendView,
  setsLine,
} from "./scorer-model";
import type { PendingScoreEvent } from "./scoring-types";

const SESSION = "50000000-0000-4000-8000-000000000001";

describe("which score sheet a match opens", () => {
  it("an event's match (a session behind it) opens the shared sheet", () => {
    expect(isEventMatch({ sessionId: SESSION })).toBe(true);
    expect(isEventMatch({ sessionId: undefined })).toBe(false);
    expect(isEventMatch(undefined)).toBe(false);
  });

  it("the picker never locks an event's match to a device", () => {
    expect(
      pickerAction(
        { status: "live", authoritativeDeviceId: "other", sessionId: SESSION },
        "mine",
        false,
      ),
    ).toEqual({
      kind: "sheet",
      label: "Open the score sheet",
      disabled: false,
    });
    expect(
      pickerAction(
        { status: "scheduled", sessionId: SESSION },
        undefined,
        false,
      ),
    ).toEqual({ kind: "sheet", label: "Keep score", disabled: false });
  });

  it("another match is begun, resumed, or held by another device", () => {
    expect(pickerAction({ status: "scheduled" }, "mine", false)).toEqual({
      kind: "begin",
      label: "Begin scoring",
      disabled: false,
    });
    expect(
      pickerAction(
        { status: "live", authoritativeDeviceId: "mine" },
        "mine",
        false,
      ),
    ).toMatchObject({
      kind: "resume",
      label: "Resume scoring",
      disabled: false,
    });
    expect(
      pickerAction(
        { status: "live", authoritativeDeviceId: "other" },
        "mine",
        false,
      ),
    ).toMatchObject({
      kind: "elsewhere",
      label: "Scored on another device",
      disabled: true,
    });
  });

  it("waits for this phone's id and for a call in flight", () => {
    expect(
      pickerAction({ status: "scheduled" }, undefined, false),
    ).toMatchObject({
      disabled: true,
      note: "Getting this phone ready to score.",
    });
    expect(pickerAction({ status: "scheduled" }, "mine", true).disabled).toBe(
      true,
    );
  });
});

describe("the words on the scorer", () => {
  it("says the set, the length and the target", () => {
    const format = { maximumSets: 3, pointTargets: [21, 21, 15] };
    expect(formatLine({ setIndex: 0 }, format)).toBe(
      "Set 1 · best of 3 · to 21",
    );
    expect(formatLine({ setIndex: 2 }, format)).toBe(
      "Set 3 · best of 3 · to 15",
    );
    expect(formatLine({ setIndex: 4 }, format)).toBe(
      "Set 5 · best of 3 · to 15",
    );
  });

  it("writes the sets as words", () => {
    expect(
      setsLine({
        sets: [
          { a: 21, b: 17 },
          { a: 14, b: 9 },
        ] as never,
      }),
    ).toBe("Set 1: 21-17   Set 2: 14-9");
  });

  it("says whether points are sent, sending, or waiting on the phone", () => {
    expect(
      sendView({ preview: false, offline: false, busy: false, pending: 0 }),
    ).toMatchObject({
      chip: "Sent",
      tone: "ok",
      action: "Hold points on this phone",
    });
    expect(
      sendView({ preview: false, offline: false, busy: true, pending: 0 }).chip,
    ).toBe("Sending");
    expect(
      sendView({ preview: false, offline: true, busy: false, pending: 3 }),
    ).toMatchObject({
      chip: "3 points waiting",
      tone: "warn",
      action: "Send 3 points",
    });
    expect(
      sendView({ preview: false, offline: true, busy: false, pending: 1 }),
    ).toMatchObject({ chip: "1 point waiting", action: "Send 1 point" });
    expect(
      sendView({ preview: false, offline: true, busy: false, pending: 0 }),
    ).toMatchObject({
      chip: "Holding points",
      action: "Send points as they happen",
    });
    expect(
      sendView({ preview: true, offline: false, busy: false, pending: 2 }),
    ).toMatchObject({ chip: "Preview", tone: "neutral" });
  });
});

describe("points saved on this phone", () => {
  const start: ScoreEvent = {
    id: "start",
    type: "match-started",
    initialServer: "A",
    occurredAt: "2026-12-01T18:00:00.000Z",
  };
  const rally = (id: string): ScoreEvent => ({
    id,
    type: "rally-won",
    winner: "A",
    occurredAt: "2026-12-01T18:01:00.000Z",
  });
  const queued = (sequence: number): PendingScoreEvent => ({
    sequence,
    monotonicCounter: sequence + 10,
    event: rally(`p${sequence}`),
  });
  const server = {
    events: [start, rally("s1")],
    nextSequence: 3,
    nextMonotonicCounter: 13,
  };

  it("are put back when they continue where Duna's score ends", () => {
    const restored = restoreQueue(
      JSON.stringify({ pending: [queued(3), queued(4)] }),
      server,
    );
    expect(restored).toMatchObject({
      kind: "queue",
      nextSequence: 5,
      nextCounter: 15,
    });
    if (restored.kind !== "queue") throw new Error("expected a queue");
    expect(restored.events.map((event) => event.id)).toEqual([
      "start",
      "s1",
      "p3",
      "p4",
    ]);
    expect(restored.pending).toHaveLength(2);
  });

  it("are set aside, not sent, when they no longer follow the score", () => {
    expect(
      restoreQueue(JSON.stringify({ pending: [queued(7)] }), server),
    ).toEqual({ kind: "mismatch", count: 1 });
  });

  it("nothing saved, nothing waiting or an unreadable save shows Duna's score", () => {
    expect(restoreQueue(null, server)).toEqual({ kind: "server" });
    expect(restoreQueue(JSON.stringify({ pending: [] }), server)).toEqual({
      kind: "server",
    });
    expect(restoreQueue(JSON.stringify({ events: [] }), server)).toEqual({
      kind: "server",
    });
    expect(restoreQueue("{not json", server)).toEqual({ kind: "unreadable" });
  });

  it("keeps a match's score and its set-aside points under their own keys", () => {
    expect(scoreKey("m1")).toBe("duna-pro-score-m1");
    expect(asideKey("m1")).toBe("duna-pro-score-aside-m1");
  });
});
