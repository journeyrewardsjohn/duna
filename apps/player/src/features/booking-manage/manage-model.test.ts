import { describe, expect, it } from "vitest";
import {
  attributionWords,
  invitationAction,
  invitationLine,
  mapImageUrl,
  paymentChip,
  pickupDraftCheck,
  pickupDraftFrom,
  placesConfirmedText,
  reportableParticipants,
  rosterDraftFrom,
  statusChip,
  statusLabel,
  teamComplete,
  type ManagedBooking,
} from "./manage-model";

const booking: ManagedBooking = {
  id: "booking_1",
  title: "Saturday doubles",
  kind: "pickup",
  startsAt: "2026-06-06T17:00:00Z",
  endsAt: "2026-06-06T18:30:00Z",
  venueName: "Hermosa Pier",
  status: "confirmed",
  amount: { amountMinor: 1250, currency: "USD" },
};

describe("managing a booking", () => {
  it("names the state, and says cancelled once it is", () => {
    expect(statusLabel("confirmed", false)).toBe("Registered");
    expect(statusLabel("needs-action", false)).toBe("Action needed");
    expect(statusLabel("waitlisted", true)).toBe("Booking cancelled");
    expect(statusChip("needs-action", false).tone).toBe("warn");
    expect(statusChip("confirmed", true)).toEqual({
      text: "Cancelled",
      tone: "neutral",
    });
  });

  it("shows the amount only beside paid and payment needed", () => {
    expect(paymentChip({ ...booking, paymentStatus: "free" }).text).toBe(
      "Free",
    );
    expect(paymentChip({ ...booking, paymentStatus: "paid" }).text).toBe(
      "Paid · $12.50",
    );
    expect(paymentChip({ ...booking, paymentStatus: "refunded" }).text).toBe(
      "Refunded",
    );
    expect(
      paymentChip({ ...booking, paymentStatus: "payment-required" }),
    ).toEqual({ text: "Payment needed · $12.50", tone: "warn" });
  });

  it("asks an invited player to pay only when the match costs", () => {
    const pickup = {
      capacity: 4,
      confirmedCount: 2,
      spotsRemaining: 2,
      waitlistEnabled: true,
      approvalRequired: false,
      visibility: "public" as const,
      canAddPlayers: true,
      isCreator: false,
    };
    const free = {
      ...booking,
      pickup: {
        ...pickup,
        pricePerPerson: { amountMinor: 0, currency: "USD" },
      },
    };
    const paid = {
      ...booking,
      addedBy: { personId: "p1", displayName: "Mara Lewis" },
      pickup: {
        ...pickup,
        pricePerPerson: { amountMinor: 800, currency: "USD" },
      },
    };
    expect(invitationLine(free)).toBe(
      "A player invited you. Confirm to claim an open place.",
    );
    expect(invitationAction(free)).toBe("Confirm my place");
    expect(invitationLine(paid)).toBe(
      "Mara Lewis invited you. Confirm and pay to claim an open place.",
    );
    expect(invitationAction(paid)).toBe("Confirm & pay $8.00");
  });

  it("keeps a hosted match's spots at or above who is confirmed", () => {
    const draft = pickupDraftFrom(booking);
    expect(pickupDraftCheck(draft, 0)).toEqual({ ok: true, capacity: 4 });
    expect(pickupDraftCheck({ ...draft, capacity: "3" }, 5)).toEqual({
      ok: false,
      error: "Use a title and venue, with 5–100 total spots.",
    });
    expect(pickupDraftCheck({ ...draft, title: " " }, 0).ok).toBe(false);
    expect(pickupDraftCheck({ ...draft, capacity: "101" }, 0).ok).toBe(false);
  });

  it("drafts the team without its captain", () => {
    const team = {
      divisionId: "d1",
      claimToken: "t",
      expectedTeamSize: 2,
      paymentMode: "self" as const,
      status: "open",
      roster: [
        {
          personId: "p1",
          displayName: "Mara Lewis",
          status: "captain" as const,
          paid: true,
          editable: false,
        },
        {
          inviteTarget: "theo@example.com",
          displayName: "theo@example.com",
          status: "invited" as const,
          paid: false,
          editable: true,
        },
      ],
    };
    expect(rosterDraftFrom({ ...booking, team })).toEqual([
      {
        inviteTarget: "theo@example.com",
        displayName: "theo@example.com",
        paid: false,
        editable: true,
      },
    ]);
  });

  it("reports attendance only for confirmed and checked-in players", () => {
    const participants = [
      { id: "a", personId: "p1", displayName: "A", status: "confirmed" },
      { id: "b", personId: "p2", displayName: "B", status: "invited" },
      { id: "c", personId: "p3", displayName: "C", status: "checked-in" },
    ];
    expect(
      reportableParticipants({ ...booking, participants }).map(
        (participant) => participant.id,
      ),
    ).toEqual(["a", "c"]);
  });

  it("says who manages a place someone else added or paid for", () => {
    expect(attributionWords(booking)).toBeUndefined();
    const addedBy = { personId: "p1", displayName: "Mara Lewis" };
    expect(attributionWords({ ...booking, addedBy })?.line).toBe(
      "Spot added by Mara Lewis",
    );
    expect(
      attributionWords({
        ...booking,
        addedBy,
        paidBy: { personId: "p2", displayName: "Theo Park" },
      })?.body,
    ).toBe(
      "Theo Park manages this paired booking. Ask them to change or cancel both places.",
    );
  });

  it("builds the map picture from coordinates before the address", () => {
    expect(mapImageUrl(booking, "https://duna.test")).toBeUndefined();
    expect(
      mapImageUrl(
        {
          ...booking,
          location: { label: "Pier", address: "1 Pier Ave" },
        },
        "https://duna.test",
      ),
    ).toBe("https://duna.test/api/places/map?address=1%20Pier%20Ave");
  });

  it("counts confirmed places in words", () => {
    expect(placesConfirmedText(0, false)).toBe("1 place is confirmed.");
    expect(placesConfirmedText(1, true)).toBe("1 free place is confirmed.");
    expect(placesConfirmedText(3, false)).toBe("3 places are confirmed.");
  });
});

describe("a team entry is complete", () => {
  const team = (
    statuses: readonly ("captain" | "selected" | "invited" | "claimed")[],
    expectedTeamSize = statuses.length,
  ): NonNullable<ManagedBooking["team"]> => ({
    divisionId: "division_1",
    claimToken: "token",
    expectedTeamSize,
    paymentMode: "self",
    status: "registered",
    roster: statuses.map((status, index) => ({
      personId: `person_${index}`,
      displayName: `Player ${index}`,
      status,
      paid: true,
      editable: status !== "captain",
    })),
  });

  it("only when everyone has taken their spot", () => {
    expect(
      teamComplete(team(["captain", "claimed", "claimed", "claimed"])),
    ).toBe(true);
    // An invitation not taken up, or a name only picked, does not count.
    expect(
      teamComplete(team(["captain", "claimed", "invited", "claimed"])),
    ).toBe(false);
    expect(teamComplete(team(["captain", "selected"]))).toBe(false);
    // Short of the division's size.
    expect(teamComplete(team(["captain", "claimed"], 4))).toBe(false);
    expect(teamComplete(team([], 0))).toBe(false);
  });
});
