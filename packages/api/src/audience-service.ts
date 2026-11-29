import {
  catalogFulfillments,
  registrations as sessionRegistrations,
  programs,
  sessions,
  audienceSnapshotMembers,
  audienceSnapshots,
  audienceVersionMembers,
  audienceVersions,
  audiences,
  auditLog,
  getDatabase,
  getTransactionalDatabase,
  organizationParticipants,
  people,
  guardianships,
  ratings,
} from "@duna/db";
import {
  audienceRuleHash,
  canonicalizeAudienceRuleAst,
  evaluateAudienceRule,
  audienceRuleRequiresScope,
  type AudienceMode,
  type AudienceRuleAst,
} from "@duna/core";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { ApiActor } from "./context";
import { stableHash } from "./canonical";
import { canSeeClubMoney } from "./money-visibility";

export class AudienceServiceError extends Error {
  constructor(
    readonly code:
      "DATABASE_REQUIRED" | "FORBIDDEN" | "NOT_FOUND" | "INVALID_AUDIENCE",
    message: string,
  ) {
    super(message);
    this.name = "AudienceServiceError";
  }
}

export interface AudienceSummary {
  readonly id: string;
  readonly name: string;
  readonly mode: AudienceMode;
  readonly status: "active" | "archived";
  readonly currentVersionId?: string;
  readonly revision: number;
  readonly estimatedSize: number;
  readonly projectionStatus: "complete" | "partial" | "unavailable";
  readonly unavailableFactKeys: readonly string[];
  readonly updatedAt: string;
  readonly members: readonly {
    readonly id: string;
    readonly displayName: string;
    readonly initials: string;
    readonly avatarUrl?: string;
  }[];
  /**
   * The current revision's rule. Absent when the actor may not see it (a
   * rule on payment facts for an actor without `payments:read`). The
   * existing `operator.audiences` output schema strips it; Marketing
   * (`operator.marketing.*`) returns it.
   */
  readonly ruleAst?: AudienceRuleAst;
  /** The rule uses payment facts (lifetime value, payment state). */
  readonly usesPaymentFacts: boolean;
  /**
   * The rule and the people in it are hidden from this actor: a rule on
   * payment facts lets anyone who sees its members infer who spends more
   * (docs/product/money-visibility.md). Decided here, on the server.
   */
  readonly restricted: boolean;
}

export interface AudienceBuilderWorkspace {
  readonly candidateCount: number;
  readonly people: readonly {
    readonly id: string;
    readonly displayName: string;
    readonly initials: string;
    readonly avatarUrl?: string;
    readonly homeMarket?: string;
    readonly isMinor: boolean;
    readonly roles: readonly ("player" | "member" | "parent")[];
    readonly sandRating?: number;
  }[];
}

function organizationId(actor: ApiActor): string {
  if (!actor.organizationId)
    throw new AudienceServiceError(
      "FORBIDDEN",
      "An organization context is required.",
    );
  return actor.organizationId;
}

/** Owners and managers may build live-rule audiences; others pick people. */
export function canUseDynamic(actor: ApiActor): boolean {
  return (
    actor.scopes.includes("*") ||
    actor.roles.some((role) => role === "owner" || role === "manager")
  );
}

function hasScope(actor: ApiActor, scope: string): boolean {
  return actor.scopes.includes("*") || actor.scopes.includes(scope);
}

/** True when an audience definition reads payment facts. */
export function audienceUsesPaymentFacts(
  mode: AudienceMode,
  ruleAst: unknown,
): boolean {
  if (mode === "static" || !ruleAst || typeof ruleAst !== "object")
    return false;
  try {
    return audienceRuleRequiresScope(
      ruleAst as AudienceRuleAst,
      "payments:read",
    );
  } catch {
    // A rule that no longer parses is treated as sensitive: hide it.
    return true;
  }
}

/**
 * PRIV-2 follow-up (H-MARKETING): an audience built on payment facts shows
 * its rule and its members only to actors who may see money. Everyone else
 * sees its name and size, never who is in it.
 */
export function audienceRestrictedFor(
  actor: ApiActor,
  mode: AudienceMode,
  ruleAst: unknown,
): boolean {
  return audienceUsesPaymentFacts(mode, ruleAst) && !canSeeClubMoney(actor);
}

function requireAudienceDatabase(actor: ApiActor): void {
  if (!actor.isDemo && !process.env.DATABASE_URL) {
    throw new AudienceServiceError(
      "DATABASE_REQUIRED",
      "Audience changes require the connected Duna database.",
    );
  }
}

function canonicalDefinition(input: {
  mode: AudienceMode;
  ruleAst: AudienceRuleAst;
  includePersonIds: readonly string[];
  excludePersonIds: readonly string[];
}) {
  return {
    mode: input.mode,
    ruleAst: canonicalizeAudienceRuleAst(input.ruleAst),
    includePersonIds: [...input.includePersonIds].sort(),
    excludePersonIds: [...input.excludePersonIds].sort(),
  };
}

