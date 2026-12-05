/**
 * Smart check-in (CHECKIN): one scan answers who it is and what they can be
 * checked in to; one confirm records it. docs/product/check-in.md.
 *
 * Attendance is written ONLY by the writers that already own each kind of
 * thing (`recordParticipationAttendance`, `recordSessionAttendance`,
 * `recordActivityAttendance`). This service chooses the writer, then adds a
 * row to the arrival ledger and the audit log.
 */
import {
  judgeArrivalEvidence,
  normalizeDunaMemberId,
  type ArrivalPlace,
} from "@duna/core";
import {
  auditLog,
  checkIns,
  checkInSettings,
  getDatabase,
  guardianships,
  locationPreferences,
  organizationMemberships,
  organizationParticipants,
  people,
  staffArrivals,
  venues,
} from "@duna/db";
import { log } from "@duna/observability";
import { localDateOf } from "@duna/scheduling";
import {
  and,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNotNull,
  or,
  sql,
} from "drizzle-orm";
import { recordActivityAttendance } from "../../attendance-service";
import { stableHash } from "../../canonical";
import type {
  CheckInArrivalEvidence,
  CheckInConfirm,
  CheckInMatch,
  CheckInPerson,
  CheckInResolve,
  CheckInSelf,
  CheckInSelfTodo,
  CheckInSettings,
  CheckInTarget,
  CheckInToday,
} from "../../contracts/check-in";
import type { ApiActor } from "../../context";
import { moneyVisibilityFor, redactMoney } from "../../money-visibility";
import { recordSessionAttendance } from "../../people-service";
import { CATALOG_SUBJECT, ParticipationError } from "../participation/catalog";
import { recordParticipationAttendance } from "../participation/operator";
import {
  loadCheckInCandidates,
  loadCheckInSettings,
  loadClubClock,
  loadClubStanding,
  type CheckInCandidate,
  type CheckInViewer,
} from "./candidates";
import { checkInDisplayName, rankMatches } from "./model";
import { readPassCode } from "./pass";

export class CheckInError extends Error {
  constructor(
    readonly code: "FORBIDDEN" | "NOT_FOUND" | "BAD_REQUEST",
    message: string,
  ) {
    super(message);
    this.name = "CheckInError";
  }
}

function has(actor: Pick<ApiActor, "scopes">, scope: string): boolean {
  return actor.scopes.includes("*") || actor.scopes.includes(scope);
}

/**
 * Staff who manage sessions (`sessions:write`) check anyone in. A coach
 * (`sessions:read` and `members:read`) checks people in to the sessions the
 * coach runs, and themselves. Nobody else.
 */
function staffAccess(actor: ApiActor): { readonly all: boolean } {
  if (has(actor, "sessions:write")) return { all: true };
  if (has(actor, "sessions:read") && has(actor, "members:read")) {
    return { all: false };
  }
  throw new CheckInError(
    "FORBIDDEN",
    "Your role can't check people in. The front desk or the session's coach can.",
  );
}

function staffViewer(actor: ApiActor): CheckInViewer {
  const money = moneyVisibilityFor(actor);
  return {
    paidState: money.paidState,
    amounts: money.amounts,
    takesPayment:
      has(actor, "payments:collect") && has(actor, "sessions:write"),
    staffActions: has(actor, "sessions:write"),
  };
}

function assertScanTime(at: Date, now: Date): void {
  if (
    at.getTime() > now.getTime() + 5 * 60_000 ||
    at.getTime() < now.getTime() - 24 * 3_600_000
  ) {
    throw new CheckInError(
      "BAD_REQUEST",
      "This scan is too old to check in. Scan the pass again.",
    );
  }
}

type PersonRow = Pick<
  typeof people.$inferSelect,
  "id" | "displayName" | "givenName" | "familyName" | "avatarUrl" | "isMinor"
>;

const personColumns = {
  id: people.id,
  displayName: people.displayName,
  givenName: people.givenName,
  familyName: people.familyName,
  avatarUrl: people.avatarUrl,
  isMinor: people.isMinor,
};

/** A junior: first name and last initial, no photo. */
function personOut(row: PersonRow): CheckInPerson {
  return {
    id: row.id,
    displayName: checkInDisplayName(row),
    ...(row.avatarUrl && !row.isMinor ? { photoUrl: row.avatarUrl } : {}),
    isJunior: row.isMinor,
  };
}

async function loadPerson(personId: string): Promise<PersonRow | undefined> {
  const [row] = await getDatabase()
    .select(personColumns)
    .from(people)
    .where(and(eq(people.id, personId), eq(people.status, "active")))
    .limit(1);
  return row;
}

