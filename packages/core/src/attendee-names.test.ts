import { describe, expect, it } from "vitest";
import {
  attendeeProblem,
  bookingParticipant,
  bookingRosterName,
  catalogAttendeeNamePolicy,
  cleanAttendeeName,
  filledAttendees,
} from "./attendee-names";

const clinic = {
  type: "service",
  configuration: { sessionSchedule: { mode: "one-off" } },
};

describe("the names setting on a catalog item", () => {
  it("follows the organizer's choice", () => {
    expect(
      catalogAttendeeNamePolicy({
        ...clinic,
        configuration: { ...clinic.configuration, attendeeNames: "required" },
      }),
    ).toBe("required");
    expect(
      catalogAttendeeNamePolicy({
        type: "good",
        configuration: { attendeeNames: "optional" },
      }),
    ).toBe("optional");
  });

  it("asks without insisting for sessions saved before the setting", () => {
    expect(catalogAttendeeNamePolicy(clinic)).toBe("optional");
    expect(catalogAttendeeNamePolicy({ type: "good", configuration: {} })).toBe(
      "off",
    );
    expect(
      catalogAttendeeNamePolicy({
        ...clinic,
        configuration: { ...clinic.configuration, attendeeNames: "sometimes" },
      }),
    ).toBe("optional");
  });

  it("never asks for names on a plan", () => {
    expect(
      catalogAttendeeNamePolicy({
        type: "plan",
        configuration: { attendeeNames: "required" },
      }),
    ).toBe("off");
  });
});

describe("the names on a booking", () => {
  it("cleans typed names and drops empty places", () => {
    expect(cleanAttendeeName("  Kai \n  Lani\u200B ")).toBe("Kai Lani");
    expect(
      filledAttendees([{ name: "  " }, {}, { name: "Kai" }, { personId: "p" }]),
    ).toEqual([{ name: "Kai" }, { personId: "p" }]);
  });

  it("needs every name only when required", () => {
    const one = [{ name: "Kai" }];
    expect(
      attendeeProblem({ policy: "required", quantity: 2, attendees: one }),
    ).toBe("missing");
    expect(
      attendeeProblem({ policy: "optional", quantity: 2, attendees: one }),
    ).toBeUndefined();
  });

  it("refuses more names than places, and one profile twice", () => {
    expect(
      attendeeProblem({
        policy: "optional",
        quantity: 1,
        attendees: [{ name: "Kai" }, { name: "Leo" }],
      }),
    ).toBe("too-many");
    expect(
      attendeeProblem({
        policy: "optional",
        quantity: 2,
        attendees: [{ personId: "p" }, { personId: "p" }],
      }),
    ).toBe("same-person-twice");
    // Two people can share a name.
    expect(
      attendeeProblem({
        policy: "required",
        quantity: 2,
        attendees: [{ name: "Kai" }, { name: "Kai" }],
      }),
    ).toBeUndefined();
  });

  it("files the booking under a player", () => {
    const of = (attendees: { personId?: string; name?: string }[]) =>
      bookingParticipant({ buyerPersonId: "parent", attendees });
    expect(of([{ personId: "child" }, { personId: "parent" }])).toBe("parent");
    expect(of([{ name: "Friend" }, { personId: "child" }])).toBe("child");
    expect(of([{ name: "Friend" }])).toBe("parent");
    expect(of([])).toBe("parent");
  });
});

describe("a booking on a roster", () => {
  const booking = { personId: "ana", displayName: "Ana", quantity: 3 };
  it("names everyone, and counts the places without a name", () => {
    expect(bookingRosterName(booking)).toBe("Ana + 2");
    expect(
      bookingRosterName({ ...booking, attendees: [{ name: "Kai" }] }),
    ).toBe("Ana, Kai + 1");
    expect(
      bookingRosterName({
        ...booking,
        attendees: [
          { name: "Ana", personId: "ana" },
          { name: "Mia", personId: "mia" },
        ],
      }),
    ).toBe("Ana, Mia + 1");
  });
  it("leaves out a buyer who does not play", () => {
    expect(
      bookingRosterName({
        ...booking,
        quantity: 2,
        attendees: [{ name: "Kai" }, { name: "Lani" }],
      }),
    ).toBe("Kai, Lani");
  });
});