async function validateAudienceDefinition(input: {
  actor: ApiActor;
  mode: AudienceMode;
  ruleAst: AudienceRuleAst;
  includePersonIds: readonly string[];
  excludePersonIds: readonly string[];
}) {
  const ruleAst = canonicalizeAudienceRuleAst(input.ruleAst);
  if (
    new Set(input.includePersonIds).size !== input.includePersonIds.length ||
    new Set(input.excludePersonIds).size !== input.excludePersonIds.length
  )
    throw new AudienceServiceError(
      "INVALID_AUDIENCE",
      "Each person may appear only once in an audience revision.",
    );
  if (input.includePersonIds.some((id) => input.excludePersonIds.includes(id)))
    throw new AudienceServiceError(
      "INVALID_AUDIENCE",
      "A person cannot be both included and excluded.",
    );
  if (input.mode !== "static" && !canUseDynamic(input.actor))
    throw new AudienceServiceError(
      "FORBIDDEN",
      "Only managers and owners can create or revise dynamic audiences.",
    );
  if (
    input.mode !== "static" &&
    audienceRuleRequiresScope(ruleAst, "payments:read") &&
    !hasScope(input.actor, "payments:read")
  )
    throw new AudienceServiceError(
      "FORBIDDEN",
      "Payment facts require payments:read.",
    );
  requireAudienceDatabase(input.actor);
  if (input.actor.isDemo) return ruleAst;
  const ids = [...input.includePersonIds, ...input.excludePersonIds];
  if (ids.length) {
    const rows = await getDatabase()
      .select({ personId: organizationParticipants.personId })
      .from(organizationParticipants)
      .where(
        and(
          eq(
            organizationParticipants.organizationId,
            organizationId(input.actor),
          ),
          eq(organizationParticipants.status, "active"),
          inArray(organizationParticipants.personId, ids),
        ),
      );
    const foundIds = new Set(rows.map((row) => row.personId));
    if (ids.some((id) => !foundIds.has(id)))
      throw new AudienceServiceError(
        "FORBIDDEN",
        "Audience members must be active participants of this organization.",
      );
  }
  return ruleAst;
}

const demoRuleAst: AudienceRuleAst = {
  version: 1,
  root: {
    kind: "group",
    operator: "all",
    rules: [
      {
        kind: "condition",
        fact: "person-type",
        operator: "is",
        value: "player",
      },
    ],
  },
};

const demoAudience: AudienceSummary = {
  id: "00000000-0000-4000-8000-000000000091",
  name: "Active players",
  mode: "dynamic",
  status: "active",
  currentVersionId: "00000000-0000-4000-8000-000000000092",
  revision: 1,
  estimatedSize: 3,
  projectionStatus: "complete",
  unavailableFactKeys: [],
  updatedAt: "2026-08-21T12:00:00.000Z",
  // The demo players the rule matches (see `demoBuilderPeople`).
  members: [
    {
      id: "10000000-0000-4000-8000-000000000201",
      displayName: "Maya Chen",
      initials: "MC",
    },
    {
      id: "10000000-0000-4000-8000-000000000202",
      displayName: "Jordan Smith",
      initials: "JS",
    },
    {
      id: "10000000-0000-4000-8000-000000000205",
      displayName: "Noah Martinez",
      initials: "NM",
    },
  ],
  ruleAst: demoRuleAst,
  usesPaymentFacts: false,
  restricted: false,
};

/**
 * A demo audience on a payment fact: its rule and members are hidden from
 * roles without `payments:read`. Payment facts are not connected to the
 * projection yet, so it is partial and counts nobody (never a made-up size).
 */
const demoPaymentAudience: AudienceSummary = {
  id: "00000000-0000-4000-8000-000000000095",
  name: "Payment needs attention",
  mode: "dynamic",
  status: "active",
  currentVersionId: "00000000-0000-4000-8000-000000000096",
  revision: 1,
  estimatedSize: 0,
  projectionStatus: "partial",
  unavailableFactKeys: ["payment-state"],
  updatedAt: "2026-08-21T12:00:00.000Z",
  members: [],
  ruleAst: {
    version: 1,
    root: {
      kind: "group",
      operator: "all",
      rules: [
        {
          kind: "condition",
          fact: "payment-state",
          operator: "is",
          value: "failed",
        },
      ],
    },
  },
  usesPaymentFacts: true,
  restricted: false,
};

/** What this actor may see of an audience: the rule and members, or neither. */
function visibleTo(
  actor: ApiActor,
  audience: AudienceSummary,
): AudienceSummary {
  const restricted = audienceRestrictedFor(
    actor,
    audience.mode,
    audience.ruleAst,
  );
  const usesPaymentFacts = audienceUsesPaymentFacts(
    audience.mode,
    audience.ruleAst,
  );
  if (!restricted) return { ...audience, usesPaymentFacts, restricted };
  const { ruleAst: hidden, ...rest } = audience;
  void hidden; // never leaves the server for this actor
  return { ...rest, members: [], usesPaymentFacts, restricted: true };
}

const demoBuilderPeople: AudienceBuilderWorkspace["people"] = [
  {
    id: "10000000-0000-4000-8000-000000000201",
    displayName: "Maya Chen",
    initials: "MC",
    homeMarket: "Santa Monica, CA",
    isMinor: false,
    roles: ["player"],
    sandRating: 5.42,
  },
  {
    id: "10000000-0000-4000-8000-000000000202",
    displayName: "Jordan Smith",
    initials: "JS",
    homeMarket: "Manhattan Beach, CA",
    isMinor: false,
    roles: ["player"],
    sandRating: 4.86,
  },
  {
    id: "10000000-0000-4000-8000-000000000203",
    displayName: "Ava Patel",
    initials: "AP",
    homeMarket: "Hermosa Beach, CA",
    isMinor: true,
    roles: ["player"],
    sandRating: 3.91,
  },
  {
    id: "10000000-0000-4000-8000-000000000204",
    displayName: "Elena Patel",
    initials: "EP",
    homeMarket: "Hermosa Beach, CA",
    isMinor: false,
    roles: ["parent"],
  },
  {
    id: "10000000-0000-4000-8000-000000000205",
    displayName: "Noah Martinez",
    initials: "NM",
    homeMarket: "Long Beach, CA",
    isMinor: false,
    roles: ["member", "player"],
    sandRating: 4.25,
  },
];

