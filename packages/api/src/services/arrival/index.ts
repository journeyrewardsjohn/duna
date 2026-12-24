/**
 * Location-aware arrival (ARRIVAL). docs/product/arrival.md.
 *
 * - The three switches (arrival check-in, share my ETA, nearby suggestions),
 *   for oneself and, for a verified guardian, their juniors.
 * - Today's commitments with the club places to watch for (the phone
 *   registers a handful of regions from this).
 * - The latest ETA per person per commitment: a bucket of minutes or
 *   "arrived", overwritten in place and deleted when the commitment ends.
 * - "Who's coming" for the coach of a session and the desk; per-division
 *   team arrivals for an event's desk.
 * - The latest city-sized area of someone who wants nearby suggestions.
 *
 * No coordinate of a person is stored, returned or logged anywhere here.
 * ETA reports and area reports are deliberately NOT written to the audit
 * log: a row per report would be the location history this package promises
 * not to keep. Switch changes are audited; check-ins are audited by the
 * check-in service.
 */
import {
  ARRIVAL_ETA_HORIZON_MINUTES,
  arrivalActivityUpdateDue,
  divisionArrivals,
  etaBucket,
  geoDistanceMeters,
  LOCATION_SWITCHES,
  locationSwitchRule,
  nearbyCellCenter,
  nearbyNoticeDue,
  sortArrivals,
  summarizeArrivals,
  teamArrivalState,
  type ArrivalState,
  type LocationSwitch,
  type LocationSwitches,
} from "@duna/core";
import {
  arrivalActivityUpdates,
  arrivalEtas,
  auditLog,
  catalogFulfillments,
  catalogItems,
  catalogSessionOccurrences,
  checkIns,
  eventTypes,
  getDatabase,
  guardianships,
  locationPreferences,
  nearbyAreas,
  organizationParticipants,
  organizations,
  participationAttendance,
  people,
  personChannelPreferences,
  programs,
  registrations,
  sessionArrivalSignals,
  sessions,
  venues,
} from "@duna/db";
import { log } from "@duna/observability";
import { localDateOf } from "@duna/scheduling";
import { and, eq, gt, inArray, isNotNull, lt, lte, sql } from "drizzle-orm";
import { currentAgeBand } from "../../age-band";
import { stableHash } from "../../canonical";
import type {
  ArrivalCommitment,
  ArrivalTarget,
  ArrivalToday,
  EventDeskArrivals,
  LocationPreference,
  LocationPreferences,
  NearbySuggestions,
  WhoIsComing,
} from "../../contracts/arrival";
import type { ApiActor } from "../../context";
import { publishLiveActivity } from "../../live-activities";
import {
  attendeesByBooking,
  bookingIncludesPerson,
  bookingPlayerIds,
} from "../attendees";
import {
  checkInStaffAccess,
  loadArrivalPlaces,
  loadSelfMatches,
} from "../check-in";
import { checkInDisplayName } from "../check-in/model";
import { isWithinQuietHours } from "../concierge/channel-choice";
import { loadLiveEvent } from "../live/load";
import { ownedEvent } from "../live/store";

export class ArrivalError extends Error {
  constructor(
    readonly code: "FORBIDDEN" | "NOT_FOUND" | "BAD_REQUEST",
    message: string,
  ) {
    super(message);
    this.name = "ArrivalError";
  }
}

const has = (actor: Pick<ApiActor, "scopes">, scope: string) =>
  actor.scopes.includes("*") || actor.scopes.includes(scope);

const personColumns = {
  id: people.id,
  displayName: people.displayName,
  givenName: people.givenName,
  familyName: people.familyName,
  isMinor: people.isMinor,
  birthDate: people.birthDate,
  ageBand: people.ageBand,
};
type PersonRow = {
  readonly id: string;
  readonly displayName: string;
  readonly givenName: string | null;
  readonly familyName: string | null;
  readonly isMinor: boolean;
  readonly birthDate: string | null;
  readonly ageBand: string;
};

/** The juniors this person is a verified guardian of. */
async function juniorsOf(guardianId: string): Promise<PersonRow[]> {
  return getDatabase()
    .select(personColumns)
    .from(guardianships)
    .innerJoin(people, eq(people.id, guardianships.minorId))
    .where(
      and(
        eq(guardianships.guardianId, guardianId),
        eq(guardianships.verified, true),
        eq(guardianships.reviewStatus, "verified"),
        eq(people.status, "active"),
        eq(people.isMinor, true),
      ),
    )
    .orderBy(people.displayName)
    .limit(12);
}

async function loadPeople(ids: readonly string[]): Promise<PersonRow[]> {
  if (ids.length === 0) return [];
  return getDatabase()
    .select(personColumns)
    .from(people)
    .where(and(inArray(people.id, [...ids]), eq(people.status, "active")));
}

async function switchesOf(
  ids: readonly string[],
): Promise<Map<string, LocationSwitches>> {
  if (ids.length === 0) return new Map();
  const rows = await getDatabase()
    .select()
    .from(locationPreferences)
    .where(inArray(locationPreferences.personId, [...ids]));
  return new Map(
    rows.map((row) => [
      row.personId,
      {
        arrivalCheckIn: row.arrivalCheckIn,
        shareEta: row.shareEta,
        nearbySuggestions: row.nearbySuggestions,
      },
    ]),
  );
}

