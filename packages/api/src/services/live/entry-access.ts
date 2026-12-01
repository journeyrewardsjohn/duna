/**
 * Duna Live (LIVE-API-2): members-only entry.
 *
 * An event, or a division of it, can be open to everyone or to the club's
 * members only, optionally narrowed to chosen membership plans. A division's
 * rule overrides the event's. It is enforced on the server in three places:
 *
 * - at entry (`evaluateRegistrationForSession`, which every checkout and
 *   registration passes through);
 * - at team completion: every player who claims a place is checked, and a
 *   team is confirmed only when every player on it qualifies (or, when the
 *   club chose "captain only", when its captain does);
 * - on waitlist promotion (`reconcileDivisionSelection`): a team that is
 *   not confirmed yet is not promoted while a player does not qualify.
 *
 * A membership that lapses after a team is confirmed does not remove the
 * team. Staff can let a named non-member in from the desk (audited).
 *
 * No price is read or returned here: a refusal names the memberships that
 * qualify and where to join, nothing else.
 */
import {
  auditLog,
  divisions,
  getDatabase,
  liveEntryAccess,
  liveEntryExceptions,
  membershipTiers,
  memberships,
  organizations,
  people,
} from "@duna/db";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { stableHash } from "../../canonical";
import type { ApiActor } from "../../context";
import { findLiveSession, type LiveReader } from "./load";
import { selfOrJunior } from "./reads";
import { ownedEvent } from "./store";
import { LiveError } from "./types";

export type EntryAccess = "everyone" | "members_only";
export type EntryTeamRule = "every_player" | "captain_only";

export interface EntryRule {
  readonly access: EntryAccess;
  /** Empty: any of the club's memberships. */
  readonly tierIds: readonly string[];
  readonly teamRule: EntryTeamRule;
  /** Where the rule comes from. */
  readonly source: "division" | "event" | "default";
}

const OPEN: EntryRule = {
  access: "everyone",
  tierIds: [],
  teamRule: "every_player",
  source: "default",
};

/** A membership counts while it is active or in trial, in period, not paused. */
const MEMBER_STATUSES = ["active", "trialing"] as const;

function ruleOf(
  row: typeof liveEntryAccess.$inferSelect | undefined,
  source: EntryRule["source"],
): EntryRule | undefined {
  if (!row) return undefined;
  return {
    access: row.access as EntryAccess,
    tierIds: [...row.tierIds],
    teamRule: row.teamRule as EntryTeamRule,
    source,
  };
}

/** The rule for a division (its own, else the event's), or for the event. */
export async function loadEntryRule(
  sessionId: string,
  divisionId: string | undefined,
  database: LiveReader = getDatabase(),
): Promise<EntryRule> {
  const rows = await database
    .select()
    .from(liveEntryAccess)
    .where(eq(liveEntryAccess.sessionId, sessionId));
  return (
    (divisionId
      ? ruleOf(
          rows.find((row) => row.divisionId === divisionId),
          "division",
        )
      : undefined) ??
    ruleOf(
      rows.find((row) => row.divisionId === null),
      "event",
    ) ??
    OPEN
  );
}

/** The club's memberships that qualify under a rule, by name. No prices. */
export async function qualifyingMemberships(
  organizationId: string,
  rule: Pick<EntryRule, "tierIds">,
  database: LiveReader = getDatabase(),
): Promise<{ id: string; name: string }[]> {
  const rows = await database
    .select({ id: membershipTiers.id, name: membershipTiers.name })
    .from(membershipTiers)
    .where(
      and(
        eq(membershipTiers.organizationId, organizationId),
        eq(membershipTiers.active, true),
        ...(rule.tierIds.length
          ? [inArray(membershipTiers.id, [...rule.tierIds])]
          : []),
      ),
    );
  return rows.sort((left, right) => left.name.localeCompare(right.name));
}