export async function getAudienceBuilderWorkspace(
  actor: ApiActor,
): Promise<AudienceBuilderWorkspace> {
  requireAudienceDatabase(actor);
  if (actor.isDemo)
    return {
      candidateCount: demoBuilderPeople.length,
      people: demoBuilderPeople,
    };
  const db = getDatabase();
  const orgId = organizationId(actor);
  const rows = await db
    .select({
      personId: people.id,
      displayName: people.displayName,
      avatarUrl: people.avatarUrl,
      homeMarket: people.homeMarket,
      isMinor: people.isMinor,
      relationship: organizationParticipants.relationship,
    })
    .from(organizationParticipants)
    .innerJoin(people, eq(organizationParticipants.personId, people.id))
    .where(
      and(
        eq(organizationParticipants.organizationId, orgId),
        eq(organizationParticipants.status, "active"),
      ),
    );
  const peopleById = new Map<
    string,
    {
      id: string;
      displayName: string;
      initials: string;
      avatarUrl?: string;
      homeMarket?: string;
      isMinor: boolean;
      roles: Set<"player" | "member" | "parent">;
    }
  >();
  for (const row of rows) {
    const current = peopleById.get(row.personId) ?? {
      id: row.personId,
      displayName: row.displayName,
      initials: row.displayName
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0])
        .join("")
        .toUpperCase(),
      ...(row.avatarUrl ? { avatarUrl: row.avatarUrl } : {}),
      ...(row.homeMarket ? { homeMarket: row.homeMarket } : {}),
      isMinor: row.isMinor,
      roles: new Set<"player" | "member" | "parent">(),
    };
    current.roles.add(
      row.relationship === "guardian"
        ? "parent"
        : row.relationship === "member"
          ? "member"
          : "player",
    );
    peopleById.set(row.personId, current);
  }
  const candidateIds = [...peopleById.keys()];
  const ratingRows = candidateIds.length
    ? await db
        .select({ personId: ratings.personId, display: ratings.display })
        .from(ratings)
        .where(
          and(
            inArray(ratings.personId, candidateIds),
            eq(ratings.discipline, "beach-2s"),
          ),
        )
    : [];
  const ratingByPerson = new Map(
    ratingRows.map((row) => [row.personId, row.display] as const),
  );
  const builderPeople = [...peopleById.values()]
    .sort((left, right) => left.displayName.localeCompare(right.displayName))
    .map((person) => ({
      ...person,
      roles: [...person.roles],
      ...(ratingByPerson.has(person.id)
        ? { sandRating: ratingByPerson.get(person.id) }
        : {}),
    }));
  return { candidateCount: builderPeople.length, people: builderPeople };
}

type RegistrationFact = {
  readonly referenceId: string;
  readonly kind: "event" | "product";
  readonly status: string;
};

function audienceRuleUsesFact(ruleAst: AudienceRuleAst, fact: string) {
  const visit = (rule: AudienceRuleAst["root"]["rules"][number]): boolean =>
    rule.kind === "condition" ? rule.fact === fact : rule.rules.some(visit);
  return ruleAst.root.rules.some(visit);
}

/**
 * Registration facts for the "registered for" rule: event registrations
 * (`registrations` by session) and offering purchases (`catalog_fulfillments`
 * by catalog item), for this club only. A live registration counts as
 * "registered" and as its own state; read only when a rule needs it.
 */
async function loadRegistrationFacts(input: {
  readonly organizationId: string;
  readonly personIds: readonly string[];
  readonly needed: boolean;
}): Promise<Map<string, RegistrationFact[]> | undefined> {
  if (!input.needed) return undefined;
  const byPerson = new Map<string, RegistrationFact[]>();
  if (input.personIds.length === 0) return byPerson;
  const add = (personId: string, fact: RegistrationFact) => {
    const list = byPerson.get(personId) ?? [];
    list.push(fact);
    byPerson.set(personId, list);
  };
  const db = getDatabase();
  const [eventRows, productRows] = await Promise.all([
    db
      .select({
        personId: sessionRegistrations.personId,
        sessionId: sessionRegistrations.sessionId,
        status: sessionRegistrations.status,
      })
      .from(sessionRegistrations)
      .innerJoin(sessions, eq(sessions.id, sessionRegistrations.sessionId))
      .innerJoin(programs, eq(programs.id, sessions.programId))
      .where(
        and(
          eq(programs.organizationId, input.organizationId),
          inArray(sessionRegistrations.personId, [...input.personIds]),
        ),
      ),
    db
      .select({
        personId: catalogFulfillments.personId,
        catalogItemId: catalogFulfillments.catalogItemId,
        status: catalogFulfillments.status,
      })
      .from(catalogFulfillments)
      .where(
        and(
          eq(catalogFulfillments.organizationId, input.organizationId),
          inArray(catalogFulfillments.personId, [...input.personIds]),
        ),
      ),
  ]);
  for (const row of eventRows) {
    const status = row.status as string;
    add(row.personId, { kind: "event", referenceId: row.sessionId, status });
    if (
      status === "pending" ||
      status === "confirmed" ||
      status === "checked-in"
    )
      add(row.personId, {
        kind: "event",
        referenceId: row.sessionId,
        status: "registered",
      });
  }
  for (const row of productRows) {
    if (!row.personId) continue;
    const live = ["held", "pending", "ready", "fulfilled"].includes(row.status);
    const statuses = live
      ? [
          "registered",
          ...(row.status === "held" || row.status === "pending"
            ? []
            : ["confirmed"]),
        ]
      : [row.status];
    for (const status of statuses)
      add(row.personId, {
        kind: "product",
        referenceId: row.catalogItemId,
        status,
      });
  }
  return byPerson;
}