const OFF: LocationSwitches = {
  arrivalCheckIn: false,
  shareEta: false,
  nearbySuggestions: false,
};

const SWITCH_NOTES = {
  GUARDIAN_ONLY: "A parent or guardian turns this on from their own app.",
  NOT_FOR_UNDER_13: "Not available for players under 13.",
} as const;

function preferenceOut(input: {
  readonly person: PersonRow;
  readonly switches: LocationSwitches;
  readonly by: "self" | "guardian";
  readonly now: Date;
}): LocationPreference {
  const ageBand = currentAgeBand(input.person, input.now);
  const rules = LOCATION_SWITCHES.map((key) => ({
    key,
    rule: locationSwitchRule({
      ageBand,
      isMinor: input.person.isMinor,
      by: input.by,
      key,
      value: true,
    }),
  }));
  return {
    personId: input.person.id,
    displayName: checkInDisplayName(input.person),
    isJunior: input.person.isMinor,
    under13: ageBand === "under-13",
    switches: input.switches,
    mayTurnOn: Object.fromEntries(
      rules.map(({ key, rule }) => [key, rule.allowed]),
    ) as LocationSwitches,
    notes: rules.flatMap(({ key, rule }) =>
      rule.allowed ? [] : [{ key, text: SWITCH_NOTES[rule.reason] }],
    ),
  };
}

export async function loadLocationPreferences(input: {
  readonly actor: ApiActor;
  readonly now: Date;
}): Promise<LocationPreferences> {
  const [[me], juniors] = await Promise.all([
    loadPeople([input.actor.personId]),
    juniorsOf(input.actor.personId),
  ]);
  if (!me) throw new ArrivalError("NOT_FOUND", "This person was not found.");
  const switches = await switchesOf([me.id, ...juniors.map((j) => j.id)]);
  return {
    me: preferenceOut({
      person: me,
      switches: switches.get(me.id) ?? OFF,
      by: "self",
      now: input.now,
    }),
    juniors: juniors.map((person) =>
      preferenceOut({
        person,
        switches: switches.get(person.id) ?? OFF,
        by: "guardian",
        now: input.now,
      }),
    ),
  };
}

/** Change one switch, for oneself or (a verified guardian) for a junior. */
export async function setLocationPreference(input: {
  readonly actor: ApiActor;
  readonly personId?: string;
  readonly key: LocationSwitch;
  readonly value: boolean;
  readonly requestId: string;
  readonly now: Date;
}): Promise<LocationPreferences> {
  const forJunior = input.personId && input.personId !== input.actor.personId;
  const subject = forJunior
    ? (await juniorsOf(input.actor.personId)).find(
        (junior) => junior.id === input.personId,
      )
    : (await loadPeople([input.actor.personId]))[0];
  if (!subject) {
    throw new ArrivalError("NOT_FOUND", "This person was not found.");
  }
  const rule = locationSwitchRule({
    ageBand: currentAgeBand(subject, input.now),
    isMinor: subject.isMinor,
    by: forJunior ? "guardian" : "self",
    key: input.key,
    value: input.value,
  });
  if (!rule.allowed) {
    throw new ArrivalError("FORBIDDEN", SWITCH_NOTES[rule.reason]);
  }
  const database = getDatabase();
  const before = (await switchesOf([subject.id])).get(subject.id) ?? OFF;
  const next = { ...before, [input.key]: input.value };
  await database
    .insert(locationPreferences)
    .values({
      personId: subject.id,
      ...next,
      updatedByPersonId: input.actor.personId,
      updatedAt: input.now,
    })
    .onConflictDoUpdate({
      target: locationPreferences.personId,
      // Only the switch being changed: a change made by someone else at the
      // same moment (a guardian and the junior) is never written back (F27).
      set: {
        [input.key]: input.value,
        updatedByPersonId: input.actor.personId,
        updatedAt: input.now,
      },
    });
  // Off means gone: what was shared under the switch is deleted with it.
  if (input.key === "shareEta" && !input.value) {
    await database
      .delete(arrivalEtas)
      .where(eq(arrivalEtas.personId, subject.id));
  }
  if (input.key === "nearbySuggestions" && !input.value) {
    await database
      .delete(nearbyAreas)
      .where(eq(nearbyAreas.personId, subject.id));
  }
  if (before[input.key] !== input.value) {
    await database.insert(auditLog).values({
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "arrival.preference_changed",
      entityType: "location-preference",
      entityId: subject.id,
      beforeHash: stableHash(before),
      afterHash: stableHash(next),
      reason: `${input.key} turned ${input.value ? "on" : "off"}${forJunior ? " by a guardian" : ""}.`,
      traceId: input.requestId,
      createdAt: input.now,
    });
  }
  log.info("arrival.preference.changed", {
    key: input.key,
    value: input.value,
    byGuardian: Boolean(forJunior),
  });
  return loadLocationPreferences({ actor: input.actor, now: input.now });
}

/* ----------------------------------------------------------------- today */

const sessionClub = sql<string>`coalesce(${programs.organizationId}, ${eventTypes.organizationId}, ${venues.organizationId})`;

