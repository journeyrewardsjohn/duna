/**
 * Tryouts and teams (TEAMS-A): context, the program-manage permission, the
 * people helpers and the privacy rules every read shares.
 *
 * Who may do what (docs/plan/tryouts-teams.md):
 * - Every operator procedure but `myTeams` needs the program-manage
 *   permission: an owner or manager (`members:write`), or the program's lead
 *   coach holding `training:write`. Another club's ids answer NOT_FOUND.
 * - `myTeams` (Pro) needs `training:read` and returns only published teams
 *   the caller coaches.
 * - A player procedure answers for the caller, or for a junior the caller
 *   is the verified guardian of (verified, review approved, an active adult).
 */
import {
  getDatabase,
  guardianships,
  organizationMemberships,
  organizationParticipants,
  organizationStaffProfiles,
  people,
  trainingProgramCoaches,
  trainingPrograms,
  trainingTryoutAttendees,
  trainingTryouts,
} from "@duna/db";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import type { ApiActor } from "../../context";
import {
  type Transaction,
  badRequest,
  forbidden,
  hasScope,
  initials,
  isTrainingManager,
  notFound,
  type TrainingContext,
} from "../training-programs/shared";

export {
  audit,
  badRequest,
  conflict,
  forbidden,
  loadPeople,
  notFound,
  personRef,
  type PersonRef,
  type TrainingContext,
  type Transaction,
} from "../training-programs/shared";

export type ProgramRow = typeof trainingPrograms.$inferSelect;

/**
 * A database to read from: inside a transaction, pass the transaction (a
 * read on another handle can wait on the transaction's own lock).
 */
export type Reader = Transaction | ReturnType<typeof getDatabase>;

/** The program in this organisation, or NOT_FOUND. */
export async function loadProgram(
  organizationId: string,
  programId: string,
): Promise<ProgramRow> {
  const [row] = await getDatabase()
    .select()
    .from(trainingPrograms)
    .where(
      and(
        eq(trainingPrograms.id, programId),
        eq(trainingPrograms.organizationId, organizationId),
      ),
    );
  if (!row) notFound("This program was not found.");
  return row;
}

/** Owners, managers, and the program's lead coach (with `training:write`). */
export async function canManageProgram(
  context: TrainingContext,
  programId: string,
): Promise<boolean> {
  if (isTrainingManager(context.actor)) return true;
  if (!hasScope(context.actor, "training:write")) return false;
  const [lead] = await getDatabase()
    .select({ personId: trainingProgramCoaches.personId })
    .from(trainingProgramCoaches)
    .where(
      and(
        eq(trainingProgramCoaches.programId, programId),
        eq(trainingProgramCoaches.personId, context.actor.personId),
        eq(trainingProgramCoaches.role, "lead"),
      ),
    )
    .limit(1);
  return Boolean(lead);
}

/** Loads the program (NOT_FOUND across clubs) and checks the permission. */
export async function programForManager(
  context: TrainingContext,
  programId: string,
): Promise<ProgramRow> {
  const program = await loadProgram(context.organizationId, programId);
  if (!(await canManageProgram(context, program.id))) {
    forbidden(
      "Only an owner, a manager or this program's lead coach can run its tryouts and teams.",
    );
  }
  return program;
}

/** The tryout in this organisation with its program, permission checked. */
export async function tryoutForManager(
  context: TrainingContext,
  tryoutId: string,
): Promise<{
  readonly tryout: typeof trainingTryouts.$inferSelect;
  readonly program: ProgramRow;
}> {
  const [tryout] = await getDatabase()
    .select()
    .from(trainingTryouts)
    .where(
      and(
        eq(trainingTryouts.id, tryoutId),
        eq(trainingTryouts.organizationId, context.organizationId),
      ),
    );
  if (!tryout) notFound("This tryout was not found.");
  const program = await programForManager(context, tryout.programId);
  return { tryout, program };
}

/**
 * "Any person in the club": an active participant or member of this
 * organisation, someone already on one of this program's tryout lists, or
 * someone who tried out elsewhere in the club hoping for this program.
 */
