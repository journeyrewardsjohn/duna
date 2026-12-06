import { describe, expect, it } from "vitest";
import {
  sharedBookingRules,
  sharedBookingRulesKnowledge,
  sharedBookingRulesMarkdown,
} from "./shared-bookings-rules";
import { SHARED_BOOKING_DEFAULTS } from "./shared-bookings";

describe("the public rules", () => {
  const text = sharedBookingRulesMarkdown();

  it("state the numbers the server enforces", () => {
    expect(text).toContain("Until 2 hours after the booking's scheduled end");
    expect(text).toContain("30 minutes before the deadline");
    expect(text).toContain("They have 48 hours to do so");
    expect(text).toContain("for 7 days");
    expect(text).toContain(
      "Doubles (4 players): 2 players: until 12 hours before; 3 players: until 4 hours before.",
    );
    expect(text).toContain(
      "Fours (8 players): 4 players: until 12 hours before; 5 players: until 9 h 20 min before; 6 players: until 6 h 40 min before; 7 players: until 4 hours before.",
    );
    expect(text).toContain("still not full 1 hour before the start");
    expect(text).toContain('"1 of 2 approvals"');
  });

  it("follow a club's own settings", () => {
    const custom = sharedBookingRulesMarkdown({
      ...SHARED_BOOKING_DEFAULTS,
      graceHours: 24,
      halfHoldHours: 24,
      lastSeatHoldHours: 6,
      autoCancelHours: 2,
    });
    expect(custom).toContain("They have 24 hours to do so");
    expect(custom).toContain("2 players: until 24 hours before");
    expect(custom).toContain("still not full 2 hours before the start");
  });

  it("cover every part of the rule set and write Sand Rating as two words", () => {
    expect(sharedBookingRules().map((section) => section.id)).toEqual([
      "shared-payment",
      "reminders",
      "failed-charge",
      "cancelling",
      "join-requests",
      "open-matches",
    ]);
    expect(sharedBookingRulesKnowledge()).toContain("Sand Rating");
    expect(sharedBookingRulesKnowledge()).not.toMatch(/SandRating|sand rating/);
  });
});