async function loadFor(input: {
  readonly organizationId: string;
  readonly personId: string;
  readonly at: Date;
  readonly viewer: CheckInViewer;
}) {
  const [settings, clock, standing] = await Promise.all([
    loadCheckInSettings(input.organizationId),
    loadClubClock(input.organizationId, input.at),
    loadClubStanding(input),
  ]);
  const candidates = await loadCheckInCandidates({
    ...input,
    settings,
    clock,
    membership: standing.membership,
  });
  return { settings, clock, standing, candidates };
}

/** What a coach may see of someone's matches: the coach's own sessions. */
function visibleTo(
  actor: ApiActor,
  access: { readonly all: boolean },
  personId: string,
  candidates: readonly CheckInCandidate[],
): CheckInCandidate[] {
  if (access.all) return [...candidates];
  return candidates.filter((candidate) =>
    candidate.match.target.kind === "staff-arrival"
      ? personId === actor.personId
      : candidate.coachPersonIds.includes(actor.personId),
  );
}

export async function resolveCheckIn(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly code?: string;
  readonly personId?: string;
  readonly placeId?: string;
  readonly at: Date;
  readonly now: Date;
}): Promise<CheckInResolve> {
  const access = staffAccess(input.actor);
  assertScanTime(input.at, input.now);
  const viewer = staffViewer(input.actor);
  const settings = await loadCheckInSettings(input.organizationId);
  const empty = (
    outcome: CheckInResolve["outcome"],
    extra: Partial<CheckInResolve> = {},
  ): CheckInResolve => {
    log.info("checkIn.scan.resolved", {
      organizationId: input.organizationId,
      outcome,
      matches: 0,
      by: input.code ? "code" : "person",
    });
    return {
      outcome,
      matches: [],
      canOverride: access.all,
      canBook: access.all,
      settings,
      resolvedAt: input.now.toISOString(),
      ...extra,
    };
  };

  let personId = input.personId;
  let codeFreshness: CheckInResolve["codeFreshness"];
  if (input.code) {
    const read = await readPassCode({ code: input.code, now: input.at });
    if (read.status === "revoked") return empty("pass-revoked");
    if (read.status !== "ok") return empty("not-found");
    personId = read.personId;
    codeFreshness = read.freshness;
  }
  const person = personId ? await loadPerson(personId) : undefined;
  if (!person) return empty("not-found");

  const loaded = await loadFor({
    organizationId: input.organizationId,
    personId: person.id,
    at: input.at,
    viewer,
  });
  // A Duna pass is Duna-wide. A club learns who someone is only when that
  // person has something to do with the club.
  if (!loaded.standing.known && loaded.candidates.length === 0) {
    return empty("not-at-this-club", { codeFreshness });
  }
  const visible = visibleTo(input.actor, access, person.id, loaded.candidates);
  if (!access.all && visible.length === 0) {
    return empty("not-on-your-sessions", { codeFreshness });
  }
  const matches = rankMatches(
    visible.map((candidate) => candidate.match),
    { at: input.at, placeId: input.placeId },
  );
  log.info("checkIn.scan.resolved", {
    organizationId: input.organizationId,
    outcome: "matched",
    matches: matches.length,
    ready: matches.filter((match) => match.state === "ready").length,
    by: input.code ? "code" : "person",
    codeFreshness: codeFreshness ?? "none",
  });
  return redactMoney(
    "checkInResolve",
    {
      outcome: "matched",
      person: personOut(person),
      membership: loaded.standing.membership,
      codeFreshness,
      matches,
      canOverride: access.all,
      canBook: access.all,
      settings: loaded.settings,
      resolvedAt: input.now.toISOString(),
    },
    input.actor,
  );
}

function sameTarget(left: CheckInTarget, right: CheckInTarget): boolean {
  return left.kind === right.kind && left.id === right.id;
}

