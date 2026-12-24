/**
 * What a club can enter: the event, its divisions with a price per team, the
 * places left and why something is closed. The same reading is used to show
 * the choices and, inside the lock, to decide.
 */
import {
  divisions,
  eventBlueprints,
  eventTypes,
  getDatabase,
  organizations,
  programs,
  registrations,
  sessions,
  venues,
} from "@duna/db";
import { teamFacts } from "@duna/core/club-roster";
import { and, asc, eq, sql } from "drizzle-orm";
import type {
  ClubEntryDivision,
  ClubEntryEvent,
} from "../../contracts/club-entries";
import { divisionTeamPrice } from "../../checkout";
import { registrationClose } from "../../event-operations-service";
import { ClubError, type Reader } from "../club-teams/access";
import { loadEntryRule } from "../live/entry-access";

type DivisionRow = typeof divisions.$inferSelect;

export interface EntryEvent {
  readonly session: typeof sessions.$inferSelect;
  readonly host: typeof organizations.$inferSelect;
  readonly venueName?: string;
  readonly closesAt?: Date;
  readonly imageUrl?: string;
  readonly divisions: readonly DivisionRow[];
}

/** What the event page opens with: its first photo, or a film's still. */
function eventCover(
  media: readonly Record<string, unknown>[] | null,
): string | undefined {
  const cover =
    media?.find((item) => item.kind === "image") ??
    media?.find((item) => item.kind === "video");
  const url = cover?.kind === "video" ? cover.posterUrl : cover?.url;
  return typeof url === "string" && url ? url : undefined;
}

export async function loadEntryEvent(
  by: { readonly slug: string } | { readonly sessionId: string },
): Promise<EntryEvent> {
  const database = getDatabase();
  const [row] = await database
    .select({
      session: sessions,
      host: organizations,
      venueName: venues.name,
      registrationSettings: eventBlueprints.registrationSettings,
      media: eventBlueprints.media,
    })
    .from(sessions)
    .leftJoin(programs, eq(programs.id, sessions.programId))
    .leftJoin(eventTypes, eq(eventTypes.id, sessions.eventTypeId))
    .leftJoin(venues, eq(venues.id, sessions.venueId))
    .leftJoin(eventBlueprints, eq(eventBlueprints.sessionId, sessions.id))
    .innerJoin(
      organizations,
      sql`${organizations.id} = coalesce(${programs.organizationId}, ${eventTypes.organizationId}, ${venues.organizationId})`,
    )
    .where(
      "slug" in by ? eq(sessions.slug, by.slug) : eq(sessions.id, by.sessionId),
    )
    .limit(1);
  if (!row || row.session.status === "draft") {
    throw new ClubError("NOT_FOUND", "This tournament was not found.");
  }
  const rows = await database
    .select()
    .from(divisions)
    .where(eq(divisions.sessionId, row.session.id))
    .orderBy(asc(divisions.createdAt), asc(divisions.name));
  return {
    session: row.session,
    host: row.host,
    venueName: row.venueName ?? undefined,
    closesAt: registrationClose(row.registrationSettings),
    imageUrl: eventCover(row.media),
    divisions: rows,
  };
}

export function describeEvent(event: EntryEvent): ClubEntryEvent {
  return {
    sessionId: event.session.id,
    slug: event.session.slug,
    title: event.session.title,
    hostName: event.host.name,
    startsAt: event.session.startsAt.toISOString(),
    endsAt: event.session.endsAt.toISOString(),
    timezone: event.session.timezone,
    venue: event.venueName,
    registrationClosesAt: event.closesAt?.toISOString(),
    imageUrl: event.imageUrl,
  };
}

/** Why no club can enter right now, whatever the division. */
export function entryClosed(
  event: EntryEvent,
  now: Date,
): "not-open" | "registration-closed" | "ended" | undefined {
  if (event.session.endsAt <= now) return "ended";
  if (!["published", "registration-open"].includes(event.session.status)) {
    return "not-open";
  }
  if (event.session.startsAt <= now) return "registration-closed";
  return event.closesAt && event.closesAt <= now
    ? "registration-closed"
    : undefined;
}

export const maximumTeams = (division: DivisionRow): number =>
  division.maximumTeams ??
  Math.max(1, Math.floor(division.capacity / division.teamSize));

export const teamPrice = (division: DivisionRow): number =>
  divisionTeamPrice({
    entryFeeMinor: division.entryFeeMinor,
    priceBasis: division.priceBasis,
    teamSize: division.teamSize,
    settings: division.settings,
  });

/** Places taken: confirmed teams and unexpired holds, per division and in all. */
export async function placesTaken(
  sessionId: string,
  now: Date,
  database: Reader = getDatabase(),
): Promise<{
  readonly byDivision: ReadonlyMap<string, number>;
  readonly total: number;
}> {
  const rows = await database
    .select({
      divisionId: registrations.divisionId,
      taken: sql<number>`count(*)::int`,
    })
    .from(registrations)
    .where(
      and(
        eq(registrations.sessionId, sessionId),
        sql`(${registrations.status} IN ('confirmed', 'checked-in')
          OR (${registrations.status} = 'pending' AND ${registrations.holdExpiresAt} > ${now.toISOString()}::timestamptz))`,
      ),
    )
    .groupBy(registrations.divisionId);
  return {
    byDivision: new Map(
      rows.flatMap((row) =>
        row.divisionId ? [[row.divisionId, row.taken] as const] : [],
      ),
    ),
    total: rows.reduce((sum, row) => sum + row.taken, 0),
  };
}

export function placesLeft(
  event: EntryEvent,
  division: DivisionRow,
  taken: Awaited<ReturnType<typeof placesTaken>>,
): number {
  return Math.max(
    0,
    Math.min(
      maximumTeams(division) - (taken.byDivision.get(division.id) ?? 0),
      event.session.capacity - taken.total,
    ),
  );
}

const GENDERS: Readonly<Record<string, ClubEntryDivision["gender"]>> = {
  women: "women",
  womens: "women",
  female: "women",
  girls: "girls",
  men: "men",
  mens: "men",
  male: "men",
  boys: "boys",
  coed: "coed",
  mixed: "coed",
};

export async function describeDivisions(
  event: EntryEvent,
  now: Date,
): Promise<ClubEntryDivision[]> {
  const [taken, rules] = await Promise.all([
    placesTaken(event.session.id, now),
    Promise.all(
      event.divisions.map((division) =>
        loadEntryRule(event.session.id, division.id),
      ),
    ),
  ]);
  return event.divisions.map((division, index) => {
    const left = placesLeft(event, division, taken);
    const settings = division.settings as {
      readonly ageMaximum?: unknown;
      readonly gender?: unknown;
    };
    const named = teamFacts(division.name);
    const ageLimit =
      typeof settings.ageMaximum === "number"
        ? settings.ageMaximum
        : named.ageLimit;
    return {
      id: division.id,
      name: division.name,
      ageLimit: ageLimit && ageLimit <= 23 ? ageLimit : undefined,
      gender:
        typeof settings.gender === "string"
          ? GENDERS[settings.gender.toLowerCase().replaceAll(/[^a-z]/g, "")]
          : named.gender,
      teamPriceMinor: teamPrice(division),
      currency: division.currency,
      placesLeft: left,
      maximumTeams: maximumTeams(division),
      closed:
        rules[index]!.access === "members_only"
          ? "members-only"
          : left === 0
            ? "full"
            : undefined,
    };
  });
}
