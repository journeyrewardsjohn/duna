import { describe, expect, it } from "vitest";
import {
  SHARED_BOOKING_DEFAULTS,
  decideOpenMatchCourt,
  joinRequestOutcome,
  juniorDisplayName,
  lateShareWindowEnd,
  mayVoteOnJoinRequest,
  normalizeSharedBookingSettings,
  openMatchReleaseHours,
  outsideRatingRange,
  ownerGuaranteeCapMinor,
  ownerGuaranteeConsentText,
  withinOwnerCap,
  ownerRefundDueMinor,
  requiredPlayersForFormat,
  settlementAmount,
  shareDeadline,
  shareReminderSchedule,
} from "./shared-bookings";

const settings = SHARED_BOOKING_DEFAULTS;
const zone = "America/Los_Angeles";
const at = (iso: string) => new Date(iso);

describe("shared payment", () => {
  it("sets the deadline two hours after the scheduled end and the late window seven days after that", () => {
    const deadline = shareDeadline(at("2026-12-12T03:00:00Z"));
    expect(deadline.toISOString()).toBe("2026-12-12T05:00:00.000Z");
    expect(lateShareWindowEnd(deadline).toISOString()).toBe(
      "2026-12-19T05:00:00.000Z",
    );
  });

  it("caps the owner at every share that is not their own", () => {
    expect(
      ownerGuaranteeCapMinor({ totalMinor: 8001, ownerShareMinor: 2001 }),
    ).toBe(6000);
    // With tax estimated at booking, the one figure is all in.
    expect(
      ownerGuaranteeCapMinor({
        totalMinor: 8000,
        ownerShareMinor: 2000,
        estimatedTaxMinor: 495,
      }),
    ).toBe(6495);
    expect(
      withinOwnerCap({ amountMinor: 6000, taxMinor: 495, capMinor: 6495 }),
    ).toBe(true);
    expect(
      withinOwnerCap({ amountMinor: 6000, taxMinor: 496, capMinor: 6495 }),
    ).toBe(false);
  });

  it("charges only unpaid shares and never more than the cap", () => {
    const shares = [
      { participantId: "a", shareMinor: 2000, paid: true },
      { participantId: "b", shareMinor: 2000, paid: false },
      { participantId: "c", shareMinor: 2000, paid: false },
      { participantId: "d", shareMinor: 0, paid: false },
    ];
    expect(settlementAmount({ shares, capMinor: 6000 })).toMatchObject({
      amountMinor: 4000,
      overCap: false,
    });
    expect(settlementAmount({ shares, capMinor: 3000 })).toMatchObject({
      amountMinor: 3000,
      overCap: true,
    });
    expect(
      settlementAmount({
        shares: shares.map((share) => ({ ...share, paid: true })),
        capMinor: 6000,
      }).amountMinor,
    ).toBe(0);
  });

  it("refunds the owner exactly what late payers paid", () => {
    expect(
      ownerRefundDueMinor({
        chargedMinor: 4000,
        refundedMinor: 0,
        stillUnpaidCoveredMinor: 2000,
      }),
    ).toBe(2000);
    expect(
      ownerRefundDueMinor({
        chargedMinor: 4000,
        refundedMinor: 2000,
        stillUnpaidCoveredMinor: 2000,
      }),
    ).toBe(0);
  });

  it("schedules five reminders for an evening booking made days ahead", () => {
    // 6:00 PM to 7:30 PM Pacific on 11 December.
    const schedule = shareReminderSchedule({
      invitedAt: at("2026-12-08T20:00:00Z"),
      startsAt: at("2026-12-12T02:00:00Z"),
      endsAt: at("2026-12-12T03:30:00Z"),
      timeZone: zone,
    });
    expect(schedule.map((reminder) => reminder.kind)).toEqual([
      "invited",
      "day-of",
      "before-start",
      "ended",
      "final",
    ]);
    // 9:00 AM Pacific on the day; one hour before; at the end; 9:00 PM.
    expect(schedule.map((reminder) => reminder.at.toISOString())).toEqual([
      "2026-12-08T20:00:00.000Z",
      "2026-12-11T17:00:00.000Z",
      "2026-12-12T01:00:00.000Z",
      "2026-12-12T03:30:00.000Z",
      "2026-12-12T05:00:00.000Z",
    ]);
  });

  it("uses the evening before for a morning booking and respects quiet hours except for the final reminder", () => {
    // 8:00 AM to 9:00 AM Pacific on 12 December.
    const morning = shareReminderSchedule({
      invitedAt: at("2026-12-08T20:00:00Z"),
      startsAt: at("2026-12-12T16:00:00Z"),
      endsAt: at("2026-12-12T17:00:00Z"),
      timeZone: zone,
    });
    // 6:00 PM the evening before; 7:00 AM is in quiet hours and is dropped.
    expect(
      morning.map((reminder) => [reminder.kind, reminder.at.toISOString()]),
    ).toEqual([
      ["invited", "2026-12-08T20:00:00.000Z"],
      ["day-of", "2026-12-12T02:00:00.000Z"],
      ["ended", "2026-12-12T17:00:00.000Z"],
      ["final", "2026-12-12T18:30:00.000Z"],
    ]);
    // 9:00 PM to 10:30 PM Pacific: the end is in quiet hours, the final
    // reminder (midnight) is still sent.
    const late = shareReminderSchedule({
      invitedAt: at("2026-12-08T20:00:00Z"),
      startsAt: at("2026-12-12T05:00:00Z"),
      endsAt: at("2026-12-12T06:30:00Z"),
      timeZone: zone,
    });
    expect(late.map((reminder) => reminder.kind)).toEqual([
      "invited",
      "day-of",
      "before-start",
      "final",
    ]);
  });

  it("drops reminders whose moment has passed when the invitation is sent late", () => {
    const schedule = shareReminderSchedule({
      invitedAt: at("2026-12-12T01:45:00Z"),
      startsAt: at("2026-12-12T02:00:00Z"),
      endsAt: at("2026-12-12T03:30:00Z"),
      timeZone: zone,
    });
    expect(schedule.map((reminder) => reminder.kind)).toEqual([
      "invited",
      "ended",
      "final",
    ]);
  });

  it("states the cap and the deadline in the consent text", () => {
    const text = ownerGuaranteeConsentText({
      capMinor: 6000,
      currency: "USD",
      deadline: at("2026-12-12T05:00:00Z"),
      timeZone: zone,
    });
    expect(text).toContain("at most $60.00 in total, including any sales tax");
    expect(text).toContain("9:00 PM");
    expect(text).toContain("charged to my saved payment method");
  });

  it("clamps club settings and keeps their order sensible", () => {
    expect(normalizeSharedBookingSettings(undefined)).toEqual(settings);
    expect(
      normalizeSharedBookingSettings({
        graceHours: 9999,
        halfHoldHours: 2,
        lastSeatHoldHours: 6,
        autoCancelHours: 12,
      }),
    ).toMatchObject({
      graceHours: 168,
      halfHoldHours: 6,
      lastSeatHoldHours: 6,
      autoCancelHours: 6,
    });
  });
});

