import { describe, expect, it } from "vitest";
import type { BookingSummary } from "@duna/core";
import { buildPlans, cancelLine, peopleLine, planPeople } from "./plans-model";

const player = { id: "me", displayName: "Mara Lewis" };
const now = Date.parse("2026-11-28T18:00:00.000Z");
const zone = "America/Los_Angeles";

function booking(overrides: Partial<BookingSummary>): BookingSummary {
  return {
    id: "b1",
    title: "Golden Hour 4s",
    kind: "pickup",
    startsAt: "2026-11-29T01:00:00.000Z",
    endsAt: "2026-11-29T02:30:00.000Z",
    venueName: "Hermosa Beach Pier Courts",
    status: "confirmed",
    amount: { amountMinor: 0, currency: "USD" },
    participantNames: ["Mara Lewis", "Theo Park"],
    ...overrides,
  };
}

describe("buildPlans", () => {
  it("puts the soonest future plan first and keeps past plans, newest first", () => {
    const model = buildPlans({
      bookings: [
        booking({
          id: "later",
          startsAt: "2026-12-03T01:00:00.000Z",
          endsAt: "2026-12-03T02:00:00.000Z",
        }),
        booking({ id: "soon" }),
        booking({
          id: "old",
          startsAt: "2026-11-20T01:00:00.000Z",
          endsAt: "2026-11-20T02:00:00.000Z",
        }),
        booking({
          id: "older",
          startsAt: "2026-11-10T01:00:00.000Z",
          endsAt: "2026-11-10T02:00:00.000Z",
        }),
      ],
      player,
      now,
      timeZone: zone,
    });
    expect(model.next?.bookingId).toBe("soon");
    expect(model.upcoming.map((item) => item.bookingId)).toEqual(["later"]);
    expect(model.past.map((item) => item.bookingId)).toEqual(["old", "older"]);
    expect(model.past[0]?.when).toMatch(/^Played /);
    expect(model.next?.day).toBe("Today");
  });

  it("is empty, not invented, with no bookings", () => {
    expect(buildPlans({ bookings: [], player, now, timeZone: zone })).toEqual({
      next: null,
      upcoming: [],
      past: [],
    });
  });
});

describe("planPeople", () => {
  it("always shows the signed-in player first, once", () => {
    const people = planPeople(booking({}), player);
    expect(people.map((person) => [person.name, person.me])).toEqual([
      ["Mara Lewis", true],
      ["Theo Park", false],
    ]);
  });

  it("adds the player when the booking lists only others, and drops cancelled people", () => {
    const people = planPeople(
      booking({
        participantNames: [],
        participants: [
          {
            id: "1",
            personId: "p2",
            displayName: "Theo Park",
            status: "confirmed",
            avatarUrl: "https://example.test/t.jpg",
          },
          {
            id: "2",
            personId: "p3",
            displayName: "Elena Torres",
            status: "cancelled",
          },
        ],
      }),
      player,
    );
    expect(people.map((person) => person.name)).toEqual([
      "Mara Lewis",
      "Theo Park",
    ]);
    expect(people[1]?.photoUrl).toBe("https://example.test/t.jpg");
  });
});

describe("cancelLine", () => {
  it("says free only when nothing was paid", () => {
    expect(
      cancelLine(
        booking({
          cancellationDeadline: "2026-11-29T01:00:00.000Z",
          paymentStatus: "free",
        }),
        now,
        zone,
      ),
    ).toMatch(/^Free to cancel until Today, 5:00/);
    expect(
      cancelLine(
        booking({
          cancellationDeadline: "2026-11-29T01:00:00.000Z",
          paymentStatus: "paid",
          amount: { amountMinor: 4800, currency: "USD" },
        }),
        now,
        zone,
      ),
    ).toMatch(/^Cancel until .*organiser's policy$/);
  });

  it("is honest when there is no deadline, it has passed, or the booking cannot be cancelled", () => {
    expect(cancelLine(booking({}), now, zone)).toBe(
      "Cancellation terms are on the booking",
    );
    expect(
      cancelLine(
        booking({ cancellationDeadline: "2026-11-28T17:00:00.000Z" }),
        now,
        zone,
      ),
    ).toBe("Cancellation has closed");
    expect(cancelLine(booking({ canCancel: false }), now, zone)).toBe(
      "Cancellation has closed",
    );
  });
});

describe("peopleLine", () => {
  it("names a few and counts the rest", () => {
    const me = { id: "me", name: "Mara Lewis", me: true };
    const theo = { id: "t", name: "Theo Park", me: false };
    const elena = { id: "e", name: "Elena Torres", me: false };
    const noa = { id: "n", name: "Noa Williams", me: false };
    expect(peopleLine([me])).toBe("Just you so far");
    expect(peopleLine([me, theo, elena])).toBe("You, Theo and Elena");
    expect(peopleLine([me, theo, elena, noa])).toBe("You, Theo and 2 more");
  });
});
