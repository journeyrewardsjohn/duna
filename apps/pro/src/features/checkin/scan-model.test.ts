import { describe, expect, it } from "vitest";
import {
  CHECKIN_COPY,
  OUTCOME_LOOK,
  cameraState,
  clearsTyped,
  failureResult,
  ledgerEntry,
  ledgerTotals,
  memberResult,
  mismatchResult,
  notLiveResult,
  outcomeOf,
  readLedger,
  registrationResult,
  stateOf,
  ticketResult,
  type ScanOutcome,
  checkInConfirmResult,
  checkInStep,
  type CheckInAnswerMatch,
} from "./scan-model";

describe("the camera's states", () => {
  it("asks with Duna's reason before the phone's question", () => {
    expect(
      cameraState({
        available: true,
        permission: { granted: false, canAskAgain: true },
      }),
    ).toBe("ask");
    expect(CHECKIN_COPY.ask.text).toMatch(/only while Check in is open/);
    expect(CHECKIN_COPY.ask.text).toMatch(/Your phone asks you next/);
  });

  it("turned off points to Settings; no camera says so", () => {
    expect(
      cameraState({
        available: true,
        permission: { granted: false, canAskAgain: false },
      }),
    ).toBe("denied");
    expect(CHECKIN_COPY.denied.action).toBe("Open Settings");
    // A simulator, the web, or a camera that failed to start.
    expect(
      cameraState({
        available: false,
        permission: { granted: true, canAskAgain: true },
      }),
    ).toBe("unavailable");
    expect(cameraState({ available: false, permission: null })).toBe(
      "unavailable",
    );
  });

  it("waits while the permission is read, then scans", () => {
    expect(cameraState({ available: true, permission: null })).toBe("checking");
    expect(
      cameraState({
        available: true,
        permission: { granted: true, canAskAgain: true },
      }),
    ).toBe("ready");
  });

  it("every state that is not scanning offers typing a code", () => {
    expect(CHECKIN_COPY.denied.text).toMatch(/typing their code/);
    expect(CHECKIN_COPY.unavailable.text).toMatch(/typing their code/);
    expect(CHECKIN_COPY.manual.typeInstead).toBe("Type a code instead");
  });
});

describe("a result is an icon, words and its own haptic", () => {
  const outcomes: ScanOutcome[] = [
    "accepted",
    "already",
    "wrong",
    "refused",
    "pending",
  ];
  it("every outcome has an icon and words, never colour alone", () => {
    for (const outcome of outcomes) {
      expect(OUTCOME_LOOK[outcome].icon).toBeTruthy();
      expect(OUTCOME_LOOK[outcome].label.length).toBeGreaterThan(3);
    }
    expect(new Set(outcomes.map((o) => OUTCOME_LOOK[o].label)).size).toBe(5);
    expect(new Set(outcomes.map((o) => OUTCOME_LOOK[o].icon)).size).toBe(5);
  });

  it("checked in, already checked in and not for here feel different", () => {
    const felt = (["accepted", "already", "wrong"] as const).map(
      (outcome) => OUTCOME_LOOK[outcome].haptic,
    );
    expect(felt).toEqual(["success", "repeat", "refused"]);
    expect(OUTCOME_LOOK.pending.haptic).toBe("saved");
  });

  it("no result is drawn in the live colour or in blue", () => {
    for (const outcome of outcomes) {
      const look = OUTCOME_LOOK[outcome];
      expect(`${look.ink} ${look.wash}`).not.toMatch(/live|info|link|selected/);
    }
  });
});