describe("join requests", () => {
  const base = {
    ownerPersonId: "owner",
    requesterPersonId: "asker",
    confirmedPersonIds: ["owner", "p1", "p2", "p3"],
  };
  const vote = (personId: string, value: "approve" | "decline") => ({
    personId,
    vote: value,
  });

  it("lets the owner decide alone, either way", () => {
    expect(
      joinRequestOutcome({ ...base, votes: [vote("owner", "approve")] }),
    ).toMatchObject({ outcome: "approved", decidedBy: "owner" });
    expect(
      joinRequestOutcome({
        ...base,
        votes: [vote("p1", "approve"), vote("owner", "decline")],
      }),
    ).toMatchObject({ outcome: "declined", decidedBy: "owner" });
  });

  it("needs two confirmed players who agree", () => {
    expect(
      joinRequestOutcome({ ...base, votes: [vote("p1", "approve")] }),
    ).toMatchObject({ outcome: "pending", approvals: 1 });
    expect(
      joinRequestOutcome({
        ...base,
        votes: [vote("p1", "approve"), vote("p2", "approve")],
      }),
    ).toMatchObject({ outcome: "approved", decidedBy: "players" });
    expect(
      joinRequestOutcome({
        ...base,
        votes: [
          vote("p1", "approve"),
          vote("p2", "decline"),
          vote("p3", "decline"),
        ],
      }),
    ).toMatchObject({ outcome: "declined", decidedBy: "players" });
  });

  it("ignores the requester, strangers and repeat votes; the first decision reached wins", () => {
    expect(
      joinRequestOutcome({
        ...base,
        votes: [
          vote("asker", "approve"),
          vote("stranger", "approve"),
          vote("p1", "approve"),
          vote("p1", "approve"),
        ],
      }),
    ).toMatchObject({ outcome: "pending", approvals: 1 });
    expect(
      joinRequestOutcome({
        ...base,
        votes: [
          vote("p1", "approve"),
          vote("p2", "approve"),
          vote("owner", "decline"),
        ],
      }).outcome,
    ).toBe("approved");
    expect(mayVoteOnJoinRequest({ ...base, voterPersonId: "asker" })).toBe(
      false,
    );
    expect(mayVoteOnJoinRequest({ ...base, voterPersonId: "p2" })).toBe(true);
    expect(mayVoteOnJoinRequest({ ...base, voterPersonId: "stranger" })).toBe(
      false,
    );
  });

  it("knows when a rating is outside the range and shortens a junior's name", () => {
    expect(outsideRatingRange({ rating: 2.9, minimum: 3, maximum: 4 })).toBe(
      true,
    );
    expect(outsideRatingRange({ rating: 3.5, minimum: 3, maximum: 4 })).toBe(
      false,
    );
    expect(
      outsideRatingRange({ rating: 9, minimum: null, maximum: null }),
    ).toBe(false);
    expect(juniorDisplayName("Maya Alvarez Ortiz")).toBe("Maya O.");
  });
});

