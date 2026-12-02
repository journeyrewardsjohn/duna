import type { CheckInMatch, CheckInResolve } from "@duna/api";
import { describe, expect, it } from "vitest";
import {
  autoConfirmMatch,
  blockerLine,
  cueFor,
  deskPlace,
  formatAmount,
  mayCheckIn,
  membershipWords,
  outcomeWords,
  startsWords,
  timeRange,
} from "./check-in-model";

const timeZone = "America/Los_Angeles";
const match = (overrides: Partial<CheckInMatch> = {}): CheckInMatch => ({
  target: {
    kind: "court-booking",
    id: "63000000-0000-4000-8000-000000000001",
  },
  label: "court-booking",
  title: "Court booking · Court 4",
  startsAt: "2026-12-02T01:00:00.000Z",
  endsAt: "2026-12-02T02:00:00.000Z",
  role: "player",
  booked: true,
  state: "ready",
  blockers: [],
  ...overrides,
});
const resolve = (overrides: Partial<CheckInResolve> = {}): CheckInResolve => ({
  outcome: "matched",
  person: {
    id: "10000000-0000-4000-8000-000000000012",
    displayName: "Noa Williams",
    isJunior: false,
  },
  matches: [match()],
  canOverride: true,
  canBook: true,
  settings: {
    opensMinutesBefore: 60,
    closesMinutesAfterEnd: 0,
    autoConfirm: false,
    autoConfirmSeconds: 3,
    selfCheckIn: false,
    arrivalCheckIn: true,
    arrivalRadiusMeters: 150,
  },
  resolvedAt: "2026-12-02T00:40:00.000Z",
  ...overrides,
});
const owed = match({
  state: "blocked",
  blockers: [{ code: "payment-owed", message: "Payment owed." }],
});
const options = {
  personId: "10000000-0000-4000-8000-000000000012",
  timeZone,
  opensMinutesBefore: 60,
};

describe("the cue for a scan", () => {
  it("is silent for a ready match until it is confirmed", () => {
    expect(cueFor(resolve())).toBeUndefined();
  });
  it("asks for attention when blocked or not booked", () => {
    expect(cueFor(resolve({ matches: [owed] }))).toBe("attention");
    expect(cueFor(resolve({ matches: [] }))).toBe("attention");
  });
  it("says not found for every answer without a person", () => {
    for (const outcome of [
      "not-found",
      "pass-revoked",
      "not-at-this-club",
      "not-on-your-sessions",
    ] as const) {
      expect(cueFor(resolve({ outcome, person: undefined, matches: [] }))).toBe(
        "not-found",
      );
      expect(outcomeWords(outcome).title).not.toBe("");
    }
  });
});

describe("auto-confirm", () => {
  const on = { ...resolve().settings, autoConfirm: true };
  it("is off by default", () => {
    expect(autoConfirmMatch(resolve())).toBeUndefined();
  });
  it("needs exactly one ready match", () => {
    expect(autoConfirmMatch(resolve({ settings: on }))?.title).toBe(
      "Court booking · Court 4",
    );
    expect(
      autoConfirmMatch(resolve({ settings: on, matches: [match(), owed] })),
    ).toBeDefined();
    expect(
      autoConfirmMatch(
        resolve({
          settings: on,
          matches: [
            match(),
            match({ target: { kind: "match", id: owed.target.id } }),
          ],
        }),
      ),
    ).toBeUndefined();
    expect(
      autoConfirmMatch(resolve({ settings: on, matches: [owed] })),
    ).toBeUndefined();
  });
});