/** Who among these people may enter under the rule: members, and desk exceptions. */
export async function qualifyingPeople(input: {
  readonly organizationId: string;
  readonly sessionId: string;
  readonly rule: EntryRule;
  readonly personIds: readonly string[];
  readonly now: Date;
  readonly database?: LiveReader;
}): Promise<Set<string>> {
  const personIds = [...new Set(input.personIds)];
  if (input.rule.access === "everyone" || personIds.length === 0)
    return new Set(personIds);
  const database = input.database ?? getDatabase();
  const [memberRows, exceptionRows] = await Promise.all([
    database
      .select({ personId: memberships.personId })
      .from(memberships)
      .innerJoin(membershipTiers, eq(memberships.tierId, membershipTiers.id))
      .where(
        and(
          eq(membershipTiers.organizationId, input.organizationId),
          inArray(memberships.personId, personIds),
          inArray(memberships.status, [...MEMBER_STATUSES]),
          or(
            isNull(memberships.currentPeriodEndsAt),
            sql`${memberships.currentPeriodEndsAt} > ${input.now}`,
          ),
          or(
            isNull(memberships.pausedUntil),
            sql`${memberships.pausedUntil} <= ${input.now}`,
          ),
          ...(input.rule.tierIds.length
            ? [inArray(memberships.tierId, [...input.rule.tierIds])]
            : []),
        ),
      ),
    database
      .select({ personId: liveEntryExceptions.personId })
      .from(liveEntryExceptions)
      .where(
        and(
          eq(liveEntryExceptions.sessionId, input.sessionId),
          inArray(liveEntryExceptions.personId, personIds),
        ),
      ),
  ]);
  return new Set([
    ...memberRows.map((row) => row.personId),
    ...exceptionRows.map((row) => row.personId),
  ]);
}

function listWords(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
}

export interface EntryRefusal {
  readonly message: string;
  readonly memberships: readonly string[];
  /** The club's public page: where a person joins. */
  readonly joinPath: string;
  readonly clubName: string;
}

async function refusalFor(input: {
  readonly organizationId: string;
  readonly rule: EntryRule;
  readonly scope: "division" | "event";
  readonly role: "captain" | "teammate";
  readonly database: LiveReader;
}): Promise<EntryRefusal> {
  const [[club], tiers] = await Promise.all([
    input.database
      .select({ name: organizations.name, slug: organizations.slug })
      .from(organizations)
      .where(eq(organizations.id, input.organizationId))
      .limit(1),
    qualifyingMemberships(input.organizationId, input.rule, input.database),
  ]);
  const clubName = club?.name ?? "the club";
  const names = tiers.map((tier) => tier.name);
  const which = input.rule.tierIds.length
    ? `A ${listWords(names)} membership qualifies.`
    : names.length
      ? `Any ${clubName} membership qualifies (${names.join(", ")}).`
      : `Any ${clubName} membership qualifies.`;
  const who =
    input.role === "teammate"
      ? "every player on a team"
      : input.rule.teamRule === "captain_only"
        ? "the team's captain"
        : "every player";
  return {
    message: `This ${input.scope} is for members of ${clubName}: ${who} needs a membership. ${which} Join on the club's page.`,
    memberships: names,
    joinPath: `/clubs/${club?.slug ?? ""}`,
    clubName,
  };
}

/**
 * May this person enter? Returns nothing when they may, and the refusal
 * (words, the memberships that qualify, where to join) when they may not.
 * A teammate is not checked when the club chose "captain only".
 */
export async function entryRefusalFor(input: {
  readonly sessionId: string;
  readonly divisionId?: string;
  readonly personId: string;
  readonly role: "captain" | "teammate";
  readonly now: Date;
}): Promise<EntryRefusal | undefined> {
  const database = getDatabase();
  const rule = await loadEntryRule(input.sessionId, input.divisionId, database);
  if (rule.access === "everyone") return undefined;
  if (input.role === "teammate" && rule.teamRule === "captain_only")
    return undefined;
  const found = await findLiveSession({ sessionId: input.sessionId }, database);
  if (!found?.organizationId) return undefined;
  const allowed = await qualifyingPeople({
    organizationId: found.organizationId,
    sessionId: input.sessionId,
    rule,
    personIds: [input.personId],
    now: input.now,
    database,
  });
  if (allowed.has(input.personId)) return undefined;
  return refusalFor({
    organizationId: found.organizationId,
    rule,
    scope:
      input.divisionId && rule.source === "division" ? "division" : "event",
    role: input.role,
    database,
  });
}

/**
 * Waitlist promotion and team completion: the teams, among those not yet
 * confirmed, that cannot be confirmed now because a player (or, "captain
 * only", the captain) does not qualify. The captain is first in `personIds`.
 */
