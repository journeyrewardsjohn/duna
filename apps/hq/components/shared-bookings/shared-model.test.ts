import { SHARED_BOOKING_DEFAULTS } from "@duna/core";
import {
  demoBalancesOwed,
  demoOperatorSharedBookings,
  resetDemoSharedBookings,
} from "@duna/core/demo/shared-bookings";
import { beforeEach, describe, expect, it } from "vitest";
import {
  adjustments,
  balanceSince,
  balanceWords,
  changedSettings,
  deskPayable,
  deskRecordWords,
  draftOf,
  draftProblems,
  graceField,
  isShared,
  mayHaveSplit,
  openMatchFields,
  rulePreview,
  settingsOf,
  settingsSummary,
  shareWords,
  showsPaidState,
  timerHint,
  timerProblem,
  waiveReasonProblem,
} from "./shared-model";

const now = new Date("2026-12-05T18:00:00.000Z");
const defaults = SHARED_BOOKING_DEFAULTS;

beforeEach(() => resetDemoSharedBookings());

describe("shared booking settings", () => {
  it("lists the grace period and the three open-match timers with the server's limits", () => {
    expect(graceField).toMatchObject({ key: "graceHours", min: 1, max: 168 });
    expect(openMatchFields.map((field) => field.key)).toEqual([
      "halfHoldHours",
      "lastSeatHoldHours",
      "autoCancelHours",
    ]);
    expect(timerHint(graceField, defaults)).toBe(
      "Duna’s default is 48 hours. Between 1 and 168.",
    );
    expect(timerHint(openMatchFields[2]!, defaults)).toBe(
      "Duna’s default is 1 hour. Between 1 and 24.",
    );
  });

  it("says what is wrong with a number", () => {
    expect(timerProblem(graceField, null)).toBe("Enter a number.");
    expect(timerProblem(graceField, 1.5)).toBe("Use whole hours.");
    expect(timerProblem(graceField, 0)).toBe("Between 1 and 168 hours.");
    expect(timerProblem(graceField, 24)).toBeUndefined();
    expect(draftProblems(draftOf(defaults))).toEqual({});
    expect(
      draftProblems({ ...draftOf(defaults), autoCancelHours: 99 }),
    ).toEqual({ autoCancelHours: "Between 1 and 24 hours." });
  });

  it("saves only what changed, as the server would keep it", () => {
    const draft = { ...draftOf(defaults), graceHours: 24 };
    const next = settingsOf(draft, defaults);
    expect(changedSettings(next, defaults)).toEqual({ graceHours: 24 });
    expect(changedSettings(defaults, defaults)).toEqual({});
    expect(adjustments(draft, next)).toEqual([]);
  });

  it("says when the save keeps the timers in order", () => {
    // Half the players can never hold for less time than one player short.
    const draft = {
      ...draftOf(defaults),
      halfHoldHours: 2,
      lastSeatHoldHours: 6,
    };
    const next = settingsOf(draft, defaults);
    expect(next.halfHoldHours).toBe(6);
    expect(adjustments(draft, next)).toHaveLength(1);
    expect(adjustments(draft, next)[0]).toContain("is saved as 6");
  });

  it("previews Duna's own sentences with the club's values, and only those a setting changes", () => {
    const preview = rulePreview({
      ...defaults,
      graceHours: 24,
      halfHoldHours: 10,
      autoCancelHours: 2,
    });
    const text = preview.map((entry) => entry.answer).join(" ");
    expect(preview.map((entry) => entry.question)).toEqual([
      "What if the owner's card is declined or needs approval?",
      "When is the court held, and when is it released?",
      "When is an open match cancelled?",
    ]);
    expect(text).toContain("They have 24 hours to do so");
    expect(text).toContain("held until 10 hours before the start");
    expect(text).toContain("still not full 2 hours before the start");
    // The same questions at the defaults: the list does not depend on the values.
    expect(rulePreview(defaults)).toHaveLength(3);
  });

  it("summarises the setting for the overview", () => {
    expect(settingsSummary(defaults)).toBe(
      "Shared payment on · 48 h to pay after a failed charge",
    );
    expect(settingsSummary({ ...defaults, sharedPaymentEnabled: false })).toBe(
      "Shared payment off · courts are paid in full",
    );
  });
});