describe("what a blocker says", () => {
  it("says the amount only when the answer carries one", () => {
    const withAmount = blockerLine(
      owed.blockers[0]!,
      { ...owed, payment: { amountMinor: 2000, currency: "USD" } },
      options,
    );
    expect(withAmount.words).toBe("$20 owed");
    const without = blockerLine(
      owed.blockers[0]!,
      { ...owed, payment: {} },
      options,
    );
    expect(without.words).toBe("Payment owed");
    expect(without.href).toBeUndefined();
    expect(formatAmount(2050, "USD")).toBe("$20.50");
  });

  it("opens the desk payment that already exists, for roles offered it", () => {
    const line = blockerLine(
      {
        code: "payment-owed",
        message: "Payment owed.",
        action: {
          kind: "take-payment",
          scheduleSource: "court-booking",
          scheduleItemId: owed.target.id,
          localDate: "2026-12-01",
        },
      },
      owed,
      options,
    );
    expect(line.todo).toBe("Take payment");
    expect(line.href).toBe(
      `/schedule?date=2026-12-01&open=${encodeURIComponent(`court-booking:${owed.target.id}`)}`,
    );
  });

  it("gives the member a code to sign the waiver on their own phone", () => {
    const line = blockerLine(
      {
        code: "waiver-unsigned",
        message: "Waiver not signed.",
        action: {
          kind: "sign-waiver",
          url: "https://duna.coach/waivers/complete?x=1",
          documentTitle: "Club waiver",
        },
      },
      owed,
      options,
    );
    expect(line.words).toBe("Waiver not signed");
    expect(line.qr).toEqual({
      url: "https://duna.coach/waivers/complete?x=1",
      label: "Sign Club waiver",
    });
  });

  it("says when check-in opens, and where to renew", () => {
    expect(
      blockerLine({ code: "too-early", message: "" }, owed, options).todo,
    ).toBe("Check-in opens at 4:00 PM.");
    expect(
      blockerLine(
        {
          code: "membership-lapsed",
          message: "",
          action: { kind: "renew-membership" },
        },
        owed,
        options,
      ).href,
    ).toBe(`/people/${options.personId}/memberships`);
    expect(
      blockerLine({ code: "desk-hold", message: "" }, owed, options).words,
    ).not.toMatch(/pay|owe/i);
  });
});

describe("words", () => {
  it("writes times in the club's zone", () => {
    expect(timeRange(match(), timeZone)).toMatch(/5:00\s*–\s*6:00\s*PM/);
    const now = Date.parse("2026-12-02T00:40:00.000Z");
    expect(startsWords(match(), now, timeZone)).toBe("Starts in 20 min");
    expect(startsWords(match(), now + 30 * 60_000, timeZone)).toBe(
      "Started 10 min ago",
    );
    expect(startsWords(match(), now - 4 * 3_600_000, timeZone)).toBe(
      "Starts at 5:00 PM",
    );
    expect(startsWords(match(), now + 3 * 3_600_000, timeZone)).toBe(
      "Ended at 6:00 PM",
    );
  });

  it("names the membership state", () => {
    expect(membershipWords({ state: "active", planName: "Sand Club" })).toEqual(
      { words: "Sand Club · active", tone: "positive" },
    );
    expect(membershipWords({ state: "lapsed" }).tone).toBe("warning");
    expect(membershipWords(undefined).words).toBe("No membership");
    expect(membershipWords({ state: "staff" }).words).toBe("Staff");
  });
});

describe("who may open the station", () => {
  it("the desk and a coach, never a scorekeeper or an accountant", () => {
    expect(mayCheckIn(["*"])).toBe(true);
    expect(mayCheckIn(["sessions:read", "sessions:write"])).toBe(true);
    expect(mayCheckIn(["sessions:read", "members:read"])).toBe(true);
    expect(mayCheckIn(["sessions:read", "matches:score"])).toBe(false);
    expect(mayCheckIn(["sessions:read", "payments:read"])).toBe(false);
  });
});

describe("where the desk is", () => {
  const places = [{ id: "a" }, { id: "b" }];
  it("sends the remembered place only when the club has several and still has it", () => {
    expect(deskPlace(places, "b")).toBe("b");
    expect(deskPlace(places, "gone")).toBeUndefined();
    expect(deskPlace(places, null)).toBeUndefined();
    expect(deskPlace([{ id: "a" }], "a")).toBeUndefined();
    expect(deskPlace([], "a")).toBeUndefined();
  });
});
