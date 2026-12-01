import { describe, expect, it } from "vitest";
import {
  bookingDoors,
  creditChange,
  purchaseConfirmation,
} from "./purchase-confirmation";

const lesson = {
  id: "lesson",
  type: "service",
  subtype: "private-lesson",
  title: "Private lesson",
  allowCredits: true,
};
const group = {
  id: "group",
  type: "service",
  subtype: "group-lesson",
  title: "Small group",
};
const membership = {
  id: "member",
  type: "plan",
  subtype: "membership",
  title: "Academy Membership",
  shortSummary: "Train with us all year.",
};
const pack = {
  id: "pack",
  type: "plan",
  subtype: "credit-pack",
  title: "10 credits",
};
const venue = { id: "venue", name: "Pier courts", courtCount: 4 };
const club = { catalog: [group, lesson, membership, pack], venues: [venue] };

describe("the Book block", () => {
  it("is private lesson, small group, court, in that order, only when offered", () => {
    expect(bookingDoors(club).map((door) => door.kind)).toEqual([
      "private-lesson",
      "small-group",
      "court",
    ]);
    expect(
      bookingDoors({ catalog: [group], venues: [] }).map((door) => door.kind),
    ).toEqual(["small-group"]);
    expect(
      bookingDoors({
        catalog: [{ ...lesson, visibility: "private" }],
        venues: [{ ...venue, courtCount: 0 }],
      }),
    ).toEqual([]);
  });
});

describe("every confirmation ends where the purchase is used", () => {
  it("a membership says what it unlocks, in the club's words, with one next action", () => {
    expect(
      purchaseConfirmation({
        item: membership,
        club,
        includes: ["Member pricing", "Priority booking", "a", "b", "c"],
      }),
    ).toEqual({
      heading: "You're a member",
      lines: [
        "Train with us all year.",
        "Member pricing",
        "Priority booking",
        "a",
        "b",
      ],
      next: {
        kind: "open-item",
        itemId: "lesson",
        label: "Book a private lesson",
      },
    });
  });

  it("a session with a time ends on the booking; one without, on picking a time", () => {
    expect(
      purchaseConfirmation({
        item: group,
        club,
        membership,
        occurrence: {
          startsAt: "2026-12-10T17:00:00.000Z",
          endsAt: "2026-12-10T18:00:00.000Z",
          label: "Thu, Dec 10, 5:00 PM",
        },
      }),
    ).toMatchObject({
      heading: "You're booked",
      lines: [
        "Small group · Thu, Dec 10, 5:00 PM",
        "You're a member: Academy Membership is active.",
      ],
      next: { kind: "booking" },
    });
    expect(purchaseConfirmation({ item: lesson, club }).next).toEqual({
      kind: "pick-time",
      itemId: "lesson",
      label: "Pick a time",
    });
  });

  it("credits lead back to the purchase they were for, else to something to book", () => {
    expect(
      purchaseConfirmation({ item: pack, club, returnTo: lesson }).next,
    ).toEqual({
      kind: "resume-purchase",
      itemId: "lesson",
      label: "Continue with Private lesson",
    });
    expect(purchaseConfirmation({ item: pack, club }).next).toEqual({
      kind: "open-item",
      itemId: "lesson",
      label: "Use them: Private lesson",
    });
  });

  it("never ends without a next step, even at a club with nothing to book", () => {
    const empty = { catalog: [], venues: [] };
    for (const item of [lesson, group, membership, pack]) {
      expect(purchaseConfirmation({ item, club: empty }).next.label).not.toBe(
        "",
      );
    }
    expect(
      purchaseConfirmation({
        item: { ...pack, subtype: "gift-card", type: "good" },
        club: { catalog: [], venues: [venue] },
      }).next,
    ).toEqual({ kind: "book-court", venueId: "venue", label: "Book a court" });
  });
});

describe("a credit balance that changed", () => {
  it("rolls from the old number to the server's new one with +N", () => {
    expect(creditChange({ before: 2, after: 12 })).toEqual({
      before: 2,
      after: 12,
      added: "+10 credits",
    });
    expect(creditChange({ before: 0, after: 1 })?.added).toBe("+1 credit");
  });
  it("says nothing when the balance is unknown or unchanged, and no plus when it fell", () => {
    expect(creditChange({ before: undefined, after: 12 })).toBeUndefined();
    expect(creditChange({ before: 5, after: 5 })).toBeUndefined();
    expect(creditChange({ before: 5, after: 2 })).toEqual({
      before: 5,
      after: 2,
    });
  });
});