/** The clubs a person could have something on at, near this moment. */
async function clubsOf(personId: string, at: Date): Promise<string[]> {
  const database = getDatabase();
  const from = new Date(at.getTime() - 2 * 3_600_000);
  const until = new Date(at.getTime() + 6 * 3_600_000);
  const [participants, booked, registered] = await Promise.all([
    database
      .select({ id: organizationParticipants.organizationId })
      .from(organizationParticipants)
      .where(
        and(
          eq(organizationParticipants.personId, personId),
          eq(organizationParticipants.status, "active"),
        ),
      )
      .limit(8),
    database
      .selectDistinct({ id: catalogFulfillments.organizationId })
      .from(catalogFulfillments)
      .innerJoin(
        catalogSessionOccurrences,
        eq(
          catalogFulfillments.catalogSessionOccurrenceId,
          catalogSessionOccurrences.id,
        ),
      )
      .where(
        and(
          bookingIncludesPerson([personId]),
          gt(catalogSessionOccurrences.endsAt, from),
          lt(catalogSessionOccurrences.startsAt, until),
        ),
      )
      .limit(8),
    database
      .selectDistinct({ id: sessionClub })
      .from(registrations)
      .innerJoin(sessions, eq(registrations.sessionId, sessions.id))
      .leftJoin(programs, eq(sessions.programId, programs.id))
      .leftJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
      .leftJoin(venues, eq(sessions.venueId, venues.id))
      .where(
        and(
          eq(registrations.personId, personId),
          gt(sessions.endsAt, from),
          lt(sessions.startsAt, until),
        ),
      )
      .limit(8),
  ]);
  return [
    ...new Set(
      [...participants, ...booked, ...registered].flatMap((row) =>
        row.id ? [row.id] : [],
      ),
    ),
  ].slice(0, 8);
}

type EtaRow = typeof arrivalEtas.$inferSelect;

function etaOut(row: EtaRow): ArrivalCommitment["eta"] {
  const reportedAt = row.reportedAt.toISOString();
  return row.status === "arrived"
    ? { status: "arrived", reportedAt }
    : {
        status: "on-the-way",
        etaMinutes: (etaBucket(row.etaMinutes ?? 60) ?? 60) as 5,
        reportedAt,
      };
}

const isEtaKind = (kind: string): kind is ArrivalTarget["kind"] =>
  kind === "catalog-session" ||
  kind === "session" ||
  kind === "court-booking" ||
  kind === "match";

/**
 * What the caller (and each junior they are a verified guardian of) has on
 * near now, with the club places to watch for. The phone turns this into at
 * most a handful of regions; nothing here says where anyone is.
 */
export async function loadArrivalToday(input: {
  readonly actor: ApiActor;
  readonly at: Date;
  readonly now: Date;
}): Promise<ArrivalToday> {
  await purgeExpiredArrivalData(input.now);
  const [[me], juniors] = await Promise.all([
    loadPeople([input.actor.personId]),
    juniorsOf(input.actor.personId),
  ]);
  if (!me) throw new ArrivalError("NOT_FOUND", "This person was not found.");
  const subjects = [me, ...juniors];
  const switches = await switchesOf(subjects.map((person) => person.id));
  const commitments: ArrivalCommitment[] = [];
  for (const person of subjects) {
    const mine = switches.get(person.id) ?? OFF;
    for (const organizationId of await clubsOf(person.id, input.at)) {
      const [loaded, places, [club]] = await Promise.all([
        loadSelfMatches({ organizationId, personId: person.id, at: input.at }),
        loadArrivalPlaces(organizationId),
        getDatabase()
          .select({ name: organizations.name })
          .from(organizations)
          .where(eq(organizations.id, organizationId))
          .limit(1),
      ]);
      if (loaded.candidates.length === 0) continue;
      const placeNames = await getDatabase()
        .select({ id: venues.id, name: venues.name })
        .from(venues)
        .where(eq(venues.organizationId, organizationId));
      const nameOf = new Map(placeNames.map((row) => [row.id, row.name]));
      for (const candidate of loaded.candidates) {
        const { match } = candidate;
        if (!isEtaKind(match.target.kind)) continue;
        // Nothing to watch for once the clock alone has closed it.
        if (match.blockers.some((blocker) => blocker.code === "too-late")) {
          continue;
        }
        const own = match.placeId
          ? places.filter((place) => place.id === match.placeId)
          : [];
        commitments.push({
          organizationId,
          organizationName: club?.name ?? "Club",
          personId: person.id,
          personName: checkInDisplayName(person),
          forJunior: person.id !== me.id,
          target: { kind: match.target.kind, id: match.target.id },
          label: match.label,
          title: match.title,
          startsAt: match.startsAt,
          endsAt: match.endsAt,
          opensAt: candidate.opensAt.toISOString(),
          ...(match.placeName ? { placeName: match.placeName } : {}),
          ...(match.courtName ? { courtName: match.courtName } : {}),
          state: match.state,
          places: (own.length > 0 ? own : places).slice(0, 3).map((place) => ({
            ...place,
            name: nameOf.get(place.id) ?? "Club",
          })),
          radiusMeters: loaded.settings.arrivalRadiusMeters,
          arrivalCheckIn:
            loaded.settings.arrivalCheckIn &&
            (person.isMinor ? mine.arrivalCheckIn : true),
          tapCheckIn: loaded.settings.selfCheckIn && !person.isMinor,
          shareEta: mine.shareEta,
        });
      }
    }
  }
  const etaRows =
    commitments.length > 0
      ? await getDatabase()
          .select()
          .from(arrivalEtas)
          .where(
            and(
              inArray(
                arrivalEtas.personId,
                subjects.map((person) => person.id),
              ),
              gt(arrivalEtas.expiresAt, input.now),
            ),
          )
      : [];
  const etaOf = new Map(
    etaRows.map((row) => [
      `${row.personId}:${row.targetKind}:${row.targetId}`,
      row,
    ]),
  );
  return {
    commitments: commitments
      .map((commitment) => {
        const eta = etaOf.get(
          `${commitment.personId}:${commitment.target.kind}:${commitment.target.id}`,
        );
        return eta ? { ...commitment, eta: etaOut(eta) } : commitment;
      })
      .sort(
        (left, right) =>
          Date.parse(left.startsAt) - Date.parse(right.startsAt) ||
          left.target.id.localeCompare(right.target.id),
      )
      .slice(0, 12),
    etaHorizonMinutes: ARRIVAL_ETA_HORIZON_MINUTES,
    asOf: input.now.toISOString(),
  };
}

