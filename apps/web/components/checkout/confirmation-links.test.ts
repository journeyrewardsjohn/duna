import { describe, expect, it } from "vitest";
import {
  calendarHref,
  directionsHref,
  nextStepHref,
} from "./confirmation-links";

const club = {
  slug: "saltline",
  catalog: [{ id: "lesson", slug: "private-lesson" }],
};

describe("a web confirmation's next step", () => {
  it("has a page for every kind of step", () => {
    expect(
      nextStepHref({ kind: "open-item", itemId: "lesson", label: "" }, club),
    ).toBe("/clubs/saltline/products/private-lesson");
    expect(
      nextStepHref(
        { kind: "resume-purchase", itemId: "lesson", label: "" },
        club,
      ),
    ).toBe("/clubs/saltline/products/private-lesson/checkout");
    expect(
      nextStepHref({ kind: "book-court", venueId: "v1", label: "" }, club),
    ).toBe("/venues/v1");
    expect(
      nextStepHref(
        { kind: "pick-time", itemId: "lesson", label: "" },
        club,
        "order-1",
      ),
    ).toBe("/app/lessons/order-1");
    expect(nextStepHref({ kind: "club", label: "" }, club)).toBe(
      "/clubs/saltline",
    );
    // An offer the club no longer lists still leads somewhere real.
    expect(
      nextStepHref({ kind: "open-item", itemId: "gone", label: "" }, club),
    ).toBe("/clubs/saltline");
  });

  it("writes a calendar file for the booking, in UTC, with text escaped", () => {
    const file = decodeURIComponent(
      calendarHref({
        uid: "order-1",
        title: String.raw`Private lesson; Saltline, north\back`,
        startsAt: "2026-12-05T17:00:00.000Z",
        endsAt: "2026-12-05T18:00:00.000Z",
        location: "North courts",
      }).replace("data:text/calendar;charset=utf-8,", ""),
    ).split("\r\n");
    expect(file).toContain("DTSTART:20261205T170000Z");
    expect(file).toContain("DTEND:20261205T180000Z");
    expect(file).toContain(
      String.raw`SUMMARY:Private lesson\; Saltline\, north\\back`,
    );
    expect(file).toContain("LOCATION:North courts");
    expect(file.at(0)).toBe("BEGIN:VCALENDAR");
    expect(file.at(-1)).toBe("END:VCALENDAR");
  });

  it("gives directions only when the venue says where it is", () => {
    expect(
      directionsHref({ name: "North", latitude: 33.9, longitude: -118.4 }),
    ).toBe("https://www.google.com/maps/dir/?api=1&destination=33.9%2C-118.4");
    expect(
      directionsHref({ name: "North", addressLine1: "1 Pier Ave" }),
    ).toContain("North%2C%201%20Pier%20Ave");
    expect(directionsHref({ name: "North" })).toBeUndefined();
  });
});