export async function assertClubPeople(
  organizationId: string,
  programId: string,
  personIds: readonly string[],
  database: Reader = getDatabase(),
): Promise<void> {
  const unique = [...new Set(personIds)];
  if (unique.length === 0) return;
  const [participants, members, attendees] = await Promise.all([
    database
      .select({ personId: organizationParticipants.personId })
      .from(organizationParticipants)
      .where(
        and(
          eq(organizationParticipants.organizationId, organizationId),
          eq(organizationParticipants.status, "active"),
          inArray(organizationParticipants.personId, unique),
        ),
      ),
    database
      .select({ personId: organizationMemberships.personId })
      .from(organizationMemberships)
      .where(
        and(
          eq(organizationMemberships.organizationId, organizationId),
          eq(organizationMemberships.active, true),
          inArray(organizationMemberships.personId, unique),
        ),
      ),
    database
      .select({ personId: trainingTryoutAttendees.personId })
      .from(trainingTryoutAttendees)
      .innerJoin(
        trainingTryouts,
        eq(trainingTryouts.id, trainingTryoutAttendees.tryoutId),
      )
      .where(
        and(
          or(
            eq(trainingTryouts.programId, programId),
            eq(trainingTryoutAttendees.interestProgramId, programId),
          ),
          inArray(trainingTryoutAttendees.personId, unique),
        ),
      ),
  ]);
  const known = new Set([
    ...participants.map((row) => row.personId),
    ...members.map((row) => row.personId),
    ...attendees.map((row) => row.personId),
  ]);
  if (unique.some((id) => !known.has(id))) {
    badRequest("Only people in this club can be added.");
  }
}

/** Coaches must be staff of this club (a staff profile or a staff membership). */
export async function assertClubStaff(
  organizationId: string,
  personIds: readonly string[],
  database: Reader = getDatabase(),
): Promise<void> {
  const unique = [...new Set(personIds)];
  if (unique.length === 0) return;
  const [profiles, memberships] = await Promise.all([
    database
      .select({ personId: organizationStaffProfiles.personId })
      .from(organizationStaffProfiles)
      .where(
        and(
          eq(organizationStaffProfiles.organizationId, organizationId),
          eq(organizationStaffProfiles.active, true),
          // A guest coach runs offerings on set dates only.
          eq(organizationStaffProfiles.guest, false),
          inArray(organizationStaffProfiles.personId, unique),
        ),
      ),
    database
      .select({ personId: organizationMemberships.personId })
      .from(organizationMemberships)
      .where(
        and(
          eq(organizationMemberships.organizationId, organizationId),
          eq(organizationMemberships.active, true),
          inArray(organizationMemberships.personId, unique),
          inArray(organizationMemberships.role, ["coach", "manager", "owner"]),
        ),
      ),
  ]);
  const staff = new Set([
    ...profiles.map((row) => row.personId),
    ...memberships.map((row) => row.personId),
  ]);
  if (unique.some((id) => !staff.has(id))) {
    badRequest("Every coach must be on this club's team.");
  }
}

// ------------------------------------------------------------- guardians

/**
 * Juniors the actor is the verified guardian of: verified, review approved,
 * and the guardian an active adult (the messaging guardian rule).
 */
export async function verifiedJuniorsOf(guardianId: string): Promise<string[]> {
  const [guardian] = await getDatabase()
    .select({ status: people.status, isMinor: people.isMinor })
    .from(people)
    .where(eq(people.id, guardianId));
  if (!guardian || guardian.status !== "active" || guardian.isMinor) return [];
  const rows = await getDatabase()
    .select({ minorId: guardianships.minorId })
    .from(guardianships)
    .where(
      and(
        eq(guardianships.guardianId, guardianId),
        eq(guardianships.verified, true),
        eq(guardianships.reviewStatus, "verified"),
      ),
    )
    .limit(20);
  return rows.map((row) => row.minorId);
}