/* ------------------------------------------------------------------- ETA */

/**
 * The phone says "on the way, about N minutes" or "arrived" for one
 * commitment. Kept only when sharing is on for that person, the commitment
 * is theirs and it is within the horizon; one row, overwritten in place.
 */
export async function reportArrivalEta(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly target: ArrivalTarget;
  readonly forPersonId?: string;
  readonly status: "on-the-way" | "arrived";
  readonly etaMinutes?: number;
  readonly now: Date;
}): Promise<{ status: "saved" | "not-shared" }> {
  const forJunior =
    input.forPersonId && input.forPersonId !== input.actor.personId;
  const subject = forJunior
    ? (await juniorsOf(input.actor.personId)).find(
        (junior) => junior.id === input.forPersonId,
      )
    : (await loadPeople([input.actor.personId]))[0];
  if (!subject) {
    throw new ArrivalError("NOT_FOUND", "This person was not found.");
  }
  const switches = (await switchesOf([subject.id])).get(subject.id) ?? OFF;
  if (!switches.shareEta) return { status: "not-shared" };
  const { candidates } = await loadSelfMatches({
    organizationId: input.organizationId,
    personId: subject.id,
    at: input.now,
  });
  const match = candidates.find(
    (candidate) =>
      candidate.match.target.kind === input.target.kind &&
      candidate.match.target.id === input.target.id,
  )?.match;
  if (!match) {
    throw new ArrivalError(
      "NOT_FOUND",
      "This is not something you are booked on right now.",
    );
  }
  const starts = Date.parse(match.startsAt);
  const ends = new Date(match.endsAt);
  if (
    input.now.getTime() < starts - ARRIVAL_ETA_HORIZON_MINUTES * 60_000 ||
    input.now >= ends
  ) {
    return { status: "not-shared" };
  }
  const values = {
    organizationId: input.organizationId,
    personId: subject.id,
    targetKind: input.target.kind,
    targetId: input.target.id,
    status: input.status,
    etaMinutes:
      input.status === "on-the-way" ? (input.etaMinutes ?? null) : null,
    reportedAt: input.now,
    expiresAt: ends,
  };
  await getDatabase()
    .insert(arrivalEtas)
    .values(values)
    .onConflictDoUpdate({
      target: [
        arrivalEtas.personId,
        arrivalEtas.targetKind,
        arrivalEtas.targetId,
      ],
      set: values,
    });
  log.info("arrival.eta.reported", {
    kind: input.target.kind,
    status: input.status,
    forJunior: Boolean(forJunior),
  });
  if (
    input.target.kind === "session" ||
    input.target.kind === "catalog-session"
  ) {
    await pushArrivalActivity({
      organizationId: input.organizationId,
      target: { kind: input.target.kind, id: input.target.id },
      now: input.now,
    }).catch(() => undefined);
  }
  return { status: "saved" };
}

/** "Stop sharing now": every ETA of the person is deleted. */
export async function stopArrivalEtas(input: {
  readonly actor: ApiActor;
  readonly forPersonId?: string;
}): Promise<{ removed: number }> {
  const forJunior =
    input.forPersonId && input.forPersonId !== input.actor.personId;
  if (
    forJunior &&
    !(await juniorsOf(input.actor.personId)).some(
      (junior) => junior.id === input.forPersonId,
    )
  ) {
    throw new ArrivalError("NOT_FOUND", "This person was not found.");
  }
  const removed = await getDatabase()
    .delete(arrivalEtas)
    .where(
      eq(
        arrivalEtas.personId,
        forJunior ? input.forPersonId! : input.actor.personId,
      ),
    )
    .returning({ id: arrivalEtas.id });
  return { removed: removed.length };
}

/**
 * Retention: ETAs and Lock Screen bookkeeping of commitments that have
 * ended are deleted. Called by every read and by the retention cron, so
 * nothing outlives its commitment by more than the gap between two calls.
 */
export async function purgeExpiredArrivalData(
  now: Date,
): Promise<{ etas: number; activities: number }> {
  const database = getDatabase();
  const [etas, activities] = await Promise.all([
    database
      .delete(arrivalEtas)
      .where(lte(arrivalEtas.expiresAt, now))
      .returning({ id: arrivalEtas.id }),
    database
      .delete(arrivalActivityUpdates)
      .where(lte(arrivalActivityUpdates.expiresAt, now))
      .returning({ id: arrivalActivityUpdates.targetId }),
  ]);
  return { etas: etas.length, activities: activities.length };
}