describe("what Duna's answer means", () => {
  it("a member: checked in, already, not booked here, not found, not eligible", () => {
    expect(
      memberResult({
        accepted: true,
        duplicate: false,
        playerName: "Ana Diaz",
        activity: { title: "Serve clinic" },
      }),
    ).toEqual({
      mode: "player-check-in",
      outcome: "accepted",
      headline: "Ana Diaz",
      detail: "Serve clinic · check-in recorded",
    });
    expect(
      memberResult({
        accepted: false,
        duplicate: true,
        playerName: "Ana Diaz",
      }),
    ).toMatchObject({
      outcome: "already",
      headline: "Already checked in",
      detail: "Ana Diaz was checked in earlier. Nothing changed.",
    });
    expect(
      memberResult({
        accepted: false,
        duplicate: false,
        reason: "not-registered-today",
        playerName: "Ana Diaz",
      }),
    ).toMatchObject({ outcome: "wrong", headline: "Not booked here today" });
    expect(
      memberResult({
        accepted: false,
        duplicate: false,
        reason: "member-not-found",
      }).outcome,
    ).toBe("wrong");
    expect(
      memberResult({
        accepted: false,
        duplicate: false,
        reason: "not-eligible",
      }),
    ).toMatchObject({
      outcome: "refused",
      detail: "not eligible · no entry granted",
    });
  });

  it("a registration: checked in, already, not confirmed", () => {
    const base = {
      playerName: "Kai Ward",
      eventTitle: "Golden Hour Open",
      registrationStatus: "confirmed",
    };
    expect(
      registrationResult({ ...base, accepted: true, duplicate: false }),
    ).toMatchObject({
      outcome: "accepted",
      headline: "Kai Ward",
      detail: "Golden Hour Open · attendance recorded",
    });
    expect(
      registrationResult({
        ...base,
        accepted: false,
        duplicate: false,
        reason: "already-checked-in",
      }).outcome,
    ).toBe("already");
    expect(
      registrationResult({
        ...base,
        accepted: false,
        duplicate: false,
        reason: "not-confirmed",
        registrationStatus: "pending",
      }),
    ).toMatchObject({
      outcome: "refused",
      detail: "Kai Ward · not confirmed · no entry granted",
    });
  });

  it("a ticket: valid, already used, void", () => {
    expect(
      ticketResult({
        accepted: true,
        duplicate: false,
        ticketStatus: "scanned",
        ownerName: "Lee Kim",
        ticketName: "Day pass",
        eventTitle: "Golden Hour Open",
      }),
    ).toMatchObject({
      mode: "fan-ticket",
      outcome: "accepted",
      headline: "Lee Kim",
      detail: "Day pass · Golden Hour Open",
    });
    expect(
      ticketResult({
        accepted: false,
        duplicate: true,
        reason: "already-scanned",
        ticketStatus: "scanned",
      }),
    ).toMatchObject({ outcome: "already", headline: "Ticket already used" });
    expect(
      ticketResult({
        accepted: false,
        duplicate: false,
        reason: "void",
        ticketStatus: "void",
      }),
    ).toMatchObject({ outcome: "refused", detail: "void · no entry granted" });
  });

  it("the other kind of pass says to switch; a stranger's code is not valid", () => {
    expect(mismatchResult("player-check-in", "member")).toBeNull();
    expect(mismatchResult("player-check-in", "player-registration")).toBeNull();
    expect(mismatchResult("fan-ticket", "fan-ticket")).toBeNull();
    expect(mismatchResult("player-check-in", "fan-ticket")).toMatchObject({
      outcome: "wrong",
      detail: "Switch to Tickets to admit spectators.",
    });
    expect(mismatchResult("fan-ticket", "member")).toMatchObject({
      outcome: "wrong",
      detail: "Switch to Player check-in for this code.",
    });
    expect(mismatchResult("fan-ticket", "player-registration")?.outcome).toBe(
      "wrong",
    );
    expect(mismatchResult("player-check-in", "unknown")?.outcome).toBe(
      "refused",
    );
    expect(mismatchResult("fan-ticket", "unknown")?.outcome).toBe("refused");
  });

  it("no signal admits nobody and keeps the scan to send again", () => {
    const pending = failureResult(
      "fan-ticket",
      new Error("Network request failed"),
      undefined,
    );
    expect(pending.outcome).toBe("pending");
    expect(pending.detail).toMatch(/No entry was granted/);
    const kept = ledgerEntry(pending, {
      id: "1",
      scannedAt: "2026-12-01T18:00:00.000Z",
      payload: "duna:fan-ticket:abc",
    });
    expect(kept).toMatchObject({
      state: "pending",
      payload: "duna:fan-ticket:abc",
    });
  });

  it("another club's pass is not for here; other refusals keep Duna's words", () => {
    expect(
      failureResult("fan-ticket", new Error("Ticket not found."), "NOT_FOUND"),
    ).toMatchObject({
      outcome: "wrong",
      headline: "Pass not found for this club",
      detail: "Ticket not found. No entry granted.",
    });
    expect(
      failureResult("player-check-in", new Error("No."), "FORBIDDEN").outcome,
    ).toBe("wrong");
    expect(
      failureResult("player-check-in", new Error("Scanning is closed."), "X"),
    ).toMatchObject({ outcome: "refused", detail: "Scanning is closed." });
    expect(notLiveResult("fan-ticket").outcome).toBe("refused");
  });
});

