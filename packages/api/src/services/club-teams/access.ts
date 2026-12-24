/**
 * Club teams and club entries: who may act for a club, and the small helpers
 * their services share (docs/product/club-teams.md).
 *
 * A director works from two places: HQ, where the session carries the club,
 * and the website, where it does not. Both end here: the person must hold an
 * active owner or manager membership of the club they act for, read from the
 * primary. Another club's ids answer "not found", never "not allowed".
 */
import {
  auditLog,
  getDatabase,
  type getTransactionalDatabase,
  organizationMemberships,
  organizations,
} from "@duna/db";
import { and, eq, inArray } from "drizzle-orm";
import { stableHash } from "../../canonical";
import type { ApiActor } from "../../context";

export type Transaction = Parameters<
  Parameters<ReturnType<typeof getTransactionalDatabase>["transaction"]>[0]
>[0];
export type Reader = Pick<Transaction, "select">;

export type ClubErrorCode =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "CONFLICT"
  | "BAD_REQUEST"
  | "PRECONDITION_FAILED"
  | "TOO_MANY_REQUESTS";

/** A refusal a person can read; routers pass the message on. */
export class ClubError extends Error {
  constructor(
    readonly code: ClubErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ClubError";
  }
}

export interface PersonContext {
  readonly actor: ApiActor;
  readonly now: Date;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly userAgent?: string;
}

export interface ClubContext extends PersonContext {
  readonly organizationId: string;
}

const RUNS_A_CLUB = ["owner", "manager"] as const;

/** Clubs this person owns or manages. */
export async function clubsRunBy(
  personId: string,
): Promise<readonly (typeof organizations.$inferSelect)[]> {
  const rows = await getDatabase()
    .selectDistinctOn([organizations.id], { organization: organizations })
    .from(organizationMemberships)
    .innerJoin(
      organizations,
      eq(organizations.id, organizationMemberships.organizationId),
    )
    .where(
      and(
        eq(organizationMemberships.personId, personId),
        eq(organizationMemberships.active, true),
        inArray(organizationMemberships.role, [...RUNS_A_CLUB]),
      ),
    );
  return rows
    .map((row) => row.organization)
    .filter((organization) => !organization.systemKey)
    .sort((left, right) => left.name.localeCompare(right.name));
}

export async function assertRunsClub(context: ClubContext): Promise<void> {
  const membership = await getDatabase()
    .select({ id: organizationMemberships.id })
    .from(organizationMemberships)
    .where(
      and(
        eq(organizationMemberships.organizationId, context.organizationId),
        eq(organizationMemberships.personId, context.actor.personId),
        eq(organizationMemberships.active, true),
        inArray(organizationMemberships.role, [...RUNS_A_CLUB]),
      ),
    )
    .limit(1);
  if (membership.length === 0) {
    throw new ClubError(
      "FORBIDDEN",
      "Only an owner or a manager of the club can do this.",
    );
  }
}

/** Today's date where the club is: the day a roster change takes effect. */
export async function clubToday(
  organizationId: string,
  now: Date,
  database: Reader = getDatabase(),
): Promise<string> {
  const [club] = await database
    .select({ timezone: organizations.timezone })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);
  if (!club) throw new ClubError("NOT_FOUND", "This club was not found.");
  return dateIn(club.timezone, now);
}

export function dateIn(timezone: string, now: Date): string {
  // en-CA writes 2026-12-24.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export async function audit(
  transaction: Pick<Transaction, "insert">,
  context: PersonContext & { readonly organizationId?: string },
  entry: {
    readonly action: string;
    readonly entityType: string;
    readonly entityId: string;
    readonly after?: unknown;
    readonly reason: string;
  },
): Promise<void> {
  await transaction.insert(auditLog).values({
    organizationId: context.organizationId ?? null,
    actorPersonId: context.actor.personId,
    actorType: "person",
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    afterHash: entry.after === undefined ? null : stableHash(entry.after),
    reason: entry.reason,
    traceId: context.requestId,
    ipAddress: context.ipAddress ?? null,
    createdAt: context.now,
  });
}

/** The constraint a write broke, whichever driver reports it. */
export function brokenConstraint(error: unknown): string | undefined {
  for (
    let current: unknown = error, depth = 0;
    current && typeof current === "object" && depth < 5;
    current = (current as { cause?: unknown }).cause, depth += 1
  ) {
    const name = (current as { constraint?: unknown }).constraint;
    if (typeof name === "string") return name;
  }
  return undefined;
}

const REFUSALS: Readonly<Record<string, string>> = {
  club_team_name_unique: "The club already has a team with this name.",
  club_team_member_no_overlap: "This person is already on the team.",
  club_team_member_jersey_free: "Another player on the team wears this number.",
  club_entry_player_jersey_unique:
    "Two players on the roster wear the same number.",
};

/** Turns a broken rule of the database into words; rethrows anything else. */
export function refuseBrokenRule(error: unknown): never {
  const constraint = brokenConstraint(error);
  const message = constraint
    ? (REFUSALS[constraint] ??
      Object.entries(REFUSALS).find(([name]) => constraint.includes(name))?.[1])
    : undefined;
  if (message) throw new ClubError("CONFLICT", message);
  throw error;
}