async function projectAudience(input: {
  organizationId: string;
  mode: AudienceMode;
  ruleAst: AudienceRuleAst;
  includePersonIds: readonly string[];
  excludePersonIds: readonly string[];
}) {
  const db = getDatabase();
  const candidateRows = await db
    .select({ person: people })
    .from(organizationParticipants)
    .innerJoin(people, eq(organizationParticipants.personId, people.id))
    .where(
      and(
        eq(organizationParticipants.organizationId, input.organizationId),
        eq(organizationParticipants.status, "active"),
      ),
    );
  const candidates = [
    ...new Map(candidateRows.map(({ person }) => [person.id, person])).values(),
  ];
  const candidateIds = candidates.map((person) => person.id);
  const guardianRows = candidateIds.length
    ? await db
        .select()
        .from(guardianships)
        .where(
          and(
            eq(guardianships.verified, true),
            eq(guardianships.reviewStatus, "verified"),
            inArray(guardianships.guardianId, candidateIds),
            inArray(guardianships.minorId, candidateIds),
          ),
        )
    : [];
  const dependents = new Map<string, number>();
  for (const guardian of guardianRows)
    dependents.set(
      guardian.guardianId,
      (dependents.get(guardian.guardianId) ?? 0) + 1,
    );
  const registrationsByPerson = await loadRegistrationFacts({
    organizationId: input.organizationId,
    personIds: candidateIds,
    needed: audienceRuleUsesFact(input.ruleAst, "registration"),
  });
  const unavailable = new Set<string>();
  const members = candidates.map((person) => {
    const facts = {
      personType: person.isMinor
        ? ("minor" as const)
        : dependents.has(person.id)
          ? ("adult-guardian" as const)
          : ("player" as const),
      verifiedDependentCount: dependents.get(person.id) ?? 0,
      ...(registrationsByPerson
        ? { registrations: registrationsByPerson.get(person.id) ?? [] }
        : {}),
    };
    const evaluation =
      input.mode === "static"
        ? { matches: false, unavailable: [], reasons: [] }
        : evaluateAudienceRule(input.ruleAst, facts);
    evaluation.unavailable.forEach((fact) => unavailable.add(fact));
    const included = input.excludePersonIds.includes(person.id)
      ? false
      : input.includePersonIds.includes(person.id)
        ? true
        : evaluation.matches;
    return {
      personId: person.id,
      included,
      reasonCode: input.excludePersonIds.includes(person.id)
        ? ("explicit-exclude" as const)
        : input.includePersonIds.includes(person.id)
          ? ("static-include" as const)
          : evaluation.matches
            ? ("dynamic-match" as const)
            : evaluation.unavailable.length
              ? ("fact-unavailable" as const)
              : ("rule-no-match" as const),
      reasons: input.excludePersonIds.includes(person.id)
        ? ["Explicitly excluded."]
        : input.includePersonIds.includes(person.id)
          ? ["Explicitly included."]
          : evaluation.reasons,
    };
  });
  return {
    candidateCount: candidates.length,
    members,
    unavailable: [...unavailable],
    status: unavailable.size ? ("partial" as const) : ("complete" as const),
  };
}

export async function listAudiences(
  actor: ApiActor,
): Promise<readonly AudienceSummary[]> {
  requireAudienceDatabase(actor);
  if (actor.isDemo)
    return [demoAudience, demoPaymentAudience].map((audience) =>
      visibleTo(actor, audience),
    );
  const orgId = organizationId(actor);
  const database = getDatabase();
  const rows = await database
    .select({
      audience: audiences,
      version: audienceVersions,
      snapshot: audienceSnapshots,
    })
    .from(audiences)
    .leftJoin(
      audienceVersions,
      and(
        eq(audiences.currentVersionId, audienceVersions.id),
        eq(audienceVersions.audienceId, audiences.id),
      ),
    )
    .leftJoin(
      audienceSnapshots,
      eq(audienceSnapshots.audienceVersionId, audienceVersions.id),
    )
    .where(eq(audiences.organizationId, orgId))
    .orderBy(desc(audiences.updatedAt), desc(audienceSnapshots.evaluatedAt));
  const byAudience = new Map<string, (typeof rows)[number]>();
  for (const row of rows)
    if (!byAudience.has(row.audience.id)) byAudience.set(row.audience.id, row);
  const selected = [...byAudience.values()];
  const snapshotIds = selected.flatMap(({ snapshot }) =>
    snapshot ? [snapshot.id] : [],
  );
  const previewRows = snapshotIds.length
    ? await database
        .select({
          snapshotId: audienceSnapshotMembers.audienceSnapshotId,
          personId: people.id,
          displayName: people.displayName,
          avatarUrl: people.avatarUrl,
        })
        .from(audienceSnapshotMembers)
        .innerJoin(people, eq(audienceSnapshotMembers.personId, people.id))
        .where(
          and(
            inArray(audienceSnapshotMembers.audienceSnapshotId, snapshotIds),
            eq(audienceSnapshotMembers.included, true),
          ),
        )
    : [];
  const previews = new Map<string, AudienceSummary["members"][number][]>();
  for (const row of previewRows) {
    const current = previews.get(row.snapshotId) ?? [];
    if (current.length >= 3) continue;
    current.push({
      id: row.personId,
      displayName: row.displayName,
      initials: row.displayName
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0])
        .join("")
        .toUpperCase(),
      ...(row.avatarUrl ? { avatarUrl: row.avatarUrl } : {}),
    });
    previews.set(row.snapshotId, current);
  }
  return selected.map(({ audience, version, snapshot }) =>
    visibleTo(actor, {
      id: audience.id,
      name: audience.name,
      mode: audience.mode as AudienceMode,
      status: audience.status as "active" | "archived",
      currentVersionId: audience.currentVersionId ?? undefined,
      revision: version?.revision ?? 0,
      estimatedSize: snapshot?.memberCount ?? 0,
      projectionStatus:
        (snapshot?.status as AudienceSummary["projectionStatus"] | undefined) ??
        "unavailable",
      unavailableFactKeys: snapshot?.unavailableFactKeys ?? [],
      updatedAt: audience.updatedAt.toISOString(),
      members: snapshot ? (previews.get(snapshot.id) ?? []) : [],
      ...(version?.ruleAst
        ? { ruleAst: version.ruleAst as unknown as AudienceRuleAst }
        : {}),
      usesPaymentFacts: false,
      restricted: false,
    }),
  );
}