describe("the scans kept on this phone", () => {
  it("keeps the code only while a scan waits", () => {
    const done = ledgerEntry(
      ticketResult({
        accepted: true,
        duplicate: false,
        ticketStatus: "scanned",
      }),
      { id: "1", scannedAt: "2026-12-01T18:00:00.000Z", payload: "secret" },
    );
    expect(done.payload).toBeUndefined();
    expect(done.state).toBe("accepted");
    expect(JSON.stringify(done)).not.toContain("secret");
  });

  it("reads older rows and drops what is not a row", () => {
    const stored = JSON.stringify([
      {
        id: "a",
        mode: "ticket-validator",
        state: "rejected",
        headline: "Player already checked in",
        detail: "",
        scannedAt: "2026-12-01T18:00:00.000Z",
      },
      {
        id: "b",
        mode: "fan-ticket",
        state: "rejected",
        headline: "Ticket not valid",
      },
      "nonsense",
      null,
    ]);
    const ledger = readLedger(stored);
    expect(ledger.map((entry) => entry.mode)).toEqual([
      "player-check-in",
      "fan-ticket",
    ]);
    expect(ledger.map(outcomeOf)).toEqual(["already", "refused"]);
    expect(readLedger("not json")).toEqual([]);
    expect(readLedger(null)).toEqual([]);
    expect(readLedger("{}")).toEqual([]);
  });

  it("counts accepted, not admitted and waiting", () => {
    const row = (state: "accepted" | "rejected" | "pending", id: string) => ({
      id,
      mode: "fan-ticket" as const,
      state,
      headline: "x",
      detail: "",
      scannedAt: "2026-12-01T18:00:00.000Z",
    });
    expect(
      ledgerTotals([
        row("accepted", "1"),
        row("rejected", "2"),
        row("rejected", "3"),
        row("pending", "4"),
      ]),
    ).toEqual({ accepted: 1, rejected: 2, pending: 1 });
    expect(stateOf("already")).toBe("rejected");
    expect(stateOf("wrong")).toBe("rejected");
  });

  it("a typed code stays in the field unless Duna took it", () => {
    expect(clearsTyped("accepted")).toBe(true);
    expect(clearsTyped("already")).toBe(true);
    expect(clearsTyped("wrong")).toBe(false);
    expect(clearsTyped("refused")).toBe(false);
    expect(clearsTyped("pending")).toBe(false);
  });
});