/** The retention cron: expired ETAs, and areas not refreshed for 30 days. */
export async function runArrivalRetention(input: { readonly now: Date }) {
  const purged = await purgeExpiredArrivalData(input.now);
  const areas = await getDatabase()
    .delete(nearbyAreas)
    .where(
      lt(
        nearbyAreas.reportedAt,
        new Date(input.now.getTime() - 30 * 86_400_000),
      ),
    )
    .returning({ id: nearbyAreas.personId });
  const result = { ...purged, areas: areas.length };
  log.info("arrival.retention.completed", result);
  return result;
}

/* ---------------------------------------------------------- who's coming */

type BoardTarget = WhoIsComing["target"];

interface Roster {
  readonly title: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly placeName?: string;
  readonly coachPersonIds: readonly string[];
  readonly members: readonly {
    readonly personId: string;
    readonly checkedIn: boolean;
  }[];
}

async function loadRoster(
  organizationId: string,
  target: BoardTarget,
): Promise<Roster | undefined> {
  const database = getDatabase();
  if (target.kind === "catalog-session") {
    const [occurrence] = await database
      .select({
        title: catalogItems.title,
        startsAt: catalogSessionOccurrences.startsAt,
        endsAt: catalogSessionOccurrences.endsAt,
        coachPersonIds: catalogSessionOccurrences.coachPersonIds,
      })
      .from(catalogSessionOccurrences)
      .innerJoin(
        catalogItems,
        eq(catalogSessionOccurrences.catalogItemId, catalogItems.id),
      )
      .where(
        and(
          eq(catalogSessionOccurrences.id, target.id),
          eq(catalogItems.organizationId, organizationId),
        ),
      )
      .limit(1);
    if (!occurrence) return undefined;
    const rows = await database
      .select({
        bookingId: catalogFulfillments.id,
        personId: catalogFulfillments.personId,
        details: catalogFulfillments.details,
        attendance: participationAttendance.status,
      })
      .from(catalogFulfillments)
      .leftJoin(
        participationAttendance,
        eq(participationAttendance.bookingId, catalogFulfillments.id),
      )
      .where(
        and(
          eq(catalogFulfillments.organizationId, organizationId),
          eq(catalogFulfillments.catalogSessionOccurrenceId, target.id),
          inArray(catalogFulfillments.status, [
            "held",
            "pending",
            "ready",
            "fulfilled",
          ]),
        ),
      );
    const named = await attendeesByBooking(rows.map((row) => row.bookingId));
    return {
      title: occurrence.title,
      startsAt: occurrence.startsAt,
      endsAt: occurrence.endsAt,
      coachPersonIds: occurrence.coachPersonIds ?? [],
      members: rows.flatMap((row) =>
        bookingPlayerIds({
          personId: row.personId,
          quantity: Number(row.details.quantity ?? 1) || 1,
          attendees: named.get(row.bookingId) ?? [],
        }).map((personId) => ({
          personId,
          checkedIn: row.attendance === "attended",
        })),
      ),
    };
  }
  const [session] = await database
    .select({
      title: sessions.title,
      startsAt: sessions.startsAt,
      endsAt: sessions.endsAt,
      coachPersonId: sessions.coachPersonId,
      placeName: venues.name,
      organizationId: sessionClub,
    })
    .from(sessions)
    .leftJoin(programs, eq(sessions.programId, programs.id))
    .leftJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
    .leftJoin(venues, eq(sessions.venueId, venues.id))
    .where(eq(sessions.id, target.id))
    .limit(1);
  if (!session || session.organizationId !== organizationId) return undefined;
  const rows = await database
    .select({ personId: registrations.personId, status: registrations.status })
    .from(registrations)
    .where(
      and(
        eq(registrations.sessionId, target.id),
        inArray(registrations.status, ["pending", "confirmed", "checked-in"]),
      ),
    );
  return {
    title: session.title,
    startsAt: session.startsAt,
    endsAt: session.endsAt,
    ...(session.placeName ? { placeName: session.placeName } : {}),
    coachPersonIds: session.coachPersonId ? [session.coachPersonId] : [],
    members: rows.map((row) => ({
      personId: row.personId,
      checkedIn: row.status === "checked-in",
    })),
  };
}