export async function getAudience(
  actor: ApiActor,
  audienceId: string,
): Promise<AudienceSummary> {
  const all = await listAudiences(actor);
  const found = all.find((item) => item.id === audienceId);
  if (!found)
    throw new AudienceServiceError(
      "NOT_FOUND",
      "Audience not found for this organization.",
    );
  return found;
}

export async function getAudienceDetail(actor: ApiActor, audienceId: string) {
  requireAudienceDatabase(actor);
  if (actor.isDemo) {
    const summary = await getAudience(actor, audienceId);
    return {
      ...summary,
      // Hidden from roles without payments:read: never the rule itself.
      ruleAst: summary.restricted ? null : (summary.ruleAst ?? null),
      includePersonIds: [] as readonly string[],
      excludePersonIds: [] as readonly string[],
      history: [{ revision: 1, createdAt: summary.updatedAt, current: true }],
    };
  }
  const summary = await getAudience(actor, audienceId);
  if (!summary.currentVersionId)
    throw new AudienceServiceError(
      "NOT_FOUND",
      "Audience has no current revision.",
    );
  const db = getDatabase();
  const [current] = await db
    .select()
    .from(audienceVersions)
    .where(
      and(
        eq(audienceVersions.id, summary.currentVersionId),
        eq(audienceVersions.audienceId, audienceId),
      ),
    );
  if (!current)
    throw new AudienceServiceError("NOT_FOUND", "Audience revision not found.");
  const members = await db
    .select()
    .from(audienceVersionMembers)
    .where(eq(audienceVersionMembers.audienceVersionId, current.id));
  const versions = await db
    .select()
    .from(audienceVersions)
    .where(eq(audienceVersions.audienceId, audienceId))
    .orderBy(desc(audienceVersions.revision));
  if (summary.restricted) {
    // The rule reads payment facts and this actor may not see money: its
    // definition and the people in it stay on the server.
    return {
      ...summary,
      ruleAst: null,
      includePersonIds: [] as readonly string[],
      excludePersonIds: [] as readonly string[],
      history: versions.map((version) => ({
        revision: version.revision,
        createdAt: version.createdAt.toISOString(),
        current: version.id === current.id,
      })),
    };
  }
  return {
    ...summary,
    ruleAst: current.ruleAst,
    includePersonIds: members
      .filter((member) => member.disposition === "include")
      .map((member) => member.personId),
    excludePersonIds: members
      .filter((member) => member.disposition === "exclude")
      .map((member) => member.personId),
    history: versions.map((version) => ({
      revision: version.revision,
      createdAt: version.createdAt.toISOString(),
      current: version.id === current.id,
    })),
  };
}