/** Calls the attendance writer that owns this kind of thing. */
async function writeAttendance(input: {
  readonly candidate: CheckInCandidate;
  readonly personId: string;
  readonly organizationId: string;
  /** Who records it; carries the organization the writers check. */
  readonly recorder: ApiActor;
  readonly bySelf: boolean;
  readonly surface: "desk" | "pro" | "self";
  readonly method:
    "scanner" | "camera" | "search" | "typed-code" | "app" | "arrival";
  readonly placeId?: string;
  readonly localDate: string;
  readonly overridden: boolean;
  readonly idempotencyKey: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly at: Date;
  readonly now: Date;
}): Promise<boolean> {
  const { candidate } = input;
  const { target } = candidate.match;
  if (target.kind === "catalog-session") {
    const written = await recordParticipationAttendance({
      actor: input.recorder,
      organizationId: input.organizationId,
      subjectType: CATALOG_SUBJECT,
      subjectId: target.id,
      marks: [
        {
          bookingId: candidate.participationId!,
          status: "attended",
          deviceMarkedAt: input.at,
        },
      ],
      idempotencyKey: input.idempotencyKey,
      requestId: input.requestId,
      now: input.now,
      // Staff who override "too early" have said why; the club's window
      // otherwise.
      opensAt: input.overridden ? new Date(0) : candidate.opensAt,
    });
    return written.recorded > 0;
  }
  if (target.kind === "session") {
    await recordSessionAttendance({
      actor: input.recorder,
      registrationId: candidate.participationId!,
      status: "attended",
      note: input.bySelf ? "Checked in from the app." : "Checked in by pass.",
      requestId: input.requestId,
      ipAddress: input.ipAddress,
      now: input.now,
    });
    return true;
  }
  if (target.kind === "court-booking" || target.kind === "match") {
    await recordActivityAttendance({
      actor: input.recorder,
      activityType: target.kind === "match" ? "pickup" : "court-booking",
      activityId: target.id,
      participantId: candidate.participationId!,
      status: "attended",
      source: input.bySelf ? "player-report" : "member-qr",
      requestId: input.requestId,
      ipAddress: input.ipAddress,
      now: input.now,
    });
    return true;
  }
  if (target.kind === "staff-arrival") {
    const database = getDatabase();
    const [arrival] = await database
      .insert(staffArrivals)
      .values({
        organizationId: input.organizationId,
        personId: input.personId,
        localDate: input.localDate,
        arrivedAt: input.at,
        placeId: input.placeId,
        surface: input.surface,
        method: input.method,
        recordedByPersonId: input.recorder.personId,
        sessions: [...(candidate.coaching ?? [])],
      })
      .onConflictDoNothing()
      .returning({ id: staffArrivals.id });
    if (arrival) {
      await database.insert(auditLog).values({
        organizationId: input.organizationId,
        actorPersonId: input.recorder.personId,
        actorType: "person",
        action: "check-in.staff_arrived",
        entityType: "staff-arrival",
        entityId: arrival.id,
        afterHash: stableHash({
          personId: input.personId,
          localDate: input.localDate,
          sessions: candidate.coaching?.length ?? 0,
        }),
        reason: "Coach arrived for today's sessions.",
        traceId: input.requestId,
        ipAddress: input.ipAddress,
        createdAt: input.now,
      });
    }
    return true;
  }
  // member-entry: there is no booking, so no attendance row exists to
  // write; the ledger row below is the record of the visit.
  return true;
}

/**
 * The check-in ledger row ("Checked in today", the arrival board). Written
 * after attendance, which is its own commit; the unique index makes a
 * repeat a no-op. `repaired`: written on the "already checked in" path
 * because an earlier attempt committed attendance and stopped before this
 * row (FINDINGS F24), so a retry, a second scan or the member's own tap
 * mends it.
 */
async function writeLedger(input: {
  readonly candidate: CheckInCandidate;
  readonly personId: string;
  readonly organizationId: string;
  readonly recorder: ApiActor;
  readonly surface: "desk" | "pro" | "self";
  readonly method:
    "scanner" | "camera" | "search" | "typed-code" | "app" | "arrival";
  readonly placeId?: string;
  readonly override?: { readonly reason: string };
  readonly overridden: readonly string[];
  readonly repaired?: boolean;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly at: Date;
  readonly now: Date;
}): Promise<void> {
  const { candidate, overridden } = input;
  const { target } = candidate.match;
  if (target.kind === "staff-arrival") return;
  const database = getDatabase();
  const [row] = await database
    .insert(checkIns)
    .values({
      organizationId: input.organizationId,
      personId: input.personId,
      targetKind: target.kind,
      targetId: target.id,
      targetTitle: candidate.match.title,
      participationId: candidate.participationId,
      placeId: input.placeId,
      surface: input.surface,
      method: input.method,
      recordedByPersonId: input.recorder.personId,
      overriddenBlockers: [...overridden],
      overrideReason: overridden.length > 0 ? input.override?.reason : null,
      checkedInAt: input.at,
    })
    .onConflictDoNothing()
    .returning({ id: checkIns.id });
  if (!row) return;
  await database.insert(auditLog).values({
    organizationId: input.organizationId,
    actorPersonId: input.recorder.personId,
    actorType: "person",
    action: input.repaired
      ? "check-in.ledger_repaired"
      : overridden.length > 0
        ? "check-in.confirmed_with_override"
        : "check-in.confirmed",
    entityType: "check-in",
    entityId: row.id,
    afterHash: stableHash({
      personId: input.personId,
      target,
      surface: input.surface,
      method: input.method,
      overridden,
    }),
    reason: input.repaired
      ? "Already attended; the check-in list was missing this arrival and was completed."
      : overridden.length > 0
        ? `Checked in past ${overridden.join(", ")}: ${input.override?.reason ?? ""}`
        : "Checked in.",
    traceId: input.requestId,
    ipAddress: input.ipAddress,
    createdAt: input.now,
  });
  if (input.repaired) {
    log.info("checkIn.ledger.repaired", {
      organizationId: input.organizationId,
      kind: target.kind,
      surface: input.surface,
    });
  }
}

