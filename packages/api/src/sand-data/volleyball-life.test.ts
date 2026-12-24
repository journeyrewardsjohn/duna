import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import divisionFixture from "./fixtures/volleyball-life/division-hydrate.json";
import gatedFixture from "./fixtures/volleyball-life/division-hydrate-gated.json";
import profileFixture from "./fixtures/volleyball-life/player-profile.json";

const { scrapeJsonMock } = vi.hoisted(() => ({ scrapeJsonMock: vi.fn() }));
vi.mock("./http", () => ({
  scrapeJson: scrapeJsonMock,
  scrapeHtml: vi.fn(),
}));

import {
  importVolleyballLifePlayer,
  parseVolleyballLifeDivisionMatches,
  sortVolleyballLifeTournamentsNewestFirst,
  volleyballLifeBrowserUserAgent,
  volleyballLifeHeaders,
  volleyballLifePlayedAt,
} from "./sources";

const now = new Date("2026-12-07T12:00:00.000Z");
const seedPlayer = {
  externalPersonId: "5520",
  displayName: "Target Player",
  profileUrl: "https://volleyballlife.com/player/5520",
  raw: {},
};
const entry = profileFixture.tournaments[1]!;

describe("VolleyballLife request headers", () => {
  it("identifies as a real browser, which the API requires", () => {
    const headers = volleyballLifeHeaders(5520);
    expect(headers["User-Agent"]).toBe(volleyballLifeBrowserUserAgent);
    expect(headers["User-Agent"]).toMatch(/Mozilla\/5\.0 .*Chrome\/\d+/);
    expect(headers["User-Agent"]).not.toMatch(/duna|compatible/i);
    expect(headers.Referer).toBe("https://volleyballlife.com/player/5520");
  });
});

describe("VolleyballLife match dates", () => {
  it("rejects dates more than a year ahead and keeps current ones", () => {
    expect(volleyballLifePlayedAt("2046-12-05T17:10:00Z", now)).toEqual({
      rejected: true,
    });
    expect(volleyballLifePlayedAt("not a date", now)).toEqual({
      rejected: true,
    });
    expect(volleyballLifePlayedAt("2027-06-01", now)).toEqual({
      value: "2027-06-01",
      rejected: false,
    });
    expect(volleyballLifePlayedAt(null, now)).toEqual({ rejected: false });
  });
});

describe("VolleyballLife division parsing", () => {
  const parsed = parseVolleyballLifeDivisionMatches({
    playerId: 5520,
    entry,
    division: divisionFixture,
    seedPlayer,
    now,
  });

  it("emits the target's scored doubles with stable external ids", () => {
    expect(parsed.matches.map((match) => match.externalMatchId)).toEqual([
      "9100:9001:7001",
      "9100:9001:7002",
      "9100:9001:7101",
    ]);
  });

  it("orients scores and winner to the target's side", () => {
    const [first, second, bracket] = parsed.matches;
    expect(first).toMatchObject({
      sets: [{ a: 21, b: 15 }],
      winnerSide: "A",
      genderCategory: "men",
      roundLabel: "Pools 1",
      title: "Sample Winter Classic",
      participants: [
        { externalPersonId: "5520", side: "A" },
        { externalPersonId: "5521", side: "A" },
        { externalPersonId: "6001", side: "B" },
        { externalPersonId: "6002", side: "B" },
      ],
    });
    // Target is the away team here, so the stored set is flipped.
    expect(second).toMatchObject({ sets: [{ a: 21, b: 18 }], winnerSide: "A" });
    expect(bracket).toMatchObject({
      sets: [
        { a: 21, b: 23 },
        { a: 15, b: 21 },
      ],
      winnerSide: "B",
      roundLabel: "Gold Winners round 1",
    });
  });

  it("skips byes, unscored slots and matches the target is not in", () => {
    const ids = parsed.matches.map((match) => match.externalMatchId);
    expect(ids).not.toContain("9100:9001:7003");
    expect(ids).not.toContain("9100:9001:7004");
    expect(ids.some((id) => id.endsWith(":0"))).toBe(false);
  });

  it("replaces an absurd future date with the event day and counts it", () => {
    expect(parsed.rejectedDates).toBe(1);
    expect(parsed.matches[1]!.playedAt).toBe("2026-12-05");
    expect(parsed.matches[0]!.playedAt).toBe("2026-12-05T16:30:00.000Z");
    // Bracket match without a start time falls back to its day.
    expect(parsed.matches[2]!.playedAt).toBe("2026-12-06");
  });

  it("returns every player met, with the target's own record first", () => {
    expect(parsed.players.map((player) => player.externalPersonId)).toEqual([
      "5520",
      "5521",
      "6001",
      "6002",
      "6003",
      "6004",
    ]);
    expect(parsed.hasCompetitionData).toBe(true);
  });

  it("reports login-gated divisions as having no competition data", () => {
    const gated = parseVolleyballLifeDivisionMatches({
      playerId: 5520,
      entry: profileFixture.tournaments[2]!,
      division: gatedFixture,
      seedPlayer,
      now,
    });
    expect(gated.matches).toEqual([]);
    expect(gated.hasCompetitionData).toBe(false);
  });
});

describe("VolleyballLife incremental ordering", () => {
  it("sorts by date itself instead of trusting the profile order", () => {
    const sorted = sortVolleyballLifeTournamentsNewestFirst(
      profileFixture.tournaments,
    );
    expect(sorted.map((tournament) => tournament.id)).toEqual([
      9100, 21463, 291,
    ]);
  });
});