export async function createAudience(input: {
  readonly actor: ApiActor;
  readonly name: string;
  readonly mode: AudienceMode;
  readonly ruleAst: AudienceRuleAst;
  readonly includePersonIds: readonly string[];
  readonly excludePersonIds: readonly string[];
  readonly now: Date;
}): Promise<AudienceSummary> {
  const orgId = organizationId(input.actor);
  const ruleAst = await validateAudienceDefinition(input);
  if (input.actor.isDemo) {
    return {
      ...demoAudience,
      id: crypto.randomUUID(),
      currentVersionId: crypto.randomUUID(),
      name: input.name,
      mode: input.mode,
      updatedAt: input.now.toISOString(),
      ruleAst,
      usesPaymentFacts: audienceUsesPaymentFacts(input.mode, ruleAst),
      restricted: false,
    };
  }
  const audienceId = crypto.randomUUID();
  const versionId = crypto.randomUUID();
  const snapshotId = crypto.randomUUID();
  const memberRows = [
    ...input.includePersonIds
      .filter((id) => !input.excludePersonIds.includes(id))
      .map((personId) => ({
        audienceVersionId: versionId,
        personId,
        disposition: "include" as const,
      })),
    ...input.excludePersonIds.map((personId) => ({
      audienceVersionId: versionId,
      personId,
      disposition: "exclude" as const,
    })),
  ];
  const projection = await projectAudience({
    organizationId: orgId,
    mode: input.mode,
    ruleAst,
    includePersonIds: input.includePersonIds,
    excludePersonIds: input.excludePersonIds,
  });
  const transactional = getTransactionalDatabase();
  await transactional.transaction(async (tx) => {
    await tx.insert(audiences).values({
      id: audienceId,
      organizationId: orgId,
      name: input.name.trim(),
      mode: input.mode,
      currentVersionId: null,
      createdByPersonId: input.actor.personId,
      createdAt: input.now,
      updatedAt: input.now,
    });
    await tx.insert(audienceVersions).values({
      id: versionId,
      audienceId,
      revision: 1,
      ruleVersion: ruleAst.version,
      ruleAst: ruleAst as unknown as Record<string, unknown>,
      ruleHash: stableHash(canonicalDefinition({ ...input, ruleAst })),
      createdByPersonId: input.actor.personId,
      createdAt: input.now,
    });
    await tx.insert(auditLog).values({
      organizationId: orgId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "audience.created",
      entityType: "audience",
      entityId: audienceId,
      afterHash: stableHash(canonicalDefinition({ ...input, ruleAst })),
      reason: "Created immutable audience definition.",
      createdAt: input.now,
    });
    if (memberRows.length)
      await tx.insert(audienceVersionMembers).values(memberRows);
    await tx.insert(audienceSnapshots).values({
      id: snapshotId,
      audienceVersionId: versionId,
      organizationId: orgId,
      status: projection.status,
      memberCount: projection.members.filter((member) => member.included)
        .length,
      unavailableFactKeys: projection.unavailable,
      evaluatedAt: input.now,
      createdAt: input.now,
    });
    if (projection.members.length)
      await tx.insert(audienceSnapshotMembers).values(
        projection.members.map((row) => ({
          audienceSnapshotId: snapshotId,
          personId: row.personId,
          included: row.included,
          reasonCode: row.reasonCode,
          reasons: row.reasons,
          createdAt: input.now,
        })),
      );
    await tx
      .update(audiences)
      .set({ currentVersionId: versionId, updatedAt: input.now })
      .where(eq(audiences.id, audienceId));
  });
  return {
    id: audienceId,
    name: input.name.trim(),
    mode: input.mode,
    status: "active",
    currentVersionId: versionId,
    revision: 1,
    estimatedSize: projection.members.filter((member) => member.included)
      .length,
    projectionStatus: projection.status,
    unavailableFactKeys: projection.unavailable,
    updatedAt: input.now.toISOString(),
    members: [],
    ruleAst,
    usesPaymentFacts: audienceUsesPaymentFacts(input.mode, ruleAst),
    restricted: false,
  };
}

export async function previewAudienceRule(
  actor: ApiActor,
  input: {
    readonly mode: AudienceMode;
    readonly ruleAst: AudienceRuleAst;
    readonly includePersonIds: readonly string[];
    readonly excludePersonIds: readonly string[];
  },
) {
  const canonical = await validateAudienceDefinition({
    actor,
    ...input,
  });
  if (actor.isDemo) {
    const unavailable = new Set<string>();
    const members = demoBuilderPeople.map((person) => {
      const facts = {
        personType: person.isMinor
          ? ("minor" as const)
          : person.roles.includes("parent")
            ? ("adult-guardian" as const)
            : ("player" as const),
        verifiedDependentCount: person.roles.includes("parent") ? 1 : 0,
      };
      const evaluation =
        input.mode === "static"
          ? { matches: false, unavailable: [], reasons: [] }
          : evaluateAudienceRule(canonical, facts);
      evaluation.unavailable.forEach((fact) => unavailable.add(fact));
      const included = input.excludePersonIds.includes(person.id)
        ? false
        : input.includePersonIds.includes(person.id)
          ? true
          : evaluation.matches;
      return {
        personId: person.id,
        included,
        reasonCode: input.excludePersonIds.includes(person.id)
          ? "explicit-exclude"
          : input.includePersonIds.includes(person.id)
            ? "static-include"
            : evaluation.matches
              ? "dynamic-match"
              : evaluation.unavailable.length
                ? "fact-unavailable"
                : "rule-no-match",
        reasons: evaluation.reasons,
      };
    });
    return {
      ruleHash: audienceRuleHash(canonical),
      candidateCount: demoBuilderPeople.length,
      estimatedSize: members.filter((member) => member.included).length,
      unavailableFactKeys: [...unavailable],
      members: members.filter((member) => member.included).slice(0, 10),
      exclusions: members.filter((member) => !member.included).slice(0, 10),
    };
  }
  const projection = await projectAudience({
    organizationId: organizationId(actor),
    mode: input.mode,
    ruleAst: canonical,
    includePersonIds: input.includePersonIds,
    excludePersonIds: input.excludePersonIds,
  });
  return {
    ruleHash: audienceRuleHash(canonical),
    candidateCount: projection.candidateCount,
    estimatedSize: projection.members.filter((member) => member.included)
      .length,
    unavailableFactKeys: projection.unavailable,
    members: projection.members
      .filter((member) => member.included)
      .slice(0, 10),
    exclusions: projection.members
      .filter((member) => !member.included)
      .slice(0, 10),
  };
}

