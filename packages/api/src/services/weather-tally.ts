/**
 * A club's weather year as two counts: days that reached 70°F and days with
 * new snow, from January 1 to the last day the provider's historical
 * reanalysis covers (about a week behind). Club websites show it (Beach
 * House's "Sand vs Snow").
 *
 * Counted month by month and kept in `conditions_month_tallies`, keyed by
 * location: a finished month is fetched once, the current month at most
 * once a day, so a page view never reaches the provider. The provider
 * returns at most 31 days of history per call.
 *
 * Missing data is never zero: without a provider key the answer is
 * "not-configured", without a location "no-location", and a failed fetch
 * with nothing cached "unavailable".
 */
import {
  conditionsMonthTallies,
  getDatabase,
  organizations,
  venues,
} from "@duna/db";
import { log } from "@duna/observability";
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";

const TOMORROW_HISTORICAL_URL = "https://api.tomorrow.io/v4/historical";
/** 70°F. */
export const WARM_DAY_C = 21.1;
/**
 * A day with any measurable new snow (millimetres of snow in its snowiest
 * hour) is a snow day.
 */
export const SNOW_DAY_MM = 0.1;
/** How far behind the provider's historical data runs. */
const HISTORY_LAG_DAYS = 7;
const REFRESH_MS = 20 * 60 * 60_000;

export type WeatherTally =
  | {
      readonly status: "ready";
      readonly year: number;
      readonly from: string;
      readonly through: string;
      readonly warmDays: number;
      readonly snowDays: number;
      readonly warmThresholdF: 70;
      readonly locality?: string;
      readonly provider: "Tomorrow.io";
    }
  | {
      readonly status: "not-configured" | "no-location" | "unavailable";
    };

interface DailyInterval {
  readonly startTime?: string;
  readonly values?: {
    readonly temperatureMax?: number;
    readonly temperature?: number;
    readonly snowAccumulation?: number;
  };
}

export function locationKey(latitude: number, longitude: number): string {
  return `geo:${latitude.toFixed(2)},${longitude.toFixed(2)}`;
}

/** "YYYY-MM-DD" in `timezone`. */
function localDate(instant: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function daysInMonth(month: string): number {
  const [year, index] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, index, 0)).getUTCDate();
}

/** The months of `year` up to and including `through`'s month. */
export function monthsThrough(year: number, through: string): string[] {
  const last = Number(through.slice(5, 7));
  return Array.from(
    { length: last },
    (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`,
  );
}

/** Counts the daily intervals of one month (pure). */
export function tallyDays(intervals: readonly DailyInterval[]): {
  readonly warmDays: number;
  readonly snowDays: number;
  readonly daysCounted: number;
} {
  let warmDays = 0;
  let snowDays = 0;
  let daysCounted = 0;
  for (const interval of intervals) {
    const values = interval.values ?? {};
    const high = values.temperatureMax ?? values.temperature;
    const snow = values.snowAccumulation;
    if (high === undefined && snow === undefined) continue;
    daysCounted += 1;
    if (high !== undefined && high >= WARM_DAY_C) warmDays += 1;
    if (snow !== undefined && snow >= SNOW_DAY_MM) snowDays += 1;
  }
  return { warmDays, snowDays, daysCounted };
}

async function fetchMonth(input: {
  readonly apiKey: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly timezone: string;
  readonly first: string;
  readonly last: string;
}): Promise<readonly DailyInterval[] | undefined> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch(
      `${TOMORROW_HISTORICAL_URL}?apikey=${encodeURIComponent(input.apiKey)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          location: [input.latitude, input.longitude],
          // A daily step returns each field's highest hourly value: the
          // day's high, and its snowiest hour.
          fields: ["temperature", "snowAccumulation"],
          timesteps: ["1d"],
          startTime: `${input.first}T00:00:00Z`,
          endTime: `${addDays(input.last, 1)}T00:00:00Z`,
          units: "metric",
          timezone: input.timezone,
        }),
        signal: controller.signal,
      },
    );
    if (!response.ok) {
      log.warn("weather.tally.fetch_failed", { status: response.status });
      return undefined;
    }
    const payload = (await response.json()) as {
      data?: {
        timelines?: {
          timestep?: string;
          intervals?: DailyInterval[];
        }[];
      };
    };
    return (
      payload.data?.timelines?.find((timeline) => timeline.timestep === "1d")
        ?.intervals ?? []
    );
  } catch (error) {
    log.warn("weather.tally.fetch_failed", {
      error: error instanceof Error ? error.message : "unknown",
    });
    return undefined;
  } finally {
    clearTimeout(timeout);
  }
}