export async function teamsHeldByEntryAccess(input: {
  readonly organizationId: string;
  readonly sessionId: string;
  readonly divisionId: string;
  readonly teams: readonly {
    readonly id: string;
    readonly personIds: readonly string[];
  }[];
  readonly now: Date;
}): Promise<{ held: Set<string>; rule: EntryRule }> {
  const rule = await loadEntryRule(input.sessionId, input.divisionId);
  if (rule.access === "everyone" || input.teams.length === 0)
    return { held: new Set(), rule };
  const needed = (team: (typeof input.teams)[number]) =>
    rule.teamRule === "captain_only"
      ? team.personIds.slice(0, 1)
      : team.personIds;
  const allowed = await qualifyingPeople({
    organizationId: input.organizationId,
    sessionId: input.sessionId,
    rule,
    personIds: input.teams.flatMap(needed),
    now: input.now,
  });
  return {
    held: new Set(
      input.teams
        .filter((team) => needed(team).some((id) => !allowed.has(id)))
        .map((team) => team.id),
    ),
    rule,
  };
}

// --- Reads ---------------------------------------------------------------------

async function describeRules(
  organizationId: string,
  sessionId: string,
  database: LiveReader,
) {
  const [rows, divisionRows, tiers, [club]] = await Promise.all([
    database
      .select()
      .from(liveEntryAccess)
      .where(eq(liveEntryAccess.sessionId, sessionId)),
    database
      .select({ id: divisions.id, name: divisions.name })
      .from(divisions)
      .where(eq(divisions.sessionId, sessionId)),
    database
      .select({ id: membershipTiers.id, name: membershipTiers.name })
      .from(membershipTiers)
      .where(
        and(
          eq(membershipTiers.organizationId, organizationId),
          eq(membershipTiers.active, true),
        ),
      ),
    database
      .select({ name: organizations.name, slug: organizations.slug })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1),
  ]);
  const event = ruleOf(
    rows.find((row) => row.divisionId === null),
    "event",
  );
  const nameOf = new Map(tiers.map((tier) => [tier.id, tier.name]));
  const namesFor = (rule: EntryRule) =>
    rule.access === "everyone"
      ? []
      : (rule.tierIds.length
          ? rule.tierIds.flatMap((id) =>
              nameOf.has(id) ? [nameOf.get(id)!] : [],
            )
          : tiers.map((tier) => tier.name)
        ).sort((left, right) => left.localeCompare(right));
  const shape = (rule: EntryRule) => ({
    access: rule.access,
    /** True when chosen plans narrow it; false means any membership. */
    narrowed: rule.access === "members_only" && rule.tierIds.length > 0,
    memberships: namesFor(rule),
    teamRule: rule.teamRule,
  });
  return {
    club: {
      name: club?.name ?? "",
      /** Where a person joins: the club's public page. */
      joinPath: `/clubs/${club?.slug ?? ""}`,
    },
    event: shape(event ?? OPEN),
    divisions: divisionRows
      .map((division) => {
        const own = ruleOf(
          rows.find((row) => row.divisionId === division.id),
          "division",
        );
        return {
          divisionId: division.id,
          name: division.name,
          ...shape(own ?? event ?? OPEN),
          /** The division has no rule of its own: it follows the event. */
          inherited: !own,
        };
      })
      .sort((left, right) => left.name.localeCompare(right.name)),
    tiers,
    rows,
  };
}

const PUBLIC_STATUSES = new Set([
  "published",
  "registration-open",
  "live",
  "weather-hold",
  "completed",
]);

/** Public: "Members only", and which memberships qualify by name. */
export async function loadPublicEntryAccess(input: { readonly slug: string }) {
  const database = getDatabase();
  const found = await findLiveSession({ slug: input.slug }, database);
  if (!found?.organizationId || !PUBLIC_STATUSES.has(found.session.status)) {
    throw new LiveError("NOT_FOUND", "This event was not found.");
  }
  const described = await describeRules(
    found.organizationId,
    found.session.id,
    database,
  );
  return {
    club: described.club,
    event: described.event,
    divisions: described.divisions,
  };
}