export async function reviseAudience(input: {
  readonly actor: ApiActor;
  readonly audienceId: string;
  readonly ruleAst: AudienceRuleAst;
  readonly includePersonIds: readonly string[];
  readonly excludePersonIds: readonly string[];
  readonly now: Date;
}): Promise<AudienceSummary> {
  requireAudienceDatabase(input.actor);
  if (input.actor.isDemo) {
    refuseRestrictedDemo(input.actor, input.audienceId);
    return {
      ...demoAudience,
      id: input.audienceId,
      revision: 2,
      currentVersionId: crypto.randomUUID(),
      updatedAt: input.now.toISOString(),
    };
  }
  const orgId = organizationId(input.actor);
  const db = getDatabase();
  const [audience] = await db
    .select()
    .from(audiences)
    .where(
      and(
        eq(audiences.id, input.audienceId),
        eq(audiences.organizationId, orgId),
      ),
    );
  if (!audience || audience.status === "archived")
    throw new AudienceServiceError(
      "NOT_FOUND",
      "Active audience not found for this organization.",
    );
  await refuseRestricted(input.actor, audience.id, audience.mode);
  const ast = await validateAudienceDefinition({
    ...input,
    mode: audience.mode as AudienceMode,
  });
  const versionId = crypto.randomUUID();
  const snapshotId = crypto.randomUUID();
  const included = input.includePersonIds.filter(
    (id) => !input.excludePersonIds.includes(id),
  );
  const projection = await projectAudience({
    organizationId: orgId,
    mode: audience.mode as AudienceMode,
    ruleAst: ast,
    includePersonIds: input.includePersonIds,
    excludePersonIds: input.excludePersonIds,
  });
  const tx = getTransactionalDatabase();
  const revision = await tx.transaction(async (database) => {
    await database.execute(
      sql`select pg_advisory_xact_lock(hashtext(${audience.id}))`,
    );
    const versions = await database
      .select()
      .from(audienceVersions)
      .where(eq(audienceVersions.audienceId, audience.id))
      .orderBy(desc(audienceVersions.revision));
    const nextRevision = (versions[0]?.revision ?? 0) + 1;
    await database.insert(audienceVersions).values({
      id: versionId,
      audienceId: audience.id,
      revision: nextRevision,
      ruleVersion: ast.version,
      ruleAst: ast as unknown as Record<string, unknown>,
      ruleHash: stableHash(
        canonicalDefinition({
          mode: audience.mode as AudienceMode,
          ...input,
          ruleAst: ast,
        }),
      ),
      createdByPersonId: input.actor.personId,
      createdAt: input.now,
    });
    await database.insert(auditLog).values({
      organizationId: orgId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "audience.revised",
      entityType: "audience",
      entityId: audience.id,
      beforeHash: versions[0]?.ruleHash,
      afterHash: stableHash(
        canonicalDefinition({
          mode: audience.mode as AudienceMode,
          ...input,
          ruleAst: ast,
        }),
      ),
      reason: "Created immutable audience revision.",
      createdAt: input.now,
    });
    const memberships = [
      ...included.map((personId) => ({
        audienceVersionId: versionId,
        personId,
        disposition: "include" as const,
      })),
      ...input.excludePersonIds.map((personId) => ({
        audienceVersionId: versionId,
        personId,
        disposition: "exclude" as const,
      })),
    ];
    if (memberships.length)
      await database.insert(audienceVersionMembers).values(memberships);
    await database.insert(audienceSnapshots).values({
      id: snapshotId,
      audienceVersionId: versionId,
      organizationId: orgId,
      status: projection.status,
      memberCount: projection.members.filter((member) => member.included)
        .length,
      unavailableFactKeys: projection.unavailable,
      evaluatedAt: input.now,
      createdAt: input.now,
    });
    if (projection.members.length)
      await database.insert(audienceSnapshotMembers).values(
        projection.members.map((member) => ({
          audienceSnapshotId: snapshotId,
          personId: member.personId,
          included: member.included,
          reasonCode: member.reasonCode,
          reasons: member.reasons,
          createdAt: input.now,
        })),
      );
    await database
      .update(audiences)
      .set({ currentVersionId: versionId, updatedAt: input.now })
      .where(eq(audiences.id, audience.id));
    return nextRevision;
  });
  return {
    id: audience.id,
    name: audience.name,
    mode: audience.mode as AudienceMode,
    status: "active",
    currentVersionId: versionId,
    revision,
    estimatedSize: projection.members.filter((member) => member.included)
      .length,
    projectionStatus: projection.status,
    unavailableFactKeys: projection.unavailable,
    updatedAt: input.now.toISOString(),
    members: [],
    ruleAst: ast,
    usesPaymentFacts: audienceUsesPaymentFacts(
      audience.mode as AudienceMode,
      ast,
    ),
    restricted: false,
  };
}

/**
 * An audience whose current rule reads payment facts can be changed or
 * archived only by someone who may see it (`payments:read`).
 */
async function refuseRestricted(
  actor: ApiActor,
  audienceId: string,
  mode: string,
): Promise<void> {
  if (mode === "static" || canSeeClubMoney(actor)) return;
  const [current] = await getDatabase()
    .select({ ruleAst: audienceVersions.ruleAst })
    .from(audiences)
    .innerJoin(
      audienceVersions,
      eq(audienceVersions.id, audiences.currentVersionId),
    )
    .where(eq(audiences.id, audienceId))
    .limit(1);
  if (audienceRestrictedFor(actor, mode as AudienceMode, current?.ruleAst))
    throw new AudienceServiceError(
      "FORBIDDEN",
      "This audience uses payment information. Only people who can see club money can change it.",
    );
}

function refuseRestrictedDemo(actor: ApiActor, audienceId: string): void {
  if (audienceId === demoPaymentAudience.id && !canSeeClubMoney(actor))
    throw new AudienceServiceError(
      "FORBIDDEN",
      "This audience uses payment information. Only people who can see club money can change it.",
    );
}