/** Each person's state for one thing: the ledger, then the latest ETA. */
async function statesFor(input: {
  readonly organizationId: string;
  readonly target: { readonly kind: string; readonly id: string };
  readonly members: readonly {
    readonly personId: string;
    readonly checkedIn: boolean;
  }[];
  readonly now: Date;
}) {
  const database = getDatabase();
  const ids = [...new Set(input.members.map((member) => member.personId))];
  if (ids.length === 0) return [];
  const [persons, switches, ledger, etas, legacy] = await Promise.all([
    loadPeople(ids),
    switchesOf(ids),
    database
      .select({ personId: checkIns.personId })
      .from(checkIns)
      .where(
        and(
          eq(checkIns.organizationId, input.organizationId),
          eq(checkIns.targetKind, input.target.kind),
          eq(checkIns.targetId, input.target.id),
        ),
      ),
    database
      .select()
      .from(arrivalEtas)
      .where(
        and(
          eq(arrivalEtas.organizationId, input.organizationId),
          eq(arrivalEtas.targetKind, input.target.kind),
          eq(arrivalEtas.targetId, input.target.id),
          gt(arrivalEtas.expiresAt, input.now),
        ),
      ),
    // The earlier per-trip "Share trip ETA" card still reports here.
    input.target.kind === "session"
      ? database
          .select({
            personId: sessionArrivalSignals.personId,
            status: sessionArrivalSignals.status,
            seconds: sessionArrivalSignals.travelDurationSeconds,
          })
          .from(sessionArrivalSignals)
          .where(
            and(
              eq(sessionArrivalSignals.sessionId, input.target.id),
              eq(sessionArrivalSignals.role, "player"),
              gt(sessionArrivalSignals.expiresAt, input.now),
            ),
          )
      : Promise.resolve([]),
  ]);
  const personOf = new Map(persons.map((person) => [person.id, person]));
  const checked = new Set([
    ...ledger.map((row) => row.personId),
    ...input.members.flatMap((member) =>
      member.checkedIn ? [member.personId] : [],
    ),
  ]);
  const etaOf = new Map(etas.map((row) => [row.personId, row]));
  const legacyOf = new Map(legacy.map((row) => [row.personId, row]));
  return ids.flatMap((personId) => {
    const person = personOf.get(personId);
    if (!person) return [];
    const eta = etaOf.get(personId);
    const trip = legacyOf.get(personId);
    const sharing = (switches.get(personId) ?? OFF).shareEta || Boolean(trip);
    const minutes =
      eta?.status === "on-the-way"
        ? (eta.etaMinutes ?? undefined)
        : !eta && trip && trip.status !== "arrived"
          ? etaBucket(Math.ceil(trip.seconds / 60))
          : undefined;
    const state: ArrivalState = checked.has(personId)
      ? "here"
      : !sharing
        ? "not-sharing"
        : eta?.status === "arrived" || (!eta && trip?.status === "arrived")
          ? "here"
          : minutes !== undefined
            ? "on-the-way"
            : "no-signal";
    return [
      {
        personId,
        name: checkInDisplayName(person),
        displayName: checkInDisplayName(person),
        isJunior: person.isMinor,
        state,
        ...(state === "on-the-way" && minutes !== undefined
          ? { etaMinutes: minutes }
          : {}),
        checkedIn: checked.has(personId),
      },
    ];
  });
}

/**
 * "Who's coming" for one session: the desk and the director see any
 * session; a coach sees the sessions they run; everyone else is refused.
 * No money, no health, no position: a state and a bucket of minutes.
 */
export async function loadWhoIsComing(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly target: BoardTarget;
  readonly now: Date;
}): Promise<WhoIsComing> {
  let access: { readonly all: boolean };
  try {
    access = checkInStaffAccess(input.actor);
  } catch {
    throw new ArrivalError(
      "FORBIDDEN",
      "Your role can't see who is on the way. The session's coach and the front desk can.",
    );
  }
  await purgeExpiredArrivalData(input.now);
  const roster = await loadRoster(input.organizationId, input.target);
  if (
    !roster ||
    (!access.all && !roster.coachPersonIds.includes(input.actor.personId))
  ) {
    throw new ArrivalError("NOT_FOUND", "This session was not found.");
  }
  const entries = sortArrivals(
    await statesFor({
      organizationId: input.organizationId,
      target: input.target,
      members: roster.members,
      now: input.now,
    }),
  );
  return {
    target: input.target,
    title: roster.title,
    startsAt: roster.startsAt.toISOString(),
    endsAt: roster.endsAt.toISOString(),
    ...(roster.placeName ? { placeName: roster.placeName } : {}),
    summary: summarizeArrivals(entries),
    people: entries.map((entry) => ({
      personId: entry.personId,
      displayName: entry.displayName,
      isJunior: entry.isJunior,
      state: entry.state,
      ...(entry.etaMinutes !== undefined
        ? { etaMinutes: entry.etaMinutes }
        : {}),
      checkedIn: entry.checkedIn,
    })),
    asOf: input.now.toISOString(),
  };
}

/**
 * Update the coach's Lock Screen summary for a session: only when the
 * number here or the next arrival changed, and at most about once a minute.
 * Called after an ETA or a check-in changes.
 */