describe("a booking's split, by what the server sent", () => {
  it("shows paid state and amounts to a role that may see money", () => {
    const [booking] = demoOperatorSharedBookings(now, {
      amounts: true,
      paidState: true,
    });
    expect(isShared(booking!)).toBe(true);
    expect(showsPaidState(booking!)).toBe(true);
    expect(booking!.shares.filter(deskPayable)).toHaveLength(2);
    expect(shareWords(booking!.shares[0]!.state)?.label).toBe("Share paid");
  });

  it("shows names only to a coach: no state, nothing to record", () => {
    const [booking] = demoOperatorSharedBookings(now, {
      amounts: false,
      paidState: false,
    });
    expect(showsPaidState(booking!)).toBe(false);
    expect(booking!.shares.some(deskPayable)).toBe(false);
    expect(
      booking!.shares.every((share) => share.shareMinor === undefined),
    ).toBe(true);
    expect(shareWords(booking!.shares[0]!.state)).toBeUndefined();
    expect(isShared({ ...booking!, rule: "full" })).toBe(false);
  });
});

describe("which schedule items are asked about", () => {
  it("asks for a real booking id and the demo court hire only", () => {
    expect(
      mayHaveSplit({
        id: "5b000000-0000-4000-8000-0000000000a1",
        source: "court-booking",
      }),
    ).toBe(true);
    expect(mayHaveSplit({ id: "not-an-id", source: "court-booking" })).toBe(
      false,
    );
    expect(mayHaveSplit({ id: "demo-2026-12-05-hire", source: "demo" })).toBe(
      true,
    );
    expect(mayHaveSplit({ id: "demo-2026-12-05-walkin", source: "demo" })).toBe(
      false,
    );
  });
});

describe("balances owed", () => {
  it("names each state and since when", () => {
    const [asked, owed] = demoBalancesOwed(now);
    expect(balanceWords(asked!.status).label).toBe("Asked to pay");
    expect(balanceWords(owed!.status).label).toBe("Owed");
    expect(balanceWords("waived").label).toBe("Waived");
    expect(balanceSince(owed!)).toBe(owed!.owedAt);
    expect(balanceSince(asked!)).toBe(asked!.bookingStartsAt);
  });

  it("needs a reason to waive", () => {
    expect(waiveReasonProblem("  ")).toBe("Say why in a few words.");
    expect(waiveReasonProblem("ok")).toBe("Say why in a few words.");
    expect(waiveReasonProblem("Club error at the desk")).toBeUndefined();
    expect(waiveReasonProblem("x".repeat(501))).toBe(
      "Keep it under 500 characters.",
    );
  });
});

describe("a share recorded at the desk", () => {
  const format = (amountMinor: number, currency: string) =>
    `${currency} ${(amountMinor / 100).toFixed(2)}`;

  it("names the server's one amount and who it is from", () => {
    expect(
      deskRecordWords({
        displayName: "Jonah K.",
        quote: {
          participantId: "p1",
          displayName: "Jonah Kim",
          amountMinor: 2000,
          currency: "USD",
          payable: true,
        },
        format,
      }),
    ).toEqual({
      line: "Record USD 20.00 from Jonah Kim",
      amount: "USD 20.00",
    });
  });

  it("shows no figure until the server has quoted one", () => {
    const words = deskRecordWords({ displayName: "Jonah Kim", format });
    expect(words).toEqual({ line: "Record Jonah Kim’s share as paid" });
    expect(words.line).not.toMatch(/\d/);
  });
});