async function recordArrival(input: {
  readonly candidate: CheckInCandidate;
  readonly personId: string;
  readonly organizationId: string;
  readonly recorder: ApiActor;
  readonly bySelf: boolean;
  readonly surface: "desk" | "pro" | "self";
  readonly method:
    "scanner" | "camera" | "search" | "typed-code" | "app" | "arrival";
  readonly placeId?: string;
  readonly localDate: string;
  readonly override?: { readonly reason: string };
  readonly idempotencyKey: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly at: Date;
  readonly now: Date;
}): Promise<boolean> {
  const { candidate } = input;
  const { target } = candidate.match;
  const overridden = candidate.match.blockers.map((blocker) => blocker.code);
  let written: boolean;
  try {
    written = await writeAttendance({
      ...input,
      overridden: overridden.length > 0,
    });
  } catch (error) {
    if (error instanceof ParticipationError) {
      throw new CheckInError(
        error.code === "FORBIDDEN" ? "FORBIDDEN" : "BAD_REQUEST",
        error.message,
      );
    }
    throw error;
  }
  if (!written) return false;
  await writeLedger({ ...input, overridden });
  log.info("checkIn.arrival.confirmed", {
    organizationId: input.organizationId,
    kind: target.kind,
    surface: input.surface,
    method: input.method,
    overridden: overridden.length,
  });
  return true;
}