export async function pushArrivalActivity(input: {
  readonly organizationId: string;
  readonly target: BoardTarget;
  readonly now: Date;
}): Promise<{ status: "sent" | "held" | "not-configured" }> {
  const roster = await loadRoster(input.organizationId, input.target);
  if (!roster) return { status: "held" };
  const summary = summarizeArrivals(
    await statesFor({
      organizationId: input.organizationId,
      target: input.target,
      members: roster.members,
      now: input.now,
    }),
  );
  const database = getDatabase();
  const [last] = await database
    .select()
    .from(arrivalActivityUpdates)
    .where(
      and(
        eq(arrivalActivityUpdates.targetKind, input.target.kind),
        eq(arrivalActivityUpdates.targetId, input.target.id),
      ),
    )
    .limit(1);
  const next = { here: summary.here, nextMinutes: summary.nextMinutes };
  if (
    !arrivalActivityUpdateDue({
      last: last
        ? {
            here: last.here,
            nextMinutes: last.nextMinutes ?? undefined,
            sentAt: last.sentAt.getTime(),
          }
        : undefined,
      next,
      now: input.now.getTime(),
    })
  ) {
    return { status: "held" };
  }
  const values = {
    targetKind: input.target.kind,
    targetId: input.target.id,
    here: next.here,
    nextMinutes: next.nextMinutes ?? null,
    sentAt: input.now,
    expiresAt: roster.endsAt,
  };
  await database
    .insert(arrivalActivityUpdates)
    .values(values)
    .onConflictDoUpdate({
      target: [
        arrivalActivityUpdates.targetKind,
        arrivalActivityUpdates.targetId,
      ],
      set: values,
    });
  const published = await publishLiveActivity({
    organizationId: input.organizationId,
    kind: "coach",
    subjectId: input.target.id,
    contentState: {
      title: roster.title,
      subtitle: roster.placeName ?? "Who's coming",
      status: `${summary.here} of ${summary.total} here`,
      startsAt: roster.startsAt.toISOString(),
      phase: "prepare",
      ...(roster.placeName ? { venueName: roster.placeName } : {}),
      rosterSummary: summary.line,
    },
    now: input.now,
  });
  return { status: published.configured ? "sent" : "not-configured" };
}

/* ------------------------------------------------------------ event desk */

/**
 * An event's teams by division: here, on the way, not yet; the missing
 * first; and the pools or first-round matches whose every team is checked
 * in ("Ready to start"). The desk and the director only.
 */
export async function loadEventDeskArrivals(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly sessionId: string;
  readonly now: Date;
}): Promise<EventDeskArrivals> {
  if (!has(input.actor, "sessions:write")) {
    throw new ArrivalError(
      "FORBIDDEN",
      "Your role can't see team arrivals. The event's desk and director can.",
    );
  }
  await ownedEvent(input.organizationId, input.sessionId);
  await purgeExpiredArrivalData(input.now);
  const event = await loadLiveEvent({ sessionId: input.sessionId }, "operator");
  if (!event) throw new ArrivalError("NOT_FOUND", "This event was not found.");
  const memberIds = [
    ...new Set(
      event.divisions.flatMap((division) =>
        division.teams.flatMap((team) => team.memberIds),
      ),
    ),
  ];
  const states = await statesFor({
    organizationId: input.organizationId,
    target: { kind: "session", id: input.sessionId },
    members: memberIds.map((personId) => ({
      personId,
      checkedIn: Boolean(event.people[personId]?.checkedInAt),
    })),
    now: input.now,
  });
  const stateOf = new Map(states.map((entry) => [entry.personId, entry]));
  const divisions = event.divisions.map((division) => {
    const teams = division.teams.map((team) => {
      const members = team.memberIds.map((personId) => stateOf.get(personId));
      const checkedIn = members.filter((member) => member?.checkedIn).length;
      // A team is here when every member is checked in, not merely nearby.
      const state =
        team.memberIds.length > 0 && checkedIn === team.memberIds.length
          ? ("here" as const)
          : teamArrivalState(
              members.map((member) =>
                member?.checkedIn
                  ? "here"
                  : member?.state === "here"
                    ? "on-the-way"
                    : (member?.state ?? "not-sharing"),
              ),
            );
      const etas = members.flatMap((member) =>
        member?.etaMinutes ? [member.etaMinutes] : [],
      );
      return {
        id: team.id,
        name: team.name,
        state,
        ...(state === "on-the-way" && etas.length > 0
          ? { etaMinutes: Math.max(...etas) }
          : {}),
        checkedIn,
        size: team.memberIds.length,
      };
    });
    const pools = Object.entries(division.pools).map(([name, teamIds]) => ({
      name: /^pool/i.test(name) ? name : `Pool ${name}`,
      teamIds,
    }));
    const firstRound = division.matches
      .filter((match) => match.round === 1 && match.teamAId && match.teamBId)
      .map((match) => ({
        name: match.label ?? `Round 1, match ${match.position + 1}`,
        teamIds: [match.teamAId!, match.teamBId!],
      }));
    const arrivals = divisionArrivals({
      teams,
      groups: pools.length > 0 ? pools : firstRound,
    });
    const missing = arrivals.teams.filter((team) => team.state !== "here");
    return {
      id: division.id,
      name: division.name,
      here: arrivals.here,
      onTheWay: arrivals.onTheWay,
      notYet: arrivals.notYet,
      teams: arrivals.teams,
      readyToStart: arrivals.readyToStart,
      ...(missing.length > 0
        ? {
            missingMessage: `Check-in is open for ${division.name} at ${event.session.title}. Still to check in: ${missing
              .map((team) => team.name)
              .slice(0, 12)
              .join(
                ", ",
              )}. Please come to the desk, or check in from the Duna app when you arrive.`,
          }
        : {}),
    };
  });
  return {
    sessionId: input.sessionId,
    divisions,
    everyoneHere:
      divisions.length > 0 &&
      divisions.every(
        (division) =>
          division.teams.length > 0 &&
          division.onTheWay === 0 &&
          division.notYet === 0,
      ),
    asOf: input.now.toISOString(),
  };
}

/* ---------------------------------------------------------------- nearby */

export interface NearbyItem {
  readonly kind: "game" | "open-play" | "event";
  readonly title: string;
  readonly startsAt?: string;
  readonly path: string;
}