describe("open match courts", () => {
  const startsAt = at("2026-12-12T18:00:00Z");
  const hoursBefore = (hours: number) =>
    new Date(startsAt.getTime() - hours * 3_600_000);
  const decide = (
    overrides: Partial<Parameters<typeof decideOpenMatchCourt>[0]>,
  ) =>
    decideOpenMatchCourt({
      now: hoursBefore(48),
      startsAt,
      required: 4,
      confirmed: 1,
      holdsCourt: false,
      everHeld: false,
      courtAvailable: true,
      settings,
      ...overrides,
    });

  it("reads the players a format needs", () => {
    expect(requiredPlayersForFormat("2s")).toBe(4);
    expect(requiredPlayersForFormat("4s")).toBe(8);
    expect(requiredPlayersForFormat("6s")).toBe(12);
    expect(requiredPlayersForFormat("custom", 10)).toBe(10);
  });

  it("scales the release time by format", () => {
    const hours = (required: number, confirmed: number) =>
      openMatchReleaseHours({ required, confirmed, settings });
    expect([1, 2, 3, 4].map((count) => hours(4, count))).toEqual([
      "not-held",
      12,
      4,
      "locked",
    ]);
    expect(hours(8, 3)).toBe("not-held");
    expect(hours(8, 4)).toBe(12);
    expect(hours(8, 5)).toBeCloseTo(9.333, 2);
    expect(hours(8, 6)).toBeCloseTo(6.667, 2);
    expect(hours(8, 7)).toBe(4);
    expect(hours(12, 5)).toBe("not-held");
    expect(hours(12, 6)).toBe(12);
    expect(hours(12, 11)).toBe(4);
    expect(hours(2, 1)).toBe("not-held");
  });

  it("does not hold a court for one player", () => {
    expect(decide({ confirmed: 1 })).toMatchObject({
      state: "not-held",
      playersNeeded: 3,
      playersToHold: 1,
    });
  });

  it("holds with half the players until 12 hours before, then releases", () => {
    expect(decide({ confirmed: 2, holdsCourt: true })).toMatchObject({
      state: "held",
      holdUntil: hoursBefore(12),
      playersNeeded: 2,
    });
    expect(
      decide({
        confirmed: 2,
        holdsCourt: true,
        everHeld: true,
        now: hoursBefore(12),
      }),
    ).toMatchObject({ state: "released", playersToHold: 1 });
  });

  it("holds one short until 4 hours before, then only a full match takes a court", () => {
    expect(
      decide({ confirmed: 3, holdsCourt: true, now: hoursBefore(5) }),
    ).toMatchObject({ state: "held", holdUntil: hoursBefore(4) });
    expect(
      decide({
        confirmed: 3,
        holdsCourt: false,
        everHeld: true,
        now: hoursBefore(3),
      }),
    ).toMatchObject({ state: "released", playersToHold: 1, playersNeeded: 1 });
  });

  it("locks when full, and re-takes a free court after a release", () => {
    expect(decide({ confirmed: 4, holdsCourt: true })).toMatchObject({
      state: "locked",
    });
    expect(
      decide({
        confirmed: 4,
        holdsCourt: false,
        everHeld: true,
        now: hoursBefore(2),
      }),
    ).toMatchObject({ state: "locked" });
  });

  it("cancels when every court is taken by others or it is not full an hour before", () => {
    expect(
      decide({
        confirmed: 3,
        holdsCourt: false,
        everHeld: true,
        courtAvailable: false,
        now: hoursBefore(3),
      }),
    ).toMatchObject({ state: "cancelled", cancelReason: "no-court" });
    expect(
      decide({
        confirmed: 4,
        holdsCourt: false,
        courtAvailable: false,
        now: hoursBefore(2),
      }),
    ).toMatchObject({ state: "cancelled", cancelReason: "no-court" });
    expect(
      decide({ confirmed: 3, holdsCourt: false, now: hoursBefore(1) }),
    ).toMatchObject({ state: "cancelled", cancelReason: "not-full" });
    expect(
      decide({ confirmed: 3, holdsCourt: false, now: hoursBefore(1.01) }).state,
    ).toBe("not-held");
  });

  it("never frees or cancels a private booking opened to the public", () => {
    expect(
      decide({
        confirmed: 1,
        holdsCourt: true,
        privateOrigin: true,
        now: hoursBefore(0.5),
      }),
    ).toMatchObject({ state: "locked", playersNeeded: 3 });
  });
});
