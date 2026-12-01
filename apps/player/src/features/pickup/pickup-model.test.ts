import { describe, expect, it } from "vitest";
import {
  candidateLine,
  capacityForFormat,
  guestError,
  guestsThatFit,
  pickupReceipt,
  previewSentence,
  ratingRange,
  rosterFull,
  startIsPast,
  stepError,
} from "./pickup-model";

const now = new Date("2026-06-01T12:00:00Z").getTime();
const base = {
  title: "Saturday doubles",
  venueName: "Hermosa Pier",
  start: new Date(now + 3_600_000),
  capacity: 4,
  selectedCount: 0,
  guestCount: 0,
  now,
};

describe("hosting a pickup match", () => {
  it("holds each step until its rule is met", () => {
    expect(stepError({ ...base, step: 0, title: "ab" })).toBe(
      "Give the match a short, recognizable name.",
    );
    expect(stepError({ ...base, step: 0 })).toBeUndefined();
    expect(stepError({ ...base, step: 1, venueName: " " })).toBe(
      "Choose a valid place, day, and time.",
    );
    expect(stepError({ ...base, step: 1, start: new Date(now - 1) })).toBe(
      "Choose a future start time.",
    );
    expect(stepError({ ...base, step: 1 })).toBeUndefined();
    expect(
      stepError({ ...base, step: 2, selectedCount: 3, guestCount: 1 }),
    ).toBe("Remove a player or increase the match capacity.");
  });

  it("asks for a reserved court at a Duna venue before a place off Duna", () => {
    expect(stepError({ ...base, step: 1, venueId: "venue_1" })).toMatch(
      /Reserve a court first/,
    );
    expect(
      stepError({
        ...base,
        step: 1,
        venueId: "venue_1",
        courtBookingId: "booking_1",
      }),
    ).toBeUndefined();
  });

  it("knows a start that has passed", () => {
    expect(startIsPast(new Date(now - 60_000), now)).toBe(true);
    expect(startIsPast(new Date(now + 60_000), now)).toBe(false);
    expect(startIsPast(new Date("nope"), now)).toBe(false);
  });

  it("sizes the roster by format and keeps the host's place", () => {
    expect(capacityForFormat("2s")).toBe(4);
    expect(capacityForFormat("6s")).toBe(12);
    expect(capacityForFormat("king-queen")).toBe(8);
    expect(guestsThatFit(4, 2)).toBe(1);
    expect(guestsThatFit(4, 5)).toBe(0);
    expect(rosterFull(4, 2, 1)).toBe(true);
    expect(rosterFull(4, 1, 1)).toBe(false);
  });

  it("publishes a Sand Rating range only for a competitive match", () => {
    const range = { enabled: true, minimum: "2.50", maximum: "5.00" };
    expect(ratingRange({ ...range, matchType: "competitive" })).toEqual({
      ok: true,
      minimum: 2.5,
      maximum: 5,
    });
    expect(ratingRange({ ...range, matchType: "casual" })).toEqual({
      ok: true,
    });
    expect(
      ratingRange({ ...range, matchType: "competitive", maximum: "9" }),
    ).toEqual({
      ok: false,
      error: "Choose a Sand Rating range from 1.00 to 8.00.",
    });
  });

  it("refuses a guest without a full name or without a free place", () => {
    const guest = { capacity: 4, selectedCount: 1, guestCount: 0 };
    expect(guestError({ ...guest, givenName: "Mara", familyName: "" })).toBe(
      "Add the guest's first and last name.",
    );
    expect(
      guestError({ ...guest, givenName: "Mara", familyName: "Lewis" }),
    ).toBeUndefined();
    expect(
      guestError({
        ...guest,
        selectedCount: 3,
        givenName: "Mara",
        familyName: "Lewis",
      }),
    ).toBe("This match roster is full.");
  });

  it("restates the money exactly: free to join, and what the court cost", () => {
    expect(
      pickupReceipt({ format: "2s", matchType: "competitive", capacity: 4 }),
    ).toEqual([
      { label: "Format", value: "2S · Competitive" },
      { label: "Spots", value: "4 total" },
      { label: "Match fee", value: "Free in Duna" },
    ]);
    const paid = pickupReceipt({
      format: "king-queen",
      matchType: "casual",
      capacity: 8,
      court: { courtPaidMinor: 2400, courtPaymentMode: "split" },
    });
    expect(paid[3]?.label).toBe("Court, you paid");
    expect(paid[3]?.value).toContain("24");
  });

  it("says Sand Rating in two words and never a bare reliability number", () => {
    expect(
      candidateLine({
        rating: 4.5,
        reliabilityScore: 92,
        reliabilityLabel: "highly-reliable",
      }),
    ).toBe("Sand Rating 4.50 · 92% reliability");
    expect(
      candidateLine({ rating: 3, reliabilityLabel: "needs-context" }),
    ).toBe("Sand Rating 3.00 · needs context");
  });

  it("reads the player preview as one sentence", () => {
    expect(
      previewSentence({
        title: "",
        venueName: "",
        format: "2s",
        matchType: "casual",
        taken: 1,
        open: 3,
      }),
    ).toBe(
      "Player preview: Match not named yet. Place not chosen yet. Casual 2S. 1 in, 3 open",
    );
  });
});