export async function confirmCheckIn(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly personId: string;
  readonly target: CheckInTarget;
  readonly override?: { readonly reason: string };
  readonly placeId?: string;
  readonly at: Date;
  readonly surface: "desk" | "pro";
  readonly method: "scanner" | "camera" | "search" | "typed-code";
  readonly idempotencyKey: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<CheckInConfirm> {
  const access = staffAccess(input.actor);
  assertScanTime(input.at, input.now);
  const refused = (
    code: NonNullable<CheckInConfirm["refusal"]>["code"],
    message: string,
    blockers: CheckInMatch["blockers"] = [],
  ): CheckInConfirm => ({
    status: "refused",
    target: input.target,
    refusal: { code, message, blockers },
  });
  const person = await loadPerson(input.personId);
  if (!person)
    throw new CheckInError("NOT_FOUND", "This person was not found.");
  const loaded = await loadFor({
    organizationId: input.organizationId,
    personId: person.id,
    at: input.at,
    viewer: staffViewer(input.actor),
  });
  const candidate = visibleTo(
    input.actor,
    access,
    person.id,
    loaded.candidates,
  ).find((entry) => sameTarget(entry.match.target, input.target));
  if (!candidate) {
    return refused(
      "TARGET_NOT_AVAILABLE",
      "This can't be checked in to right now. Scan the pass again.",
    );
  }
  if (candidate.match.state === "checked-in") {
    await writeLedger({
      candidate,
      personId: person.id,
      organizationId: input.organizationId,
      recorder: input.actor,
      surface: input.surface,
      method: input.method,
      placeId: input.placeId,
      overridden: [],
      repaired: true,
      requestId: input.requestId,
      ipAddress: input.ipAddress,
      at: candidate.match.checkedInAt
        ? new Date(candidate.match.checkedInAt)
        : input.at,
      now: input.now,
    });
    return {
      status: "already-checked-in",
      target: input.target,
      checkedInAt: candidate.match.checkedInAt,
    };
  }
  if (candidate.match.blockers.length > 0) {
    if (!input.override) {
      return refused(
        "BLOCKED",
        "Something needs sorting before check-in.",
        candidate.match.blockers,
      );
    }
    if (!access.all) {
      return refused(
        "OVERRIDE_NOT_ALLOWED",
        "The front desk can check this person in.",
        candidate.match.blockers,
      );
    }
  }
  const written = await recordArrival({
    candidate,
    personId: person.id,
    organizationId: input.organizationId,
    recorder: input.actor,
    bySelf: false,
    surface: input.surface,
    method: input.method,
    placeId: input.placeId,
    localDate: loaded.clock.localDate,
    override: input.override,
    idempotencyKey: input.idempotencyKey,
    requestId: input.requestId,
    ipAddress: input.ipAddress,
    at: input.at,
    now: input.now,
  });
  return written
    ? {
        status: "checked-in",
        target: input.target,
        checkedInAt: input.at.toISOString(),
      }
    : refused(
        "TARGET_NOT_AVAILABLE",
        "This booking was cancelled. Nothing was recorded.",
      );
}

/** The desk's running list for the club's local day, newest first. */
export async function loadCheckInsToday(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly at: Date;
  readonly limit: number;
}): Promise<CheckInToday> {
  const access = staffAccess(input.actor);
  const database = getDatabase();
  const clock = await loadClubClock(input.organizationId, input.at);
  const since = new Date(input.at.getTime() - 26 * 3_600_000);
  const [rows, arrivals] = await Promise.all([
    database
      .select({
        checkInId: checkIns.id,
        kind: checkIns.targetKind,
        title: checkIns.targetTitle,
        checkedInAt: checkIns.checkedInAt,
        overridden: checkIns.overriddenBlockers,
        recordedBy: checkIns.recordedByPersonId,
        ...personColumns,
      })
      .from(checkIns)
      .innerJoin(people, eq(checkIns.personId, people.id))
      .where(
        and(
          eq(checkIns.organizationId, input.organizationId),
          gt(checkIns.checkedInAt, since),
        ),
      )
      .orderBy(desc(checkIns.checkedInAt))
      .limit(input.limit * 2),
    database
      .select({
        arrivalId: staffArrivals.id,
        arrivedAt: staffArrivals.arrivedAt,
        sessions: staffArrivals.sessions,
        recordedBy: staffArrivals.recordedByPersonId,
        ...personColumns,
      })
      .from(staffArrivals)
      .innerJoin(people, eq(staffArrivals.personId, people.id))
      .where(
        and(
          eq(staffArrivals.organizationId, input.organizationId),
          eq(staffArrivals.localDate, clock.localDate),
        ),
      ),
  ]);
  const mine = (recordedBy: string, personId: string) =>
    access.all ||
    recordedBy === input.actor.personId ||
    personId === input.actor.personId;
  const entries = [
    ...rows
      .filter(
        (row) =>
          localDateOf(row.checkedInAt.getTime(), clock.timezone) ===
            clock.localDate && mine(row.recordedBy, row.id),
      )
      .map((row) => ({
        id: row.checkInId,
        person: personOut(row),
        kind: row.kind as CheckInTarget["kind"],
        title: row.title,
        checkedInAt: row.checkedInAt.toISOString(),
        overridden: row.overridden.length > 0,
        role: "player" as const,
      })),
    ...arrivals
      .filter((row) => mine(row.recordedBy, row.id))
      .map((row) => ({
        id: row.arrivalId,
        person: personOut(row),
        kind: "staff-arrival" as const,
        title:
          row.sessions.length === 1
            ? "Coaching 1 session today"
            : `Coaching ${row.sessions.length} sessions today`,
        checkedInAt: row.arrivedAt.toISOString(),
        overridden: false,
        role: "coach" as const,
      })),
  ]
    .sort((left, right) => right.checkedInAt.localeCompare(left.checkedInAt))
    .slice(0, input.limit);
  return { localDate: clock.localDate, entries };
}

/** Find someone at this club by name or member number (the desk only). */
export async function searchCheckInPeople(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly query: string;
}): Promise<{ people: CheckInPerson[] }> {
  if (
    !has(input.actor, "sessions:write") ||
    !has(input.actor, "members:read")
  ) {
    throw new CheckInError(
      "FORBIDDEN",
      "Your role can't look people up here. Scan their pass instead.",
    );
  }
  const database = getDatabase();
  const memberId = normalizeDunaMemberId(input.query);
  const pattern = `%${input.query.replaceAll(/[\\%_]/g, (match) => `\\${match}`)}%`;
  const [participants, staff] = await Promise.all([
    database
      .select({ personId: organizationParticipants.personId })
      .from(organizationParticipants)
      .innerJoin(people, eq(organizationParticipants.personId, people.id))
      .where(
        and(
          eq(organizationParticipants.organizationId, input.organizationId),
          eq(people.status, "active"),
          or(
            ilike(people.displayName, pattern),
            memberId ? eq(people.dunaMemberId, memberId) : undefined,
          ),
        ),
      )
      .limit(12),
    database
      .select({ personId: organizationMemberships.personId })
      .from(organizationMemberships)
      .innerJoin(people, eq(organizationMemberships.personId, people.id))
      .where(
        and(
          eq(organizationMemberships.organizationId, input.organizationId),
          eq(organizationMemberships.active, true),
          eq(people.status, "active"),
          ilike(people.displayName, pattern),
        ),
      )
      .limit(6),
  ]);
  const ids = [
    ...new Set([...participants, ...staff].map((row) => row.personId)),
  ].slice(0, 12);
  if (ids.length === 0) return { people: [] };
  const rows = await database
    .select(personColumns)
    .from(people)
    .where(inArray(people.id, ids))
    .orderBy(people.displayName);
  return { people: rows.map(personOut) };
}