/** Looks up what is on near a point; the router passes Duna's search. */
export type NearbyFinder = (input: {
  readonly latitude: number;
  readonly longitude: number;
  readonly radiusKm: number;
  readonly personId: string;
  readonly now: Date;
  readonly timezone: string;
}) => Promise<readonly NearbyItem[]>;

const NEARBY_RADIUS_KM = 30;

function safeTimezone(timezone: string): string {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return timezone;
  } catch {
    return "UTC";
  }
}

/**
 * The phone says which city-sized cell it is in. Duna keeps only the latest
 * cell, answers with what is on near its middle, and says whether to show
 * one notification: only for a new area, once per area per day, never in
 * quiet hours. Never for a junior under 13; for an older junior only when a
 * guardian turned it on (the switch itself enforces both).
 */
export async function reportNearbyArea(input: {
  readonly actor: ApiActor;
  readonly cell: string;
  readonly source: "open" | "background";
  readonly timezone: string;
  readonly now: Date;
  readonly find: NearbyFinder;
}): Promise<NearbySuggestions> {
  const off: NearbySuggestions = {
    status: "off",
    newArea: false,
    counts: { games: 0, openPlay: 0, events: 0 },
    items: [],
  };
  const [person] = await loadPeople([input.actor.personId]);
  if (!person)
    throw new ArrivalError("NOT_FOUND", "This person was not found.");
  const switches = (await switchesOf([person.id])).get(person.id) ?? OFF;
  if (
    !switches.nearbySuggestions ||
    currentAgeBand(person, input.now) === "under-13"
  ) {
    return off;
  }
  const center = nearbyCellCenter(input.cell);
  if (!center) throw new ArrivalError("BAD_REQUEST", "That area is not valid.");
  const timezone = safeTimezone(input.timezone);
  const today = localDateOf(input.now.getTime(), timezone);
  const database = getDatabase();
  const [[previous], [quiet]] = await Promise.all([
    database
      .select()
      .from(nearbyAreas)
      .where(eq(nearbyAreas.personId, person.id))
      .limit(1),
    database
      .select()
      .from(personChannelPreferences)
      .where(eq(personChannelPreferences.personId, person.id))
      .limit(1),
  ]);
  const [items, placeRows] = await Promise.all([
    input.find({
      ...center,
      radiusKm: NEARBY_RADIUS_KM,
      personId: person.id,
      now: input.now,
      timezone,
    }),
    database
      .select({
        locality: venues.locality,
        latitude: venues.latitude,
        longitude: venues.longitude,
      })
      .from(venues)
      .where(
        and(
          isNotNull(venues.locality),
          sql`${venues.latitude} BETWEEN ${center.latitude - 0.4} AND ${center.latitude + 0.4}`,
          sql`${venues.longitude} BETWEEN ${center.longitude - 0.4} AND ${center.longitude + 0.4}`,
        ),
      )
      .limit(40),
  ]);
  const areaName = placeRows
    .map((row) => ({
      name: row.locality!,
      meters: geoDistanceMeters(center, {
        latitude: row.latitude!,
        longitude: row.longitude!,
      }),
    }))
    .sort((left, right) => left.meters - right.meters)[0]?.name;
  const counts = {
    games: items.filter((item) => item.kind === "game").length,
    openPlay: items.filter((item) => item.kind === "open-play").length,
    events: items.filter((item) => item.kind === "event").length,
  };
  const total = counts.games + counts.openPlay + counts.events;
  const newArea = Boolean(previous) && previous!.cell !== input.cell;
  const notify = nearbyNoticeDue({
    cell: input.cell,
    previousCell: previous?.cell,
    notifiedCell: previous?.notifiedCell ?? undefined,
    notifiedOn: previous?.notifiedOn ?? undefined,
    today,
    inQuietHours:
      quiet?.quietHoursStart && quiet.quietHoursEnd
        ? isWithinQuietHours(input.now, {
            start: quiet.quietHoursStart,
            end: quiet.quietHoursEnd,
            timezone: quiet.timezone ?? timezone,
          })
        : false,
    count: total,
  });
  const values = {
    cell: input.cell,
    reportedAt: input.now,
    updatedAt: input.now,
    ...(notify ? { notifiedCell: input.cell, notifiedOn: today } : {}),
  };
  await database
    .insert(nearbyAreas)
    .values({ personId: person.id, ...values })
    .onConflictDoUpdate({ target: nearbyAreas.personId, set: values });
  log.info("arrival.nearby.reported", {
    source: input.source,
    newArea,
    notified: notify,
    results: total,
  });
  const said = (count: number, one: string, many: string) =>
    count > 0 ? [`${count} ${count === 1 ? one : many}`] : [];
  return {
    status: "ok",
    ...(areaName ? { areaName } : {}),
    newArea,
    counts,
    items: items.slice(0, 5).map((item) => ({ ...item })),
    ...(notify
      ? {
          notice: {
            title: areaName ? `You're in ${areaName}` : "Games near you",
            body: `${[
              ...said(counts.games, "game", "games"),
              ...said(
                counts.openPlay,
                "open play session",
                "open play sessions",
              ),
              ...said(counts.events, "event", "events"),
            ].join(", ")} near you. Open Duna to see them.`,
          },
        }
      : {}),
  };
}