describe("smart check-in (operator.checkIn)", () => {
  const person = { id: "p1", displayName: "Noa Williams" };
  const match = (
    overrides: Partial<CheckInAnswerMatch> = {},
  ): CheckInAnswerMatch => ({
    target: { kind: "catalog-session", id: "s1" },
    title: "Morning skills class",
    startsAt: "2026-12-01T17:00:00.000Z",
    placeName: "Pier Courts",
    courtName: "Court 2",
    role: "player",
    state: "ready",
    blockers: [],
    ...overrides,
  });

  it("checks in without another tap when exactly one thing is ready", () => {
    const step = checkInStep({
      outcome: "matched",
      person,
      matches: [
        match(),
        match({
          target: { kind: "match", id: "m1" },
          state: "blocked",
          blockers: [{ code: "too-early" }],
        }),
      ],
    });
    expect(step).toEqual({
      kind: "confirm",
      playerName: "Noa Williams",
      choice: {
        personId: "p1",
        activityType: "catalog-session",
        activityId: "s1",
        participationId: "s1",
        title: "Morning skills class",
        startsAt: "2026-12-01T17:00:00.000Z",
        venueName: "Pier Courts · Court 2",
      },
    });
  });

  it("asks which one when more than one thing is ready", () => {
    const step = checkInStep({
      outcome: "matched",
      person,
      matches: [match(), match({ target: { kind: "member-entry", id: "o1" } })],
    });
    expect(step.kind).toBe("choose");
    expect(step.kind === "choose" && step.choices).toHaveLength(2);
  });

  it("says what is in the way, in words, and checks nobody in", () => {
    const step = checkInStep({
      outcome: "matched",
      person,
      matches: [
        match({
          state: "blocked",
          blockers: [{ code: "payment-owed" }, { code: "waiver-unsigned" }],
        }),
      ],
    });
    expect(step.kind === "result" && step.result).toMatchObject({
      outcome: "blocked",
      headline: "Noa Williams",
    });
    const detail = step.kind === "result" ? step.result.detail : "";
    expect(detail).toContain("Morning skills class · Pier Courts · Court 2");
    expect(detail).toContain("Payment is owed");
    expect(detail).toContain("waiver is not signed");
    expect(detail).toContain("Nobody was checked in");
    // A coach never sees an amount: the answer carries none to show.
    expect(detail).not.toMatch(/\$|\d+\.\d\d/);
    expect(OUTCOME_LOOK.blocked.label).toBe("Not checked in yet");
  });

  it("names every answer that has no person", () => {
    for (const outcome of [
      "not-found",
      "pass-revoked",
      "not-at-this-club",
      "not-on-your-sessions",
    ] as const) {
      const step = checkInStep({ outcome, matches: [] });
      expect(step.kind).toBe("result");
      expect(step.kind === "result" && step.result.headline).not.toBe("");
    }
    expect(
      checkInStep({ outcome: "matched", person, matches: [] }),
    ).toMatchObject({ result: { outcome: "wrong" } });
    expect(
      checkInStep({
        outcome: "matched",
        person,
        matches: [match({ state: "checked-in" })],
      }),
    ).toMatchObject({ result: { outcome: "already" } });
  });

  it("reads the confirm answer", () => {
    const choice = { title: "Morning skills class", activityType: "session" };
    expect(
      checkInConfirmResult({ status: "checked-in" }, "Noa Williams", choice),
    ).toMatchObject({ outcome: "accepted", headline: "Noa Williams" });
    expect(
      checkInConfirmResult({ status: "checked-in" }, "Theo Park", {
        title: "Coaching 3 sessions today",
        activityType: "staff-arrival",
      }).detail,
    ).toBe("Coaching 3 sessions today · arrival recorded");
    expect(
      checkInConfirmResult(
        { status: "already-checked-in" },
        "Noa Williams",
        choice,
      ).outcome,
    ).toBe("already");
    expect(
      checkInConfirmResult(
        {
          status: "refused",
          refusal: { message: "Something needs sorting before check-in." },
        },
        "Noa Williams",
        choice,
      ),
    ).toMatchObject({ outcome: "blocked" });
  });
});
