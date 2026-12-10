/**
 * Sand vs Snow: a club's weather year from cached monthly tallies. The
 * provider is called once per month of history, then never again for a
 * finished month; missing data is never a zero.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getReadOnlyDatabase: () => state.db,
  isDatabaseConfigured: () => true,
}));

import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../catalog-booking.test-support";
import {
  loadClubWeatherTally,
  monthsThrough,
  tallyDays,
} from "./weather-tally";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
const { pg, db } = createCatalogTestDatabase();
state.db = db;
const now = new Date("2026-03-20T18:00:00.000Z");

/** Every day of the month asked for: warm on the 1st–3rd, snow on the 4th. */
function provider(body: { startTime: string; endTime: string }) {
  const intervals = [];
  for (
    let day = new Date(body.startTime);
    day < new Date(body.endTime);
    day = new Date(day.getTime() + 86_400_000)
  ) {
    const date = day.getUTCDate();
    intervals.push({
      startTime: day.toISOString(),
      values: {
        temperature: date <= 3 ? 24 : 5,
        snowAccumulation: date === 4 ? 12 : 0,
      },
    });
  }
  return { data: { timelines: [{ timestep: "1d", intervals }] } };
}

const fetchSpy = vi.fn(async (_url: unknown, init?: RequestInit) =>
  Response.json(provider(JSON.parse(String(init?.body)))),
);

beforeAll(async () => {
  await applyAllMigrations(pg);
  await pg.exec(`
    INSERT INTO organizations (id, slug, name, currency, timezone, latitude, longitude, locality)
      VALUES ('72000000-0000-4000-8000-000000000001', 'sand-club', 'Sand Club', 'USD', 'America/Denver', 40.16, -111.61, 'Springville'),
             ('72000000-0000-4000-8000-000000000002', 'nowhere-club', 'Nowhere Club', 'USD', 'America/Denver', NULL, NULL, NULL);
  `);
  vi.stubGlobal("fetch", fetchSpy);
});
afterAll(async () => {
  vi.unstubAllGlobals();
  delete process.env.TOMORROW_IO_API_KEY;
  await pg.close();
});

describe("tallyDays", () => {
  it("counts 70°F days and snow days, and skips empty intervals", () => {
    expect(
      tallyDays([
        { values: { temperature: 21.1, snowAccumulation: 0 } },
        { values: { temperature: 21.0, snowAccumulation: 0.1 } },
        { values: {} },
      ]),
    ).toEqual({ warmDays: 1, snowDays: 1, daysCounted: 2 });
    expect(monthsThrough(2026, "2026-03-13")).toEqual([
      "2026-01",
      "2026-02",
      "2026-03",
    ]);
  });
});

describe("loadClubWeatherTally", () => {
  it("is not configured without a provider key, and never zero", async () => {
    delete process.env.TOMORROW_IO_API_KEY;
    expect(
      await loadClubWeatherTally({ organizationSlug: "sand-club", now }),
    ).toEqual({ status: "not-configured" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("has no answer without a location, and none for an unknown club", async () => {
    process.env.TOMORROW_IO_API_KEY = "test-key";
    expect(
      await loadClubWeatherTally({ organizationSlug: "nowhere-club", now }),
    ).toEqual({ status: "no-location" });
    expect(
      await loadClubWeatherTally({ organizationSlug: "no-such-club", now }),
    ).toBeUndefined();
  });

  it("counts the year through a week ago, one call per month, then from cache", async () => {
    process.env.TOMORROW_IO_API_KEY = "test-key";
    const tally = await loadClubWeatherTally({
      organizationSlug: "sand-club",
      now,
    });
    // January, February and March 1–13: three warm days and one snow day each.
    expect(tally).toEqual({
      status: "ready",
      year: 2026,
      from: "2026-01-01",
      through: "2026-03-13",
      warmDays: 9,
      snowDays: 3,
      warmThresholdF: 70,
      locality: "Springville",
      provider: "Tomorrow.io",
    });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    await loadClubWeatherTally({ organizationSlug: "sand-club", now });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    // A day later only the current month is fetched again.
    await loadClubWeatherTally({
      organizationSlug: "sand-club",
      now: new Date(now.getTime() + 86_400_000),
    });
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });
});