export async function getCheckInSettings(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
}): Promise<CheckInSettings> {
  staffAccess(input.actor);
  return loadCheckInSettings(input.organizationId);
}

export async function setCheckInSettings(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly patch: Partial<CheckInSettings>;
  readonly requestId: string;
  readonly now: Date;
}): Promise<CheckInSettings> {
  if (!has(input.actor, "sessions:write")) {
    throw new CheckInError(
      "FORBIDDEN",
      "Your role can't change check-in settings. Nothing was changed.",
    );
  }
  const database = getDatabase();
  const before = await loadCheckInSettings(input.organizationId);
  const next = { ...before, ...input.patch };
  await database
    .insert(checkInSettings)
    .values({
      organizationId: input.organizationId,
      ...next,
      updatedByPersonId: input.actor.personId,
      updatedAt: input.now,
    })
    .onConflictDoUpdate({
      target: checkInSettings.organizationId,
      set: {
        ...next,
        updatedByPersonId: input.actor.personId,
        updatedAt: input.now,
      },
    });
  await database.insert(auditLog).values({
    organizationId: input.organizationId,
    actorPersonId: input.actor.personId,
    actorType: "person",
    action: "check-in.settings_changed",
    entityType: "check-in-settings",
    entityId: input.organizationId,
    beforeHash: stableHash(before),
    afterHash: stableHash(next),
    reason: "Check-in settings changed.",
    traceId: input.requestId,
    createdAt: input.now,
  });
  return next;
}

/* ------------------------------------------------------------------ self */

const SELF_CODE = {
  "payment-owed": "PAYMENT_OWED",
  "desk-hold": "PAYMENT_OWED",
  "waiver-unsigned": "WAIVER_NEEDED",
  "membership-lapsed": "MEMBERSHIP_LAPSED",
  "too-early": "TOO_EARLY",
  "too-late": "TOO_LATE",
} as const;

const SELF_WORDS: Record<CheckInSelfTodo["code"], string> = {
  SELF_CHECK_IN_OFF: "Check in at the front desk when you arrive.",
  NOT_BOOKED: "You are not booked on anything here right now.",
  PAYMENT_OWED: "Pay for this first, then check in.",
  WAIVER_NEEDED: "Sign the club's waiver first, then check in.",
  MEMBERSHIP_LAPSED: "Your membership has lapsed. Renew it, or ask the desk.",
  TOO_EARLY: "Check-in has not opened yet.",
  TOO_LATE: "This has ended.",
  ASK_THE_DESK: "Your coach or the front desk will check you in.",
  NOT_AT_THE_PLACE:
    "Your phone does not seem to be at the club yet. Check in when you arrive, or at the front desk.",
  LOCATION_NOT_FRESH:
    "Duna could not get a recent, precise position from this phone. Try again outdoors, or check in at the front desk.",
};

function selfTodo(candidate: CheckInCandidate): CheckInSelfTodo[] {
  return candidate.match.blockers.map((blocker) => {
    const code = SELF_CODE[blocker.code];
    return {
      code,
      message: SELF_WORDS[code],
      target: candidate.match.target,
      // The member's own money: theirs to see.
      ...(code === "PAYMENT_OWED" && candidate.owed?.amountMinor
        ? {
            amountMinor: candidate.owed.amountMinor,
            currency: candidate.owed.currency,
          }
        : {}),
      ...(blocker.action?.kind === "sign-waiver"
        ? { url: blocker.action.url }
        : {}),
      ...(code === "TOO_EARLY"
        ? { opensAt: candidate.opensAt.toISOString() }
        : {}),
    };
  });
}

/** The club's places that have a map position (an arrival is compared with them). */
async function loadArrivalPlaces(
  organizationId: string,
  placeId?: string,
): Promise<ArrivalPlace[]> {
  const rows = await getDatabase()
    .select({
      id: venues.id,
      latitude: venues.latitude,
      longitude: venues.longitude,
    })
    .from(venues)
    .where(
      and(
        eq(venues.organizationId, organizationId),
        isNotNull(venues.latitude),
        isNotNull(venues.longitude),
        ...(placeId ? [eq(venues.id, placeId)] : []),
      ),
    )
    .limit(25);
  return rows.map((row) => ({
    id: row.id,
    latitude: row.latitude!,
    longitude: row.longitude!,
  }));
}