describe("VolleyballLife player import", () => {
  const urls = () => scrapeJsonMock.mock.calls.map((call) => String(call[1]));

  function route(overrides: Record<string, unknown> = {}) {
    scrapeJsonMock.mockImplementation(async (_source, url: string) => {
      if (url in overrides) {
        const value = overrides[url];
        if (value instanceof Error) throw value;
        return value;
      }
      if (url.endsWith("/playerprofile/5520")) return profileFixture;
      if (url.endsWith("/playerprofile/5520/finishes")) {
        return { id: 5520, name: "Target Player", tournaments: [] };
      }
      if (url.endsWith("/truvolley")) return { rating: 7.5, matches: 120 };
      if (url.endsWith("/division/9001/hydrate")) return divisionFixture;
      if (url.endsWith("/division/9002/hydrate")) return gatedFixture;
      if (url.endsWith("/division/1531/hydrate")) return gatedFixture;
      throw new Error(`unexpected ${url}`);
    });
  }

  beforeEach(() => {
    scrapeJsonMock.mockReset();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it("walks profile, then per-division hydrate, with browser headers on every GET", async () => {
    route();
    const result = await importVolleyballLifePlayer("5520", undefined, { now });

    expect(urls()).toEqual([
      "https://api-v8.volleyballlife.com/playerprofile/5520",
      "https://api-v8.volleyballlife.com/playerprofile/5520/finishes",
      "https://api-v8.volleyballlife.com/playerprofile/5520/truvolley",
      "https://api-v8.volleyballlife.com/division/9001/hydrate",
      "https://api-v8.volleyballlife.com/division/9002/hydrate",
      "https://api-v8.volleyballlife.com/division/1531/hydrate",
    ]);
    for (const call of scrapeJsonMock.mock.calls) {
      expect(call[2].headers["User-Agent"]).toBe(
        volleyballLifeBrowserUserAgent,
      );
      expect(call[2].method).toBeUndefined();
      expect(call[2].body).toBeUndefined();
    }
    expect(result.matches).toHaveLength(3);
    expect(result.checkpoint).toMatchObject({
      objectiveStatus: "met",
      tournaments: 3,
      hydratedTournaments: 3,
      gatedTournaments: 2,
      matchBearingTournaments: 1,
      failedRequests: 0,
      rejectedDates: 1,
    });
    expect(result.players[0]).toMatchObject({
      externalPersonId: "5520",
      externalRating: 7.5,
      externalMatchCount: 120,
    });
  });

  it("limits incremental runs to the twelve newest tournaments", async () => {
    const tournaments = Array.from({ length: 15 }, (_, index) => ({
      id: 100 + index,
      tdId: 5000 + index,
      date: `2026-${String(1 + (index % 12)).padStart(2, "0")}-${String(10 + index).padStart(2, "0")}T00:00:00Z`,
      division: "Mens Open",
      teamId: 1,
    }));
    // Deliberately unordered: the oldest entry is listed first.
    const shuffled = [...tournaments].sort((a, b) => (a.id % 4) - (b.id % 4));
    scrapeJsonMock.mockImplementation(async (_source, url: string) => {
      if (url.endsWith("/playerprofile/5520")) {
        return { id: 5520, name: "Target Player", tournaments: shuffled };
      }
      if (url.endsWith("/playerprofile/5520/finishes")) return {};
      if (url.endsWith("/truvolley")) return {};
      return gatedFixture;
    });

    await importVolleyballLifePlayer("5520", undefined, {
      incremental: true,
      now,
    });

    const hydrated = urls()
      .filter((url) => url.includes("/division/"))
      .map((url) => Number(url.match(/division\/(\d+)\//)![1]));
    const expected = [...tournaments]
      .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
      .slice(0, 12)
      .map((tournament) => tournament.tdId);
    expect(hydrated).toEqual(expected);
  });

  it("records failed requests instead of swallowing them and keeps going", async () => {
    route({
      "https://api-v8.volleyballlife.com/division/9002/hydrate": new Error(
        "HTTP 404 for https://api-v8.volleyballlife.com/division/9002/hydrate",
      ),
    });
    const result = await importVolleyballLifePlayer("5520", undefined, { now });

    expect(result.matches).toHaveLength(3);
    expect(result.checkpoint).toMatchObject({
      objectiveStatus: "partial",
      failedRequests: 1,
      failedTournamentIds: [21463],
      hydratedTournaments: 2,
    });
    expect(
      (result.checkpoint as { failureSamples: { message: string }[] })
        .failureSamples[0]!.message,
    ).toContain("HTTP 404");
    expect(console.warn).toHaveBeenCalled();
  });

  it("marks the run degraded when no tournament could be fetched", async () => {
    route({
      "https://api-v8.volleyballlife.com/division/9001/hydrate": new Error("x"),
      "https://api-v8.volleyballlife.com/division/9002/hydrate": new Error("x"),
      "https://api-v8.volleyballlife.com/division/1531/hydrate": new Error("x"),
    });
    const result = await importVolleyballLifePlayer("5520", undefined, { now });
    expect(result.checkpoint).toMatchObject({ objectiveStatus: "degraded" });
    expect(result.matches).toEqual([]);
  });

  it("throws unavailable only when neither profile nor finishes can be read", async () => {
    route({
      "https://api-v8.volleyballlife.com/playerprofile/5520": new Error("a"),
      "https://api-v8.volleyballlife.com/playerprofile/5520/finishes":
        new Error("b"),
    });
    await expect(
      importVolleyballLifePlayer("5520", undefined, { now }),
    ).rejects.toMatchObject({ kind: "unavailable" });
  });
});