async function clubPlace(organizationSlug: string) {
  const database = getDatabase();
  const organization = await database.query.organizations.findFirst({
    where: eq(organizations.slug, organizationSlug),
    columns: {
      id: true,
      timezone: true,
      latitude: true,
      longitude: true,
      locality: true,
      systemKey: true,
    },
  });
  if (!organization || organization.systemKey) return undefined;
  if (organization.latitude !== null && organization.longitude !== null) {
    return {
      ...organization,
      latitude: organization.latitude,
      longitude: organization.longitude,
    };
  }
  const [venue] = await database
    .select({
      latitude: venues.latitude,
      longitude: venues.longitude,
      locality: venues.locality,
    })
    .from(venues)
    .where(
      and(
        eq(venues.organizationId, organization.id),
        isNotNull(venues.latitude),
        isNotNull(venues.longitude),
      ),
    )
    .orderBy(asc(venues.createdAt))
    .limit(1);
  if (!venue) return { ...organization, latitude: null, longitude: null };
  return {
    ...organization,
    latitude: venue.latitude!,
    longitude: venue.longitude!,
    locality: organization.locality ?? venue.locality,
  };
}

/** The club's Sand vs Snow year; `undefined` for no such club. */
export async function loadClubWeatherTally(input: {
  readonly organizationSlug: string;
  readonly now: Date;
}): Promise<WeatherTally | undefined> {
  const club = await clubPlace(input.organizationSlug);
  if (!club) return undefined;
  if (club.latitude === null || club.longitude === null) {
    return { status: "no-location" };
  }
  const apiKey = process.env.TOMORROW_IO_API_KEY?.trim();
  const today = localDate(input.now, club.timezone);
  let through = addDays(today, -HISTORY_LAG_DAYS);
  let year = Number(through.slice(0, 4));
  // The first week of January has no data yet: show last year, whole.
  if (Number(today.slice(0, 4)) !== year) through = `${year}-12-31`;
  if (through.slice(0, 4) !== String(year)) year = Number(through.slice(0, 4));
  const key = locationKey(club.latitude, club.longitude);
  const months = monthsThrough(year, through);
  const database = getDatabase();
  const cached = new Map(
    (
      await database
        .select()
        .from(conditionsMonthTallies)
        .where(
          and(
            eq(conditionsMonthTallies.locationKey, key),
            inArray(conditionsMonthTallies.month, months),
          ),
        )
    ).map((row) => [row.month, row]),
  );
  let warmDays = 0;
  let snowDays = 0;
  let countedThrough = `${year}-01-01`;
  for (const month of months) {
    const first = `${month}-01`;
    const last =
      month === through.slice(0, 7)
        ? through
        : `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;
    let row = cached.get(month);
    const complete = row && row.throughDate >= last;
    const fresh =
      row && input.now.getTime() - row.fetchedAt.getTime() < REFRESH_MS;
    if (!complete && !fresh && apiKey) {
      const intervals = await fetchMonth({
        apiKey,
        latitude: club.latitude,
        longitude: club.longitude,
        timezone: club.timezone,
        first,
        last,
      });
      if (intervals && intervals.length > 0) {
        const counts = tallyDays(intervals);
        const values = {
          ...counts,
          throughDate: last,
          provider: "tomorrow-io",
          fetchedAt: input.now,
        };
        await database
          .insert(conditionsMonthTallies)
          .values({ locationKey: key, month, ...values })
          .onConflictDoUpdate({
            target: [
              conditionsMonthTallies.locationKey,
              conditionsMonthTallies.month,
            ],
            set: values,
          });
        row = { locationKey: key, month, ...values };
      }
    }
    if (!row) {
      // A month with no data: the count would be wrong, so there is none.
      return apiKey ? { status: "unavailable" } : { status: "not-configured" };
    }
    warmDays += row.warmDays;
    snowDays += row.snowDays;
    countedThrough = row.throughDate;
  }
  return {
    status: "ready",
    year,
    from: `${year}-01-01`,
    through: countedThrough,
    warmDays,
    snowDays,
    warmThresholdF: 70,
    ...(club.locality ? { locality: club.locality } : {}),
    provider: "Tomorrow.io",
  };
}