/** The junior a guardian is acting for, when the guardianship is verified. */
async function guardedJunior(input: {
  readonly guardianId: string;
  readonly juniorId: string;
  readonly now: Date;
}): Promise<{ readonly canApproveSpending: boolean } | undefined> {
  // A guardian's powers end when the junior turns 18 (FINDINGS G8).
  const adultIfBornBy = new Date(input.now);
  adultIfBornBy.setUTCFullYear(adultIfBornBy.getUTCFullYear() - 18);
  const [row] = await getDatabase()
    .select({ canApproveSpending: guardianships.canApproveSpending })
    .from(guardianships)
    .innerJoin(people, eq(people.id, guardianships.minorId))
    .where(
      and(
        eq(guardianships.guardianId, input.guardianId),
        eq(guardianships.minorId, input.juniorId),
        eq(guardianships.verified, true),
        eq(guardianships.reviewStatus, "verified"),
        sql`(${people.birthDate} IS NULL OR ${people.birthDate} > ${adultIfBornBy.toISOString().slice(0, 10)}::date)`,
      ),
    )
    .limit(1);
  return row;
}

/**
 * A member checks themselves in (`player.checkIn.self`). The same matches
 * and the same writers as the desk; nothing can be overridden, and a coach's
 * arrival is not offered here.
 *
 * Two ways in, each a club setting: **by arrival** (the phone sends its
 * position, which must be recent, precise and within the club's radius of
 * the place; on by default) and **by a tap alone** (off by default). The
 * position is compared and dropped: it is never stored or logged. What
 * stands in the way is said first, in order (pay, sign), so the app can
 * walk through it before the position matters.
 *
 * A junior checks in by arrival only, and only when arrival check-in is on
 * for them (a guardian turns it on for a junior under 13). A verified
 * guardian may do it from their own phone with `forPersonId`.
 */