/** A signed-in person (or their junior): may they enter, and if not, why. */
export async function loadMyEntryAccess(input: {
  readonly actor: ApiActor;
  readonly sessionId: string;
  readonly divisionId?: string;
  readonly personId?: string;
  readonly now: Date;
}) {
  const subjectId = await selfOrJunior(input.actor, input.personId);
  const refusal = await entryRefusalFor({
    sessionId: input.sessionId,
    ...(input.divisionId ? { divisionId: input.divisionId } : {}),
    personId: subjectId,
    role: "captain",
    now: input.now,
  });
  const rule = await loadEntryRule(input.sessionId, input.divisionId);
  return {
    access: rule.access,
    allowed: !refusal,
    teamRule: rule.teamRule,
    ...(refusal
      ? {
          message: refusal.message,
          memberships: [...refusal.memberships],
          joinPath: refusal.joinPath,
        }
      : {}),
  };
}

/** Staff: the rules, the club's memberships to choose from, the exceptions. */
export async function loadOperatorEntryAccess(input: {
  readonly organizationId: string;
  readonly sessionId: string;
}) {
  await ownedEvent(input.organizationId, input.sessionId);
  const database = getDatabase();
  const described = await describeRules(
    input.organizationId,
    input.sessionId,
    database,
  );
  const exceptions = await database
    .select({
      personId: liveEntryExceptions.personId,
      name: people.displayName,
      reason: liveEntryExceptions.reason,
      at: liveEntryExceptions.createdAt,
    })
    .from(liveEntryExceptions)
    .innerJoin(people, eq(people.id, liveEntryExceptions.personId))
    .where(eq(liveEntryExceptions.sessionId, input.sessionId));
  const tierIdsOf = (divisionId: string | null) => [
    ...(described.rows.find((row) => row.divisionId === divisionId)?.tierIds ??
      []),
  ];
  return {
    club: described.club,
    event: { ...described.event, tierIds: tierIdsOf(null) },
    divisions: described.divisions.map((division) => ({
      ...division,
      tierIds: division.inherited ? [] : tierIdsOf(division.divisionId),
    })),
    /** The club's memberships a rule can be narrowed to. Names only. */
    memberships: described.tiers.sort((left, right) =>
      left.name.localeCompare(right.name),
    ),
    exceptions: exceptions.map((row) => ({
      personId: row.personId,
      name: row.name,
      reason: row.reason,
      at: row.at.toISOString(),
    })),
  };
}

// --- Writes --------------------------------------------------------------------

interface WriteInput {
  readonly organizationId: string;
  readonly actorPersonId: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}

async function auditEntry(
  input: WriteInput,
  entry: {
    action: string;
    entityType: string;
    entityId: string;
    before?: unknown;
    after?: unknown;
    reason: string;
  },
) {
  await getDatabase()
    .insert(auditLog)
    .values({
      organizationId: input.organizationId,
      actorPersonId: input.actorPersonId,
      actorType: "person",
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      ...(entry.before !== undefined
        ? { beforeHash: stableHash(entry.before) }
        : {}),
      ...(entry.after !== undefined
        ? { afterHash: stableHash(entry.after) }
        : {}),
      reason: entry.reason,
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    });
}

/**
 * Set the rule for the event (`divisionId` omitted) or for one division.
 * `inherit` removes a division's own rule so it follows the event again.
 */
