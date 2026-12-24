import type { EventSummary } from "@duna/api";
import { demoEvents } from "@duna/core/demo";
import { describe, expect, it } from "vitest";
import {
  directionsHref,
  divisionRows,
  entryDivisions,
  startConditions,
  eventPhase,
  eventWhen,
  lowestEntry,
} from "./event-model";

const tournament = demoEvents.find(
  (event) => event.slug === "sunset-open-qualifier",
)! as EventSummary;
const division = tournament.divisions![0]!;

describe("event states: open, waitlist, live, final, cancelled", () => {
  it("open while any division has room", () => {
    expect(
      eventPhase({ ...tournament, live: false, lifecycleStatus: "active" }),
    ).toBe("open");
  });

  it("waitlist when every division is full", () => {
    expect(
      eventPhase({
        ...tournament,
        live: false,
        lifecycleStatus: "active",
        divisions: tournament.divisions!.map((entry) => ({
          ...entry,
          spotsRemaining: 0,
        })),
      }),
    ).toBe("waitlist");
  });

  it("full, with no waitlist, when the club gave every entry", () => {
    expect(
      eventPhase({
        ...tournament,
        live: false,
        lifecycleStatus: "active",
        divisions: tournament.divisions!.map((entry) => ({
          ...entry,
          spotsRemaining: 0,
          complimentaryEntry: true,
        })),
      }),
    ).toBe("full");
  });

  it("live while a match is on (the one Solar state)", () => {
    expect(
      eventPhase({ ...tournament, live: true, lifecycleStatus: "active" }),
    ).toBe("live");
  });

  it("final once it is over; cancelled wins over everything", () => {
    expect(
      eventPhase({ ...tournament, live: false, lifecycleStatus: "completed" }),
    ).toBe("final");
    expect(
      eventPhase({ ...tournament, live: true, lifecycleStatus: "cancelled" }),
    ).toBe("cancelled");
  });
});

describe("divisions in the shared words, prices all-in", () => {
  it("spots left and a counted waitlist, never a name", () => {
    const rows = divisionRows({
      slug: tournament.slug,
      divisions: [{ ...division, spotsRemaining: 0 }],
      registrationTeams: [
        {
          id: "00000000-0000-4000-8000-000000000101",
          divisionId: division.id,
          divisionName: division.name,
          name: "Private Name / Another",
          status: "waitlisted",
          registeredAt: "2026-07-01T00:00:00.000Z",
          players: [],
        },
      ],
    });
    expect(rows[0]!.spots).toBe("Full");
    expect(rows[0]!.waiting).toBe("1 waiting");
    expect(JSON.stringify(rows)).not.toContain("Private Name");
    expect(rows[0]!.registerHref).toBe(
      `/checkout/${tournament.slug}?division=${division.id}`,
    );
  });

  it("entry prices are all-in (registration fee included)", () => {
    const row = divisionRows(tournament)[0]!;
    expect(row.playerPrice!.allInMinor).toBeGreaterThanOrEqual(
      division.playerPrice.amountMinor,
    );
    const entry = lowestEntry(tournament);
    expect(entry.price.label).toMatch(/^\$|^Free$/);
  });
});

describe("dates in the venue's time zone", () => {
  it("formats day and time in the event's zone, with the zone named", () => {
    const when = eventWhen({
      startsAt: "2026-12-12T17:00:00.000Z",
      endsAt: "2026-12-13T01:00:00.000Z",
      timezone: "America/Los_Angeles",
    });
    expect(when.day).toBe("Saturday, December 12");
    expect(when.time).toBe("9:00 AM – 5:00 PM PST");
    expect(when.multiDay).toBe(false);
  });
});

describe("directions", () => {
  it("prefers coordinates and passes the place id", () => {
    expect(
      directionsHref({
        name: "Pier",
        latitude: 33.88,
        longitude: -118.41,
        googlePlaceId: "abc",
      }),
    ).toBe(
      "https://www.google.com/maps/search/?api=1&query=33.88%2C-118.41&query_place_id=abc",
    );
  });
});

describe("the public entry list", () => {
  it("seeds first, then the waitlist; a player without a public profile is never shown or named", () => {
    const [open] = entryDivisions(tournament);
    expect(open!.name).toBe("Open");
    expect(open!.confirmed.map((team) => team.seed)).toEqual(["1", "2"]);
    expect(open!.waitlisted.map((team) => team.seed)).toEqual(["W1"]);
    const second = open!.confirmed[1]!;
    expect(second.name).toBe("Seed 2");
    expect(second.players.map((player) => player.name)).toEqual(["Sam Rivera"]);
    expect(second.averageRating).toBeUndefined();
    expect(JSON.stringify(open)).not.toContain("Junior Private");
    expect(open!.confirmed[0]!.players[0]!.href).toBe("/players/theopark");
  });

  it("no entries, no list", () => {
    expect(entryDivisions({ ...tournament, registrationTeams: [] })).toEqual(
      [],
    );
  });
});

describe("conditions at the first serve", () => {
  const startsAt = "2026-12-12T17:30:00.000Z";
  it("uses the conditions service's hour that covers the start", () => {
    const result = startConditions({
      startsAt,
      forecast: {
        hours: [
          { hourStartsAt: "2026-12-12T16:00:00.000Z", temperatureC: 10 },
          {
            hourStartsAt: "2026-12-12T17:00:00.000Z",
            temperatureC: 14,
            windSpeedKph: 12,
            windDirectionDeg: 270,
          },
        ],
        attribution: "Weather data credit",
      },
    })!;
    expect(result.conditions.temperatureC).toBe(14);
    expect(result.conditions.windFromDeg).toBe(270);
    expect(result.attribution).toBe("Weather data credit");
  });

  it("is hidden when no forecast covers the start", () => {
    expect(
      startConditions({
        startsAt,
        forecast: {
          hours: [
            { hourStartsAt: "2026-12-12T12:00:00.000Z", temperatureC: 9 },
          ],
        },
      }),
    ).toBeUndefined();
    expect(startConditions({ startsAt })).toBeUndefined();
  });
});

describe("complimentary entry reads as given, never as free", () => {
  const given = {
    ...division,
    price: { ...division.price, amountMinor: 0 },
    teamPrice: { ...division.teamPrice, amountMinor: 0 },
    playerPrice: { ...division.playerPrice, amountMinor: 0 },
    spotsRemaining: 0,
    complimentaryEntry: true,
  };

  it("labels the division's prices Complimentary", () => {
    const row = divisionRows({ slug: tournament.slug, divisions: [given] })[0]!;
    expect(row.complimentary).toBe(true);
    expect(row.playerPrice?.label).toBe("Complimentary");
    expect(row.spots).toBe("Full");
  });

  it("labels the event's entry Complimentary", () => {
    expect(lowestEntry({ ...tournament, divisions: [given] }).price.label).toBe(
      "Complimentary",
    );
  });

  it("a $0 division the club did not mark stays Free", () => {
    const row = divisionRows({
      slug: tournament.slug,
      divisions: [{ ...given, complimentaryEntry: undefined }],
    })[0]!;
    expect(row.playerPrice?.label).toBe("Free");
  });
});