export async function selfCheckIn(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly target?: CheckInTarget;
  readonly placeId?: string;
  readonly arrival?: CheckInArrivalEvidence;
  readonly forPersonId?: string;
  readonly at: Date;
  readonly idempotencyKey: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<CheckInSelf> {
  // Self check-in is judged at the server's time (FINDINGS F26): the
  // client's `at` is not trusted here, so yesterday's time sent today
  // cannot check a member in after the fact. Only the desk's kept scans
  // may carry an earlier time.
  const at = input.now;
  const refuse = (todo: CheckInSelfTodo[]): CheckInSelf => ({
    status: "refused",
    matches: [],
    todo,
  });
  const only = (code: CheckInSelfTodo["code"]) =>
    refuse([{ code, message: SELF_WORDS[code] }]);
  const forJunior =
    input.forPersonId && input.forPersonId !== input.actor.personId
      ? input.forPersonId
      : undefined;
  const guardianship = forJunior
    ? await guardedJunior({
        guardianId: input.actor.personId,
        juniorId: forJunior,
        now: input.now,
      })
    : undefined;
  if (forJunior && !guardianship) {
    throw new CheckInError("NOT_FOUND", "This person was not found.");
  }
  const person = await loadPerson(forJunior ?? input.actor.personId);
  if (!person)
    throw new CheckInError("NOT_FOUND", "This person was not found.");
  const junior =
    person.isMinor || (!forJunior && input.actor.ageBand !== "adult");
  if (junior) {
    // A junior: by arrival only, and only when it is on for them.
    const [preference] = await getDatabase()
      .select({ arrivalCheckIn: locationPreferences.arrivalCheckIn })
      .from(locationPreferences)
      .where(eq(locationPreferences.personId, person.id))
      .limit(1);
    if (!input.arrival || !preference?.arrivalCheckIn) {
      return only("ASK_THE_DESK");
    }
  }
  // The member sees their own payment state and amount; no staff actions.
  const loaded = await loadFor({
    organizationId: input.organizationId,
    personId: person.id,
    at,
    viewer: {
      paidState: true,
      // Their own money; a guardian sees a junior's when they may spend for them.
      amounts: guardianship ? guardianship.canApproveSpending : true,
      takesPayment: false,
      staffActions: false,
    },
  });
  const byArrival = Boolean(input.arrival) && loaded.settings.arrivalCheckIn;
  const byTap = loaded.settings.selfCheckIn && !junior;
  if (!byArrival && !byTap) return only("SELF_CHECK_IN_OFF");
  // Where the phone is, judged once against all the club's mapped places:
  // it ranks the matches (the place it is at first) and gates the write.
  const judge = async (placeId?: string) =>
    judgeArrivalEvidence({
      evidence: input.arrival!,
      places: await loadArrivalPlaces(input.organizationId, placeId),
      radiusMeters: loaded.settings.arrivalRadiusMeters,
      now: input.now,
    });
  const anywhere = byArrival ? await judge() : undefined;
  const atPlaceId = anywhere?.ok ? anywhere.placeId : input.placeId;
  const candidates = loaded.candidates.filter(
    (candidate) => candidate.match.target.kind !== "staff-arrival",
  );
  const ranked = rankMatches(
    candidates.map((candidate) => candidate.match),
    { at, placeId: atPlaceId },
  );
  const byMatch = (match: CheckInMatch) =>
    candidates.find((candidate) =>
      sameTarget(candidate.match.target, match.target),
    )!;
  const ready = ranked.filter((match) => match.state === "ready");
  const chosen = input.target
    ? ranked.find((match) => sameTarget(match.target, input.target!))
    : ready.length === 1
      ? ready[0]
      : undefined;
  if (!chosen) {
    if (input.target) return only("NOT_BOOKED");
    if (ready.length > 1) {
      return { status: "choose", matches: ready, todo: [] };
    }
    const done = ranked.find((match) => match.state === "checked-in");
    if (done) {
      await writeLedger({
        candidate: byMatch(done),
        personId: person.id,
        organizationId: input.organizationId,
        recorder: input.actor,
        surface: "self",
        method: input.arrival ? "arrival" : "app",
        overridden: [],
        repaired: true,
        requestId: input.requestId,
        ipAddress: input.ipAddress,
        at: done.checkedInAt ? new Date(done.checkedInAt) : at,
        now: input.now,
      });
      return {
        status: "already-checked-in",
        target: done.target,
        title: done.title,
        checkedInAt: done.checkedInAt,
        matches: [],
        todo: [],
      };
    }
    const blocked = ranked.find((match) => match.state === "blocked");
    return blocked ? refuse(selfTodo(byMatch(blocked))) : only("NOT_BOOKED");
  }
  if (chosen.state === "checked-in") {
    return {
      status: "already-checked-in",
      target: chosen.target,
      title: chosen.title,
      checkedInAt: chosen.checkedInAt,
      matches: [],
      todo: [],
    };
  }
  const candidate = byMatch(chosen);
  if (chosen.state === "blocked") return refuse(selfTodo(candidate));
  // Nothing else is in the way: now the position decides. A thing with a
  // place of its own must be that place; one without may be any of the
  // club's places.
  const placed =
    byArrival && chosen.placeId ? await judge(chosen.placeId) : undefined;
  // A place with no map position cannot be compared: any club place counts.
  const verdict =
    placed && !(placed.ok === false && placed.reason === "unmapped")
      ? placed
      : anywhere;
  if (!verdict?.ok && !byTap) {
    log.info("checkIn.arrival.refused", {
      organizationId: input.organizationId,
      kind: chosen.target.kind,
      reason: verdict?.reason ?? "none",
    });
    return only(
      verdict?.reason === "stale" || verdict?.reason === "vague"
        ? "LOCATION_NOT_FRESH"
        : "NOT_AT_THE_PLACE",
    );
  }
  const by = verdict?.ok ? ("arrival" as const) : ("app" as const);
  const written = await recordArrival({
    candidate,
    personId: person.id,
    organizationId: input.organizationId,
    // The writers check the club and a session scope; the member is the
    // recorder of their own arrival and nothing else.
    recorder: {
      ...input.actor,
      organizationId: input.organizationId,
      scopes: ["sessions:write"],
    },
    bySelf: true,
    surface: "self",
    method: by,
    placeId: verdict?.ok ? verdict.placeId : (chosen.placeId ?? input.placeId),
    localDate: loaded.clock.localDate,
    idempotencyKey: input.idempotencyKey,
    requestId: input.requestId,
    ipAddress: input.ipAddress,
    at,
    now: input.now,
  });
  if (!written) return only("NOT_BOOKED");
  return {
    status: "checked-in",
    target: chosen.target,
    title: chosen.title,
    checkedInAt: at.toISOString(),
    by,
    matches: [],
    todo: [],
  };
}

/**
 * The self seam's own reading of one person's matches at a club, for the
 * arrival package: what they could check in to, as they themselves see it.
 */
export async function loadSelfMatches(input: {
  readonly organizationId: string;
  readonly personId: string;
  readonly at: Date;
}) {
  const loaded = await loadFor({
    ...input,
    viewer: {
      paidState: true,
      amounts: false,
      takesPayment: false,
      staffActions: false,
    },
  });
  return {
    settings: loaded.settings,
    candidates: loaded.candidates.filter(
      (candidate) =>
        candidate.match.target.kind !== "staff-arrival" &&
        candidate.match.target.kind !== "member-entry",
    ),
  };
}

export { loadArrivalPlaces, staffAccess as checkInStaffAccess };