export async function setEntryAccess(
  input: WriteInput & {
    readonly sessionId: string;
    readonly divisionId?: string;
    readonly rule:
      | { readonly inherit: true }
      | {
          readonly access: EntryAccess;
          readonly tierIds: readonly string[];
          readonly teamRule: EntryTeamRule;
        };
  },
) {
  await ownedEvent(input.organizationId, input.sessionId);
  const database = getDatabase();
  if (input.divisionId) {
    const [division] = await database
      .select({ id: divisions.id })
      .from(divisions)
      .where(
        and(
          eq(divisions.id, input.divisionId),
          eq(divisions.sessionId, input.sessionId),
        ),
      )
      .limit(1);
    if (!division)
      throw new LiveError("NOT_FOUND", "This division was not found.");
  }
  const target = input.divisionId
    ? eq(liveEntryAccess.divisionId, input.divisionId)
    : and(
        eq(liveEntryAccess.sessionId, input.sessionId),
        isNull(liveEntryAccess.divisionId),
      );
  const [current] = await database
    .select()
    .from(liveEntryAccess)
    .where(target)
    .limit(1);
  const before = ruleOf(current, input.divisionId ? "division" : "event");
  if ("inherit" in input.rule) {
    if (!input.divisionId) {
      throw new LiveError(
        "BAD_REQUEST",
        "Only a division can follow the event's rule.",
      );
    }
    if (current) {
      await database.delete(liveEntryAccess).where(target);
      await auditEntry(input, {
        action: "event.entry_access_changed",
        entityType: "division",
        entityId: input.divisionId,
        before,
        after: { inherit: true },
        reason: "This division follows the event's entry rule again.",
      });
    }
  } else {
    const tierIds = [...new Set(input.rule.tierIds)].sort();
    const next = {
      access: input.rule.access,
      tierIds: input.rule.access === "members_only" ? tierIds : [],
      teamRule: input.rule.teamRule,
    };
    if (next.tierIds.length > 0) {
      const known = await database
        .select({ id: membershipTiers.id })
        .from(membershipTiers)
        .where(
          and(
            eq(membershipTiers.organizationId, input.organizationId),
            eq(membershipTiers.active, true),
            inArray(membershipTiers.id, next.tierIds),
          ),
        );
      if (known.length !== next.tierIds.length) {
        throw new LiveError(
          "BAD_REQUEST",
          "Choose from this club's current memberships.",
        );
      }
    }
    const same =
      before &&
      before.access === next.access &&
      before.teamRule === next.teamRule &&
      stableHash([...before.tierIds].sort()) === stableHash(next.tierIds);
    if (!same) {
      if (current) {
        await database
          .update(liveEntryAccess)
          .set({
            ...next,
            updatedByPersonId: input.actorPersonId,
            updatedAt: input.now,
          })
          .where(eq(liveEntryAccess.id, current.id));
      } else {
        await database.insert(liveEntryAccess).values({
          organizationId: input.organizationId,
          sessionId: input.sessionId,
          divisionId: input.divisionId ?? null,
          ...next,
          updatedByPersonId: input.actorPersonId,
          createdAt: input.now,
          updatedAt: input.now,
        });
      }
      await auditEntry(input, {
        action: "event.entry_access_changed",
        entityType: input.divisionId ? "division" : "session",
        entityId: input.divisionId ?? input.sessionId,
        ...(before ? { before } : {}),
        after: next,
        reason:
          next.access === "members_only"
            ? "Entry was limited to the club's members."
            : "Entry was opened to everyone.",
      });
    }
  }
  return loadOperatorEntryAccess(input);
}

/**
 * From the desk: let a named person who is not a member enter this event.
 * `allowed: false` takes that back (it does not remove a team already in).
 */
export async function setEntryException(
  input: WriteInput & {
    readonly sessionId: string;
    readonly personId: string;
    readonly allowed: boolean;
    readonly reason: string;
  },
) {
  await ownedEvent(input.organizationId, input.sessionId);
  const database = getDatabase();
  const [person] = await database
    .select({ id: people.id })
    .from(people)
    .where(eq(people.id, input.personId))
    .limit(1);
  if (!person) throw new LiveError("NOT_FOUND", "This person was not found.");
  const where = and(
    eq(liveEntryExceptions.sessionId, input.sessionId),
    eq(liveEntryExceptions.personId, input.personId),
  );
  const [current] = await database
    .select({ personId: liveEntryExceptions.personId })
    .from(liveEntryExceptions)
    .where(where)
    .limit(1);
  if (input.allowed && !current) {
    await database.insert(liveEntryExceptions).values({
      sessionId: input.sessionId,
      personId: input.personId,
      organizationId: input.organizationId,
      reason: input.reason,
      addedByPersonId: input.actorPersonId,
      createdAt: input.now,
    });
    await auditEntry(input, {
      action: "event.non_member_allowed",
      entityType: "person",
      entityId: input.personId,
      after: { sessionId: input.sessionId },
      reason: input.reason,
    });
  } else if (!input.allowed && current) {
    await database.delete(liveEntryExceptions).where(where);
    await auditEntry(input, {
      action: "event.non_member_allowance_removed",
      entityType: "person",
      entityId: input.personId,
      before: { sessionId: input.sessionId },
      reason: input.reason,
    });
  }
  return { personId: input.personId, allowed: input.allowed };
}