/** Verified guardians of each junior (for notices). */
export async function verifiedGuardiansOf(
  minorIds: readonly string[],
  database: Reader = getDatabase(),
): Promise<{ guardianId: string; minorId: string }[]> {
  if (minorIds.length === 0) return [];
  const rows = await database
    .select({
      guardianId: guardianships.guardianId,
      minorId: guardianships.minorId,
    })
    .from(guardianships)
    .innerJoin(people, eq(people.id, guardianships.guardianId))
    .where(
      and(
        inArray(guardianships.minorId, [...minorIds]),
        eq(guardianships.verified, true),
        eq(guardianships.reviewStatus, "verified"),
        eq(people.status, "active"),
        eq(people.isMinor, false),
      ),
    );
  return rows;
}

/** The caller, then the juniors they act for. */
export async function followedPeople(actor: ApiActor): Promise<string[]> {
  return [actor.personId, ...(await verifiedJuniorsOf(actor.personId))];
}

/** The person a player procedure acts for: the caller or a verified junior. */
export async function actingFor(
  actor: ApiActor,
  personId: string | undefined,
): Promise<{ personId: string; asGuardian: boolean }> {
  if (!personId || personId === actor.personId) {
    return { personId: actor.personId, asGuardian: false };
  }
  const juniors = await verifiedJuniorsOf(actor.personId);
  // Someone else's id answers NOT_FOUND, never FORBIDDEN.
  if (!juniors.includes(personId)) notFound("This person was not found.");
  return { personId, asGuardian: true };
}

// ----------------------------------------------------------------- people

export interface PersonFacts {
  readonly personId: string;
  readonly displayName: string;
  readonly givenName: string | null;
  readonly familyName: string | null;
  readonly avatarUrl: string | null;
  readonly isMinor: boolean;
  readonly profileVisibility: string;
}

export async function loadPersonFacts(
  ids: Iterable<string | null | undefined>,
): Promise<Map<string, PersonFacts>> {
  const unique = [...new Set([...ids].filter((id): id is string => !!id))];
  if (unique.length === 0) return new Map();
  const rows = await getDatabase()
    .select({
      personId: people.id,
      displayName: people.displayName,
      givenName: people.givenName,
      familyName: people.familyName,
      avatarUrl: people.avatarUrl,
      isMinor: people.isMinor,
      profileVisibility: people.profileVisibility,
    })
    .from(people)
    .where(inArray(people.id, unique));
  return new Map(rows.map((row) => [row.personId, row]));
}

export function safeUrl(value: string | null): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? value
      : undefined;
  } catch {
    return undefined;
  }
}

/** Staff and coach view: the full display name and photo. */
export function staffPersonRef(facts: PersonFacts | undefined, id: string) {
  const displayName = facts?.displayName || "Member";
  const avatarUrl = safeUrl(facts?.avatarUrl ?? null);
  return {
    personId: id,
    displayName,
    initials: initials(displayName),
    ...(avatarUrl ? { avatarUrl } : {}),
  };
}

/** "Ada L." for a junior: first name and last initial. */
export function juniorName(facts: PersonFacts): string {
  const parts = facts.displayName.trim().split(/\s+/).filter(Boolean);
  const given = facts.givenName?.trim() || parts[0] || "Player";
  const family =
    facts.familyName?.trim() || (parts.length > 1 ? parts.at(-1) : "");
  return family ? `${given} ${family[0]!.toUpperCase()}.` : given;
}

/**
 * How a player appears to teammates: a junior as first name and last
 * initial, with a photo only when their profile already shows one to the
 * club (not private).
 */
export function teammateRef(facts: PersonFacts | undefined, id: string) {
  if (!facts) return { personId: id, displayName: "Player", initials: "P" };
  if (!facts.isMinor) return staffPersonRef(facts, id);
  const displayName = juniorName(facts);
  const avatarUrl =
    facts.profileVisibility !== "private"
      ? safeUrl(facts.avatarUrl)
      : undefined;
  return {
    personId: id,
    displayName,
    initials: initials(displayName),
    ...(avatarUrl ? { avatarUrl } : {}),
  };
}

/** Score in half points (2…10) to the contract's 1…5. */
export function scoreFromHalfPoints(value: number | null): number | undefined {
  return value === null ? undefined : value / 2;
}

export function liveTryouts() {
  return isNull(trainingTryouts.cancelledAt);
}