export async function archiveAudience(
  actor: ApiActor,
  audienceId: string,
  now: Date,
): Promise<AudienceSummary> {
  requireAudienceDatabase(actor);
  if (actor.isDemo) {
    refuseRestrictedDemo(actor, audienceId);
    return {
      ...demoAudience,
      id: audienceId,
      status: "archived",
      updatedAt: now.toISOString(),
    };
  }
  const orgId = organizationId(actor);
  const [existing] = await getDatabase()
    .select({ id: audiences.id, mode: audiences.mode })
    .from(audiences)
    .where(
      and(eq(audiences.id, audienceId), eq(audiences.organizationId, orgId)),
    )
    .limit(1);
  if (existing) await refuseRestricted(actor, existing.id, existing.mode);
  const tx = getTransactionalDatabase();
  const audience = await tx.transaction(async (database) => {
    const result = await database
      .update(audiences)
      .set({ status: "archived", archivedAt: now, updatedAt: now })
      .where(
        and(eq(audiences.id, audienceId), eq(audiences.organizationId, orgId)),
      )
      .returning();
    const current = result[0];
    if (current)
      await database.insert(auditLog).values({
        organizationId: orgId,
        actorPersonId: actor.personId,
        actorType: "person",
        action: "audience.archived",
        entityType: "audience",
        entityId: audienceId,
        reason: "Archived audience without deleting revisions.",
        createdAt: now,
      });
    return current;
  });
  if (!audience)
    throw new AudienceServiceError(
      "NOT_FOUND",
      "Audience not found for this organization.",
    );
  return {
    id: audience.id,
    name: audience.name,
    mode: audience.mode as AudienceMode,
    status: "archived",
    currentVersionId: audience.currentVersionId ?? undefined,
    revision: 0,
    estimatedSize: 0,
    projectionStatus: "unavailable",
    unavailableFactKeys: [],
    updatedAt: now.toISOString(),
    members: [],
    usesPaymentFacts: false,
    restricted: false,
  };
}

/**
 * Who an audience includes right now, for a campaign's Send review
 * (H-MARKETING). Evaluated fresh from the current revision, never from a
 * caller's list. Refuses an archived audience and, for an actor without
 * `payments:read`, an audience on payment facts (its members would reveal
 * who spends more).
 */
export async function resolveAudienceMembers(
  actor: ApiActor,
  audienceId: string,
): Promise<{
  readonly audience: {
    readonly id: string;
    readonly name: string;
    readonly revision: number;
    readonly versionId?: string;
  };
  readonly personIds: readonly string[];
  readonly projectionStatus: "complete" | "partial";
}> {
  requireAudienceDatabase(actor);
  if (actor.isDemo) {
    const summary = await getAudience(actor, audienceId);
    if (summary.restricted)
      throw new AudienceServiceError(
        "FORBIDDEN",
        "This audience uses payment information. Only people who can see club money can message it.",
      );
    const ruleAst = summary.ruleAst ?? demoRuleAst;
    const personIds = summary.usesPaymentFacts
      ? []
      : demoBuilderPeople
          .filter(
            (person) =>
              evaluateAudienceRule(ruleAst, {
                personType: person.isMinor
                  ? "minor"
                  : person.roles.includes("parent")
                    ? "adult-guardian"
                    : "player",
                verifiedDependentCount: person.roles.includes("parent") ? 1 : 0,
              }).matches,
          )
          .map((person) => person.id);
    return {
      audience: {
        id: summary.id,
        name: summary.name,
        revision: summary.revision,
        ...(summary.currentVersionId
          ? { versionId: summary.currentVersionId }
          : {}),
      },
      personIds,
      projectionStatus: summary.usesPaymentFacts ? "partial" : "complete",
    };
  }
  const orgId = organizationId(actor);
  const db = getDatabase();
  const [row] = await db
    .select({ audience: audiences, version: audienceVersions })
    .from(audiences)
    .innerJoin(
      audienceVersions,
      eq(audienceVersions.id, audiences.currentVersionId),
    )
    .where(
      and(eq(audiences.id, audienceId), eq(audiences.organizationId, orgId)),
    )
    .limit(1);
  if (!row || row.audience.status !== "active")
    throw new AudienceServiceError(
      "NOT_FOUND",
      "Active audience not found for this organization.",
    );
  const mode = row.audience.mode as AudienceMode;
  if (audienceRestrictedFor(actor, mode, row.version.ruleAst))
    throw new AudienceServiceError(
      "FORBIDDEN",
      "This audience uses payment information. Only people who can see club money can message it.",
    );
  const members = await db
    .select()
    .from(audienceVersionMembers)
    .where(eq(audienceVersionMembers.audienceVersionId, row.version.id));
  const projection = await projectAudience({
    organizationId: orgId,
    mode,
    ruleAst: canonicalizeAudienceRuleAst(
      row.version.ruleAst as unknown as AudienceRuleAst,
    ),
    includePersonIds: members
      .filter((member) => member.disposition === "include")
      .map((member) => member.personId),
    excludePersonIds: members
      .filter((member) => member.disposition === "exclude")
      .map((member) => member.personId),
  });
  return {
    audience: {
      id: row.audience.id,
      name: row.audience.name,
      revision: row.version.revision,
      versionId: row.version.id,
    },
    personIds: projection.members
      .filter((member) => member.included)
      .map((member) => member.personId),
    projectionStatus: projection.status,
  };
}
