/**
 * Pro results automation: from an imported FIVB / AVP / BVBInfo result to a
 * canonical match in player histories and ratings, without a person when the
 * evidence is overwhelming, and with a calm review desk when it is not.
 *
 *   1. resolveProIdentities  scores open source rows on name, country, birth
 *      date, partners and seat evidence; links the overwhelming ones to
 *      unclaimed profiles (never a claimed account) and stores the evidence.
 *   2. refreshMatchMappingStates  re-reads links into each match's seats.
 *   3. autoApproveProMatches  admits ready matches that pass every rule in
 *      ./pro-auto-approve.ts, logs each with its evidence, and replays
 *      ratings once.
 *
 * Both automatic steps sit behind kill switches (sandData.autoLink,
 * sandData.autoApprove). Every person-facing action checks Super Admin here
 * as well as in the router.
 */
import {
  auditLog,
  externalPlayerProfiles,
  getDatabase,
  getTransactionalDatabase,
  importedMatches,
  importLinks,
  importSources,
  matches,
  people,
  playerPublicProfiles,
  ratingEvents,
  teamMembers,
  teams,
} from "@duna/db";
import { performanceEvidenceFromSetScores } from "@duna/rating";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  sql,
} from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { stableHash } from "../canonical";
import type { ApiActor } from "../context";
import { isFeatureEnabled } from "../feature-flag-evaluator";
import { rebuildDunaRatingProjection } from "../match-service";
import {
  loadRatedResults,
  resultKey as ratedResultKey,
  sameOccasion,
  type ResultCandidate,
} from "../services/duna-rating/duplicates";
import {
  comparablePersonName,
  normalizePersonName,
  safeExternalHandle,
  scoreKey,
} from "./normalize";
import {
  AUTO_APPROVAL_HOLD_PREFIX,
  AUTO_APPROVE_RUN_CAP,
  AUTO_APPROVE_SOURCES,
  autoApprovalReason,
  autoApprovalVerdict,
  blockerLabels,
  resultKey,
  undoBlockers,
  type AutoApprovalBlocker,
  type AutoApprovalEvidence,
  type SeatLink,
} from "./pro-auto-approve";
import {
  decideIdentity,
  identityEvidenceRecord,
  partnerCounts,
  rankIdentityCandidates,
  seatEvidence,
  type IdentityCandidate,
  type SeatMatch,
} from "./pro-identity";
import {
  linkExternalPlayer,
  refreshMatchMappingStates,
  SandDataServiceError,
} from "./service";

/** Sources whose open player rows Duna tries to resolve. */
export const PRO_IDENTITY_SOURCES = [
  "volleyball-world",
  "fivb-12ndr",
  "avp-tournaments",
  "avp-league",
  "bvbinfo",
] as const;

/** Most open source rows one run evaluates. */
export const IDENTITY_RUN_CAP = 2_000;
/** Bulk accept never links more than this at once. */
export const BULK_ACCEPT_CAP = 100;
/** Bulk accept never goes below this score. */
export const BULK_ACCEPT_FLOOR_BPS = 8_000;

const OPEN_STATES = ["needs-mapping", "ready"] as const;

function requireDatabase(): void {
  if (!process.env.DATABASE_URL) {
    throw new SandDataServiceError(
      "DATABASE_REQUIRED",
      "Sand data operations require the connected Duna database.",
    );
  }
}

function requireSuperAdmin(actor: ApiActor | undefined): ApiActor {
  if (!actor?.roles.includes("super-admin")) {
    throw new SandDataServiceError(
      "SUPER_ADMIN_REQUIRED",
      "Only a Duna super administrator can review pro results.",
    );
  }
  return actor;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

const uuidPattern =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

function seatKey(sourceId: string, externalPersonId: string): string {
  return `${sourceId}\u0000${externalPersonId}`;
}

async function sourceMap() {
  const rows = await getDatabase()
    .select({ id: importSources.id, slug: importSources.slug })
    .from(importSources);
  return {
    slugById: new Map(rows.map((row) => [row.id, row.slug] as const)),
    idBySlug: new Map(rows.map((row) => [row.slug, row.id] as const)),
  };
}

/* ------------------------------------------------------------------ */
/* 1. Identity evidence                                                */
/* ------------------------------------------------------------------ */

export interface IdentityRunResult {
  readonly evaluated: number;
  readonly linked: number;
  readonly suggested: number;
  readonly unresolved: number;
  readonly sourceIdsLinked: readonly string[];
}

/** Rejections a person made, from the audit log (they survive re-imports). */
async function rejectedCandidates(
  profileIds: readonly string[],
): Promise<Map<string, Set<string>>> {
  const result = new Map<string, Set<string>>();
  for (let offset = 0; offset < profileIds.length; offset += 500) {
    const rows = await getDatabase()
      .select({ entityId: auditLog.entityId, reason: auditLog.reason })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.entityType, "external-player-profile"),
          inArray(auditLog.entityId, profileIds.slice(offset, offset + 500)),
          eq(auditLog.action, "sand-data.player.suggestion-rejected"),
        ),
      );
    for (const row of rows) {
      const personId = row.reason.match(uuidPattern)?.[0];
      if (!personId) continue;
      const set = result.get(row.entityId) ?? new Set<string>();
      set.add(personId.toLowerCase());
      result.set(row.entityId, set);
    }
  }
  return result;
}

/**
 * A source player with no Duna candidate at all gets a new unclaimed
 * professional profile, as the importer does: a professional source, a full
 * name, and a real source id (never a made-up roster seat, whose short
 * official names would mint duplicates of real players).
 */
export function shouldCreateProfessionalProfile(input: {
  readonly source: string;
  readonly externalPersonId: string;
  readonly displayName: string;
  readonly isProfessional: boolean;
}): boolean {
  return (
    ["fivb-12ndr", "avp-tournaments", "avp-league", "bvbinfo"].includes(
      input.source,
    ) &&
    input.isProfessional &&
    !isSyntheticSeatId(input.externalPersonId) &&
    comparablePersonName(input.displayName).split(" ").length >= 2
  );
}

/** Seat ids the importer made up for an official roster name. */
export function isSyntheticSeatId(externalPersonId: string): boolean {
  return externalPersonId.startsWith("volleyball-world-team-");
}

/**
 * Some sources list a player only inside a match (an official roster name,
 * a draw without a player page), so no source player row exists to resolve.
 * Record one, unresolved, for every unlinked seat of an open match.
 */
async function recordSeatOnlyPlayers(input: {
  readonly sourceIds: readonly string[];
  readonly now: Date;
}): Promise<number> {
  const database = getDatabase();
  const [open, known] = await Promise.all([
    database
      .select({
        sourceId: importedMatches.sourceId,
        participants: importedMatches.participants,
      })
      .from(importedMatches)
      .where(
        and(
          inArray(importedMatches.sourceId, [...input.sourceIds]),
          inArray(importedMatches.importState, ["needs-mapping", "staged"]),
        ),
      ),
    database
      .select({
        sourceId: externalPlayerProfiles.sourceId,
        externalPersonId: externalPlayerProfiles.externalPersonId,
      })
      .from(externalPlayerProfiles)
      .where(inArray(externalPlayerProfiles.sourceId, [...input.sourceIds])),
  ]);
  const seen = new Set(
    known.map((row) => seatKey(row.sourceId, row.externalPersonId)),
  );
  const missing: (typeof externalPlayerProfiles.$inferInsert)[] = [];
  for (const row of open) {
    for (const participant of row.participants) {
      const key = seatKey(row.sourceId, participant.externalPersonId);
      if (participant.personId || seen.has(key) || !participant.name.trim()) {
        continue;
      }
      seen.add(key);
      missing.push({
        sourceId: row.sourceId,
        externalPersonId: participant.externalPersonId,
        displayName: participant.name,
        normalizedName: normalizePersonName(participant.name),
        mappingState: "unresolved",
        mappingEvidence: { method: "seat-only-source-player" },
        isProfessional: true,
        rawProfile: { seatOnly: true },
        lastSeenAt: input.now,
        createdAt: input.now,
        updatedAt: input.now,
      });
    }
  }
  for (let offset = 0; offset < missing.length; offset += 250) {
    await database
      .insert(externalPlayerProfiles)
      .values(missing.slice(offset, offset + 250))
      .onConflictDoNothing();
  }
  return missing.length;
}

export async function resolveProIdentities(input: {
  readonly sourceSlugs?: readonly string[];
  readonly profileIds?: readonly string[];
  readonly autoLink: boolean;
  readonly now: Date;
  readonly limit?: number;
}): Promise<IdentityRunResult> {
  requireDatabase();
  const database = getDatabase();
  const { slugById, idBySlug } = await sourceMap();
  const slugs = (input.sourceSlugs ?? PRO_IDENTITY_SOURCES).filter((slug) =>
    (PRO_IDENTITY_SOURCES as readonly string[]).includes(slug),
  );
  const sourceIds = slugs.flatMap((slug) => {
    const id = idBySlug.get(slug);
    return id ? [id] : [];
  });
  const empty = {
    evaluated: 0,
    linked: 0,
    suggested: 0,
    unresolved: 0,
    sourceIdsLinked: [],
  };
  if (sourceIds.length === 0) return empty;
  const limit = Math.min(
    IDENTITY_RUN_CAP,
    Math.max(1, Math.floor(input.limit ?? IDENTITY_RUN_CAP)),
  );
  if (!input.profileIds?.length) {
    await recordSeatOnlyPlayers({ sourceIds, now: input.now });
  }
  const subjects = await database
    .select({
      id: externalPlayerProfiles.id,
      sourceId: externalPlayerProfiles.sourceId,
      externalPersonId: externalPlayerProfiles.externalPersonId,
      displayName: externalPlayerProfiles.displayName,
      countryCode: externalPlayerProfiles.countryCode,
      birthDate: externalPlayerProfiles.birthDate,
      isProfessional: externalPlayerProfiles.isProfessional,
      mappingState: externalPlayerProfiles.mappingState,
      mappingScoreBps: externalPlayerProfiles.mappingScoreBps,
      mappingEvidence: externalPlayerProfiles.mappingEvidence,
    })
    .from(externalPlayerProfiles)
    .where(
      and(
        inArray(externalPlayerProfiles.sourceId, sourceIds),
        inArray(externalPlayerProfiles.mappingState, [
          "unresolved",
          "suggested",
        ]),
        ...(input.profileIds?.length
          ? [inArray(externalPlayerProfiles.id, [...input.profileIds])]
          : []),
      ),
    )
    .orderBy(asc(externalPlayerProfiles.updatedAt))
    .limit(limit);
  if (subjects.length === 0) return empty;

  const [personRows, linkedProfiles, publicCountries, matchRows, rejected] =
    await Promise.all([
      database
        .select({
          id: people.id,
          displayName: people.displayName,
          handle: people.handle,
          profileClaimStatus: people.profileClaimStatus,
          isProfessional: people.isProfessional,
          isMinor: people.isMinor,
          genderCategory: people.genderCategory,
          birthDate: people.birthDate,
        })
        .from(people)
        .where(ne(people.status, "deleted")),
      database
        .select({
          personId: externalPlayerProfiles.personId,
          sourceId: externalPlayerProfiles.sourceId,
          countryCode: externalPlayerProfiles.countryCode,
          birthDate: externalPlayerProfiles.birthDate,
        })
        .from(externalPlayerProfiles)
        .where(
          and(
            eq(externalPlayerProfiles.mappingState, "linked"),
            isNotNull(externalPlayerProfiles.personId),
          ),
        ),
      database
        .select({
          personId: playerPublicProfiles.personId,
          countryCode: playerPublicProfiles.countryCode,
        })
        .from(playerPublicProfiles)
        .where(isNotNull(playerPublicProfiles.countryCode)),
      database
        .select({
          id: importedMatches.id,
          sourceId: importedMatches.sourceId,
          playedAt: importedMatches.playedAt,
          sets: importedMatches.sets,
          participants: importedMatches.participants,
          crossSourceFingerprint: importedMatches.crossSourceFingerprint,
          genderCategory: importedMatches.genderCategory,
        })
        .from(importedMatches)
        .where(
          inArray(importedMatches.importState, [
            "staged",
            "needs-mapping",
            "ready",
            "approved",
            "duplicate",
          ]),
        ),
      rejectedCandidates(subjects.map((subject) => subject.id)),
    ]);

  // Candidate facts.
  const countriesByPerson = new Map<string, Set<string>>();
  const sourcesByPerson = new Map<string, string[]>();
  const birthByPerson = new Map<string, string>();
  for (const linked of linkedProfiles) {
    if (!linked.personId) continue;
    const slug = slugById.get(linked.sourceId);
    if (slug) {
      const list = sourcesByPerson.get(linked.personId) ?? [];
      list.push(slug);
      sourcesByPerson.set(linked.personId, list);
    }
    if (linked.countryCode) {
      const set = countriesByPerson.get(linked.personId) ?? new Set<string>();
      set.add(linked.countryCode.toUpperCase());
      countriesByPerson.set(linked.personId, set);
    }
    if (linked.birthDate && !birthByPerson.has(linked.personId)) {
      birthByPerson.set(linked.personId, linked.birthDate);
    }
  }
  for (const row of publicCountries) {
    if (!row.countryCode) continue;
    const set = countriesByPerson.get(row.personId) ?? new Set<string>();
    set.add(row.countryCode.toUpperCase());
    countriesByPerson.set(row.personId, set);
  }

  // Match history: partners by person, partners and matches by source seat.
  const subjectMatches = new Map<string, SeatMatch[]>();
  const subjectGender = new Map<string, Map<string, number>>();
  const byDayAndScore = new Map<string, SeatMatch[]>();
  for (const row of matchRows) {
    if (!row.playedAt || row.participants.length !== 4) continue;
    const slug = slugById.get(row.sourceId) ?? "";
    const seat: SeatMatch = {
      id: row.id,
      sourceSlug: slug,
      playedOn: row.playedAt.toISOString().slice(0, 10),
      scoreKey: scoreKey(row.sets),
      crossSourceFingerprint: row.crossSourceFingerprint,
      participants: row.participants.map((participant) => ({
        externalPersonId: participant.externalPersonId,
        name: participant.name,
        fingerprintName: normalizePersonName(participant.name),
        side: participant.side,
        personId: participant.personId,
      })),
    };
    const dayKey = `${seat.playedOn}|${seat.scoreKey}`;
    const list = byDayAndScore.get(dayKey) ?? [];
    list.push(seat);
    byDayAndScore.set(dayKey, list);
    for (const participant of row.participants) {
      const key = seatKey(row.sourceId, participant.externalPersonId);
      const own = subjectMatches.get(key) ?? [];
      own.push(seat);
      subjectMatches.set(key, own);
      if (row.genderCategory === "men" || row.genderCategory === "women") {
        const genders = subjectGender.get(key) ?? new Map<string, number>();
        genders.set(
          row.genderCategory,
          (genders.get(row.genderCategory) ?? 0) + 1,
        );
        subjectGender.set(key, genders);
      }
    }
  }
  const partnersByPerson = partnerCounts(
    matchRows.map((row) => ({
      participants: row.participants.map((participant) => ({
        side: participant.side,
        key: participant.personId,
        personId: participant.personId,
      })),
    })),
  );
  const partnersBySeat = partnerCounts(
    matchRows.map((row) => ({
      participants: row.participants.map((participant) => ({
        side: participant.side,
        key: seatKey(row.sourceId, participant.externalPersonId),
        personId: participant.personId,
      })),
    })),
  );

  const candidates = new Map<string, IdentityCandidate>();
  const bySurname = new Map<string, IdentityCandidate[]>();
  for (const person of personRows) {
    const candidate: IdentityCandidate = {
      personId: person.id,
      displayName: person.displayName,
      handle: person.handle,
      profileClaimStatus: person.profileClaimStatus,
      isProfessional: person.isProfessional,
      isMinor: person.isMinor,
      genderCategory: person.genderCategory,
      birthDate: person.birthDate ?? birthByPerson.get(person.id),
      countryCodes: [...(countriesByPerson.get(person.id) ?? [])],
      linkedSources: sourcesByPerson.get(person.id) ?? [],
      partnerPersonIds: partnersByPerson.get(person.id) ?? new Map(),
    };
    candidates.set(person.id, candidate);
    const surname = comparablePersonName(person.displayName).split(" ").at(-1);
    if (!surname) continue;
    const list = bySurname.get(surname) ?? [];
    list.push(candidate);
    bySurname.set(surname, list);
  }

  let linked = 0;
  let suggested = 0;
  let unresolved = 0;
  const sourceIdsLinked = new Set<string>();
  const statements: BatchItem<"pg">[] = [];
  const creations: {
    readonly subject: (typeof subjects)[number];
    readonly slug: string;
    readonly handle: string;
    readonly genderCategory?: string;
  }[] = [];
  for (const subject of subjects) {
    const slug = slugById.get(subject.sourceId) ?? "";
    const key = seatKey(subject.sourceId, subject.externalPersonId);
    const own = subjectMatches.get(key) ?? [];
    const genders = [
      ...(subjectGender.get(key) ?? new Map<string, number>()).entries(),
    ].sort((left, right) => right[1] - left[1]);
    const identitySubject = {
      sourceSlug: slug,
      externalPersonId: subject.externalPersonId,
      displayName: subject.displayName,
      isProfessional: subject.isProfessional,
      countryCode: subject.countryCode,
      birthDate: subject.birthDate,
      genderCategory: genders.length === 1 ? genders[0]![0] : undefined,
      partnerPersonIds: partnersBySeat.get(key) ?? new Map<string, number>(),
      seatPersonIds: seatEvidence({
        subjectExternalPersonId: subject.externalPersonId,
        subjectMatches: own,
        matchesByDayAndScore: byDayAndScore,
      }),
      rejectedPersonIds: rejected.get(subject.id),
      syntheticId: isSyntheticSeatId(subject.externalPersonId),
    };
    const tokens = comparablePersonName(subject.displayName)
      .split(" ")
      .filter(Boolean);
    const pool = new Map<string, IdentityCandidate>();
    for (const candidate of bySurname.get(tokens.at(-1) ?? "") ?? []) {
      pool.set(candidate.personId, candidate);
    }
    if (tokens.length === 2) {
      for (const candidate of bySurname.get(tokens[0]!) ?? []) {
        pool.set(candidate.personId, candidate);
      }
    }
    for (const personId of identitySubject.seatPersonIds.keys()) {
      const candidate = candidates.get(personId);
      if (candidate) pool.set(personId, candidate);
    }
    const ranked = rankIdentityCandidates(identitySubject, [...pool.values()]);
    if (
      input.autoLink &&
      ranked.length === 0 &&
      shouldCreateProfessionalProfile({
        source: slug,
        externalPersonId: subject.externalPersonId,
        displayName: subject.displayName,
        isProfessional: subject.isProfessional,
      })
    ) {
      // Nothing on Duna resembles this player: as at import, a new
      // unclaimed professional profile holds their results until claimed.
      creations.push({
        subject,
        slug,
        handle: safeExternalHandle(slug, subject.externalPersonId),
        genderCategory: identitySubject.genderCategory,
      });
      continue;
    }
    let decision = decideIdentity(identitySubject, ranked);
    if (decision.action === "link" && !input.autoLink) {
      decision = {
        action: "suggest",
        best: decision.best,
        runnerUp: decision.runnerUp,
        heldBecause: "auto-link-switched-off",
      };
    }
    const evidence: Record<string, unknown> = {
      ...identityEvidenceRecord(decision, input.now),
      ...(identitySubject.rejectedPersonIds?.size
        ? { rejectedPersonIds: [...identitySubject.rejectedPersonIds] }
        : {}),
    };
    const nextState =
      decision.action === "link"
        ? "linked"
        : decision.action === "suggest"
          ? "suggested"
          : "unresolved";
    const nextCandidate =
      decision.action === "none" ? undefined : decision.best.personId;
    const nextScore =
      decision.action === "none" ? undefined : decision.best.scoreBps;
    if (decision.action === "link") {
      linked += 1;
      sourceIdsLinked.add(subject.sourceId);
    } else if (decision.action === "suggest") suggested += 1;
    else unresolved += 1;
    const previous = record(subject.mappingEvidence);
    const unchanged =
      subject.mappingState === nextState &&
      text(previous.candidatePersonId) === nextCandidate &&
      (subject.mappingScoreBps ?? undefined) === nextScore &&
      text(previous.method) === text(evidence.method);
    if (unchanged) continue;
    statements.push(
      ...buildIdentityWrites({
        subject,
        state: nextState,
        personId: decision.action === "link" ? nextCandidate : undefined,
        scoreBps: nextScore,
        evidence,
        auditReason:
          decision.action === "link"
            ? `Linked automatically to ${decision.best.displayName} (${decision.best.scoreBps} bps, ${decision.rule}): name ${decision.best.nameRule}, ${decision.best.seatMatches} seat match(es) in other sources, ${decision.best.sharedPartnerMatches} shared-partner match(es), country ${decision.best.country}, birth date ${decision.best.birthDate}. Candidate ${decision.best.personId} was unclaimed.`
            : undefined,
        now: input.now,
      }),
    );
  }
  // A handle already taken (by any person, deleted ones included) means a
  // profile for this source id existed once: leave the row for a person.
  const takenHandles = new Set<string>();
  for (let offset = 0; offset < creations.length; offset += 500) {
    const rows = await database
      .select({ handle: people.handle })
      .from(people)
      .where(
        inArray(
          people.handle,
          creations.slice(offset, offset + 500).map((entry) => entry.handle),
        ),
      );
    for (const row of rows) takenHandles.add(row.handle);
  }
  for (const creation of creations) {
    if (takenHandles.has(creation.handle)) {
      unresolved += 1;
      continue;
    }
    takenHandles.add(creation.handle);
    const personId = crypto.randomUUID();
    statements.push(
      database.insert(people).values({
        id: personId,
        displayName: creation.subject.displayName,
        handle: creation.handle,
        profileClaimStatus: "unclaimed",
        isProfessional: true,
        professionalDefinition: `Imported verified professional competition identity from ${creation.slug}.`,
        genderCategory: creation.genderCategory,
        birthDate: creation.subject.birthDate,
        profileVisibility: "public",
        ageBand: "unknown",
        isMinor: false,
        status: "active",
        createdAt: input.now,
        updatedAt: input.now,
      }),
      ...buildIdentityWrites({
        subject: creation.subject,
        state: "linked",
        personId,
        scoreBps: 10_000,
        evidence: {
          method: "created-unclaimed-source-profile",
          evaluatedAt: input.now.toISOString(),
        },
        now: input.now,
      }),
    );
    linked += 1;
    sourceIdsLinked.add(creation.subject.sourceId);
  }
  for (let offset = 0; offset < statements.length; offset += 60) {
    const [first, ...rest] = statements.slice(offset, offset + 60);
    if (first) await database.batch([first, ...rest]);
  }
  return {
    evaluated: subjects.length,
    linked,
    suggested,
    unresolved,
    sourceIdsLinked: [...sourceIdsLinked],
  };
}

function buildIdentityWrites(input: {
  readonly subject: {
    readonly id: string;
    readonly sourceId: string;
    readonly externalPersonId: string;
  };
  readonly state: "linked" | "suggested" | "unresolved";
  readonly personId?: string;
  readonly scoreBps?: number;
  readonly evidence: Record<string, unknown>;
  readonly auditReason?: string;
  readonly now: Date;
}): BatchItem<"pg">[] {
  const database = getDatabase();
  const statements: BatchItem<"pg">[] = [
    database
      .update(externalPlayerProfiles)
      .set({
        personId: input.personId ?? null,
        mappingState: input.state,
        mappingScoreBps: input.scoreBps ?? null,
        mappingEvidence: input.evidence,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(externalPlayerProfiles.id, input.subject.id),
          inArray(externalPlayerProfiles.mappingState, [
            "unresolved",
            "suggested",
          ]),
        ),
      ),
    database
      .insert(importLinks)
      .values({
        sourceId: input.subject.sourceId,
        externalPersonId: input.subject.externalPersonId,
        personId: input.personId,
        resolutionScoreBps: input.scoreBps,
        resolutionState: input.state,
        evidence: input.evidence,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .onConflictDoUpdate({
        target: [importLinks.sourceId, importLinks.externalPersonId],
        set: {
          personId: input.personId ?? null,
          resolutionScoreBps: input.scoreBps ?? null,
          resolutionState: input.state,
          evidence: input.evidence,
          updatedAt: input.now,
        },
        // A person's link is never overwritten by a machine decision.
        setWhere: ne(importLinks.resolutionState, "linked"),
      }),
  ];
  if (input.auditReason) {
    statements.push(
      database.insert(auditLog).values({
        actorType: "system",
        action: "sand-data.player.auto-linked",
        entityType: "external-player-profile",
        entityId: input.subject.id,
        afterHash: stableHash({
          personId: input.personId,
          evidence: input.evidence,
        }),
        reason: input.auditReason,
        createdAt: input.now,
      }),
    );
  }
  return statements;
}

/* ------------------------------------------------------------------ */
/* 2. Automatic approval                                              */
/* ------------------------------------------------------------------ */

export interface AutoApproveResult {
  readonly considered: number;
  readonly approved: number;
  readonly approvedIds: readonly string[];
  readonly held: Readonly<Partial<Record<AutoApprovalBlocker, number>>>;
  readonly ratingsReplayed: boolean;
}

async function linkLookup(sourceIds: readonly string[]) {
  const rows = sourceIds.length
    ? await getDatabase()
        .select({
          sourceId: importLinks.sourceId,
          externalPersonId: importLinks.externalPersonId,
          personId: importLinks.personId,
          evidence: importLinks.evidence,
        })
        .from(importLinks)
        .where(
          and(
            inArray(importLinks.sourceId, [...sourceIds]),
            eq(importLinks.resolutionState, "linked"),
            isNotNull(importLinks.personId),
          ),
        )
    : [];
  const links = new Map<string, SeatLink>();
  for (const row of rows) {
    if (!row.personId) continue;
    links.set(seatKey(row.sourceId, row.externalPersonId), {
      personId: row.personId,
      origin:
        text(record(row.evidence).method) === "administrator-link"
          ? "human"
          : "automatic",
    });
  }
  return links;
}

async function admittedResultKeys(): Promise<Set<string>> {
  const rows = await getDatabase()
    .select({
      playedAt: importedMatches.playedAt,
      participants: importedMatches.participants,
      sets: importedMatches.sets,
    })
    .from(importedMatches)
    .where(
      and(
        eq(importedMatches.importState, "approved"),
        isNotNull(importedMatches.canonicalMatchId),
      ),
    );
  const keys = new Set<string>();
  for (const row of rows) {
    if (!row.playedAt) continue;
    keys.add(
      resultKey({
        playedOn: row.playedAt.toISOString().slice(0, 10),
        sideA: row.participants.flatMap((participant) =>
          participant.side === "A" && participant.personId
            ? [participant.personId]
            : [],
        ),
        sideB: row.participants.flatMap((participant) =>
          participant.side === "B" && participant.personId
            ? [participant.personId]
            : [],
        ),
        sets: row.sets,
      }),
    );
  }
  return keys;
}

export async function autoApproveProMatches(input: {
  readonly sourceSlugs?: readonly string[];
  readonly importedMatchIds?: readonly string[];
  readonly actor?: ApiActor;
  readonly requestId?: string;
  readonly now: Date;
  readonly limit?: number;
}): Promise<AutoApproveResult> {
  requireDatabase();
  const database = getDatabase();
  const { slugById, idBySlug } = await sourceMap();
  const slugs = (input.sourceSlugs ?? AUTO_APPROVE_SOURCES).filter((slug) =>
    (AUTO_APPROVE_SOURCES as readonly string[]).includes(slug),
  );
  const sourceIds = slugs.flatMap((slug) => {
    const id = idBySlug.get(slug);
    return id ? [id] : [];
  });
  const none: AutoApproveResult = {
    considered: 0,
    approved: 0,
    approvedIds: [],
    held: {},
    ratingsReplayed: false,
  };
  if (sourceIds.length === 0) return none;
  const limit = Math.min(
    AUTO_APPROVE_RUN_CAP,
    Math.max(1, Math.floor(input.limit ?? AUTO_APPROVE_RUN_CAP)),
  );
  const ready = await database
    .select({
      id: importedMatches.id,
      sourceId: importedMatches.sourceId,
      sourceUrl: importedMatches.sourceUrl,
      importState: importedMatches.importState,
      exclusionReason: importedMatches.exclusionReason,
      possibleDuplicateOfId: importedMatches.possibleDuplicateOfId,
      playedAt: importedMatches.playedAt,
      sets: importedMatches.sets,
      winnerSide: importedMatches.winnerSide,
      participants: importedMatches.participants,
    })
    .from(importedMatches)
    .where(
      and(
        inArray(importedMatches.sourceId, sourceIds),
        eq(importedMatches.importState, "ready"),
        ...(input.importedMatchIds?.length
          ? [inArray(importedMatches.id, [...input.importedMatchIds])]
          : []),
      ),
    )
    .orderBy(asc(importedMatches.playedAt), asc(importedMatches.id));
  if (ready.length === 0) return none;
  const [links, admitted, rated] = await Promise.all([
    linkLookup(sourceIds),
    admittedResultKeys(),
    loadRatedResults(),
  ]);
  // Every rated result, from any path, so the same match is rated once
  // (the guard approveReadyImportedMatches uses: same four players and
  // sets, within three days or the same bare year).
  const known: ResultCandidate[] = [...rated];
  const held: Partial<Record<AutoApprovalBlocker, number>> = {};
  const approvals: {
    readonly row: (typeof ready)[number];
    readonly evidence: AutoApprovalEvidence;
  }[] = [];
  for (const row of ready) {
    if (approvals.length >= limit) break;
    const verdict = autoApprovalVerdict(
      {
        id: row.id,
        sourceSlug: slugById.get(row.sourceId) ?? "",
        importState: row.importState,
        exclusionReason: row.exclusionReason,
        possibleDuplicateOfId: row.possibleDuplicateOfId,
        playedAt: row.playedAt,
        sets: row.sets,
        winnerSide: row.winnerSide,
        participants: row.participants,
      },
      {
        now: input.now,
        linkFor: (externalPersonId) =>
          links.get(seatKey(row.sourceId, externalPersonId)),
        admittedResultKeys: admitted,
      },
    );
    if (!verdict.approve) {
      for (const blocker of verdict.blockers) {
        held[blocker] = (held[blocker] ?? 0) + 1;
      }
      continue;
    }
    const candidate = {
      teamA: verdict.evidence.seats
        .filter((seat) => seat.side === "A")
        .map((seat) => seat.personId),
      teamB: verdict.evidence.seats
        .filter((seat) => seat.side === "B")
        .map((seat) => seat.personId),
      sets: row.sets,
    };
    const key = ratedResultKey(candidate);
    if (
      row.playedAt &&
      known.some(
        (result) =>
          ratedResultKey(result) === key &&
          sameOccasion(result.occurredAt, row.playedAt!),
      )
    ) {
      held["already-rated"] = (held["already-rated"] ?? 0) + 1;
      continue;
    }
    if (row.playedAt) {
      known.push({ matchId: row.id, occurredAt: row.playedAt, ...candidate });
    }
    admitted.add(verdict.evidence.resultKey);
    approvals.push({ row, evidence: verdict.evidence });
  }

  const approvedIds: string[] = [];
  const transactional = getTransactionalDatabase();
  for (let offset = 0; offset < approvals.length; offset += 25) {
    const chunk = approvals.slice(offset, offset + 25);
    const approvedInChunk = await transactional.transaction(async (tx) => {
      const done: string[] = [];
      for (const { row, evidence } of chunk) {
        const teamAId = crypto.randomUUID();
        const teamBId = crypto.randomUUID();
        const canonicalMatchId = crypto.randomUUID();
        const teamName = (side: "A" | "B") =>
          row.participants
            .filter((participant) => participant.side === side)
            .map((participant) => participant.name.split(/\s+/)[0])
            .join(" / ");
        const seatsOn = (side: "A" | "B") =>
          evidence.seats.filter((seat) => seat.side === side);
        const performance = performanceEvidenceFromSetScores(row.sets);
        await tx.insert(teams).values([
          {
            id: teamAId,
            name: teamName("A"),
            status: "active",
            createdAt: input.now,
            updatedAt: input.now,
          },
          {
            id: teamBId,
            name: teamName("B"),
            status: "active",
            createdAt: input.now,
            updatedAt: input.now,
          },
        ]);
        await tx.insert(teamMembers).values([
          ...seatsOn("A").map((seat) => ({
            teamId: teamAId,
            personId: seat.personId,
            role: "player" as const,
            joinedAt: input.now,
          })),
          ...seatsOn("B").map((seat) => ({
            teamId: teamBId,
            personId: seat.personId,
            role: "player" as const,
            joinedAt: input.now,
          })),
        ]);
        await tx.insert(matches).values({
          id: canonicalMatchId,
          teamAId,
          teamBId,
          createdByPersonId: input.actor?.personId,
          status: "verified",
          scheduledAt: row.playedAt,
          startedAt: row.playedAt,
          completedAt: row.playedAt,
          format: {
            sport: "beach-volleyball",
            teamSize: 2,
            scoringSystem: "rally",
            bestOf: row.sets.length,
            source: slugById.get(row.sourceId),
            sourceUrl: row.sourceUrl,
            importedMatchId: row.id,
            sets: row.sets,
            autoApproval: {
              rule: evidence.rule,
              approvedAt: input.now.toISOString(),
              resultKey: evidence.resultKey,
            },
          },
          verification: "imported-professional",
          verificationWeightBps: 10_000,
          winnerTeamId: row.winnerSide === "A" ? teamAId : teamBId,
          ratingEligible: true,
          ratingEvidence: { setScores: row.sets, ...performance },
          ratingAppliedAt: input.now,
          createdAt: input.now,
          updatedAt: input.now,
        });
        const updated = await tx
          .update(importedMatches)
          .set({
            importState: "approved",
            canonicalMatchId,
            participants: row.participants.map((participant) => ({
              ...participant,
              personId:
                evidence.seats.find(
                  (seat) =>
                    seat.externalPersonId === participant.externalPersonId,
                )?.personId ?? participant.personId,
            })),
            approvedByPersonId: null,
            approvedAt: input.now,
            updatedAt: input.now,
          })
          .where(
            and(
              eq(importedMatches.id, row.id),
              eq(importedMatches.importState, "ready"),
              isNull(importedMatches.canonicalMatchId),
            ),
          )
          .returning({ id: importedMatches.id });
        if (updated.length === 0) {
          // Someone else decided this match meanwhile: take ours back out.
          await tx.delete(matches).where(eq(matches.id, canonicalMatchId));
          await tx
            .delete(teamMembers)
            .where(inArray(teamMembers.teamId, [teamAId, teamBId]));
          await tx.delete(teams).where(inArray(teams.id, [teamAId, teamBId]));
          continue;
        }
        await tx.insert(auditLog).values({
          actorPersonId: input.actor?.personId,
          actorType: "system",
          action: "sand-data.match.auto-approved",
          entityType: "imported-match",
          entityId: row.id,
          afterHash: stableHash({ canonicalMatchId, evidence }),
          reason: autoApprovalReason(evidence),
          traceId: input.requestId,
          createdAt: input.now,
        });
        done.push(row.id);
      }
      return done;
    });
    approvedIds.push(...approvedInChunk);
  }
  let ratingsReplayed = false;
  if (approvedIds.length > 0) {
    await rebuildDunaRatingProjection({
      actor: input.actor,
      reason: `${approvedIds.length} professional results were approved automatically and ratings were replayed in date order.`,
      requestId: input.requestId ?? crypto.randomUUID(),
      now: input.now,
    });
    ratingsReplayed = true;
  }
  return {
    considered: ready.length,
    approved: approvedIds.length,
    approvedIds,
    held,
    ratingsReplayed,
  };
}

/* ------------------------------------------------------------------ */
/* 3. Runs                                                             */
/* ------------------------------------------------------------------ */

export interface ProAutomationRun {
  readonly autoLink: boolean;
  readonly autoApprove: boolean;
  readonly identities: IdentityRunResult;
  readonly approvals: AutoApproveResult;
}

async function runProAutomation(input: {
  readonly sourceSlugs?: readonly string[];
  readonly actor?: ApiActor;
  readonly requestId?: string;
  readonly now: Date;
  readonly identityLimit?: number;
  readonly approvalLimit?: number;
}): Promise<ProAutomationRun> {
  const [autoLink, autoApprove] = await Promise.all([
    isFeatureEnabled("sandData.autoLink"),
    isFeatureEnabled("sandData.autoApprove"),
  ]);
  const identities = await resolveProIdentities({
    sourceSlugs: input.sourceSlugs,
    autoLink,
    now: input.now,
    limit: input.identityLimit,
  });
  for (const sourceId of identities.sourceIdsLinked) {
    await refreshMatchMappingStates(sourceId, input.now);
  }
  const approvals = autoApprove
    ? await autoApproveProMatches({
        sourceSlugs: input.sourceSlugs,
        actor: input.actor,
        requestId: input.requestId,
        now: input.now,
        limit: input.approvalLimit,
      })
    : {
        considered: 0,
        approved: 0,
        approvedIds: [],
        held: {},
        ratingsReplayed: false,
      };
  const summary = { autoLink, autoApprove, identities, approvals };
  await getDatabase()
    .insert(auditLog)
    .values({
      actorPersonId: input.actor?.personId,
      actorType: input.actor ? "person" : "system",
      action: "sand-data.automation.run",
      entityType: "import-source",
      entityId: (input.sourceSlugs ?? ["all-pro-sources"]).join(","),
      afterHash: stableHash(summary),
      reason: `Pro results automation: ${identities.evaluated} source players evaluated, ${identities.linked} linked, ${identities.suggested} suggested; ${approvals.approved} of ${approvals.considered} ready matches approved.`,
      traceId: input.requestId,
      createdAt: input.now,
    });
  return summary;
}

/** Smaller caps after an import, so a scheduled import stays quick. */
export const AFTER_IMPORT_IDENTITY_CAP = 500;
export const AFTER_IMPORT_APPROVAL_CAP = 100;

/**
 * Called at the end of every import, for that source only. Never fails the
 * import: an error here is logged by the caller and the next run (or the
 * backfill) picks the work up.
 */
export function runProAutomationAfterImport(input: {
  readonly source: string;
  readonly actor?: ApiActor;
  readonly runId: string;
  readonly now: Date;
}): Promise<ProAutomationRun | undefined> {
  if (!(PRO_IDENTITY_SOURCES as readonly string[]).includes(input.source)) {
    return Promise.resolve(undefined);
  }
  return runProAutomation({
    sourceSlugs: [input.source],
    actor: input.actor,
    requestId: input.runId,
    now: input.now,
    identityLimit: AFTER_IMPORT_IDENTITY_CAP,
    approvalLimit: AFTER_IMPORT_APPROVAL_CAP,
  });
}

/** Super Admin backfill over the current queues, capped per run. */
export function runProAutomationBackfill(input: {
  readonly actor: ApiActor;
  readonly requestId: string;
  readonly now?: Date;
  readonly approvalLimit?: number;
}): Promise<ProAutomationRun> {
  requireDatabase();
  const actor = requireSuperAdmin(input.actor);
  return runProAutomation({
    actor,
    requestId: input.requestId,
    now: input.now ?? new Date(),
    approvalLimit: input.approvalLimit,
  });
}

/* ------------------------------------------------------------------ */
/* 4. Person decisions                                                 */
/* ------------------------------------------------------------------ */

async function linkProfiles(input: {
  readonly actor: ApiActor;
  readonly links: readonly {
    readonly profileId: string;
    readonly personId: string;
    readonly reason: string;
  }[];
  readonly now: Date;
}): Promise<{
  readonly linked: number;
  readonly sourceIds: readonly string[];
}> {
  const database = getDatabase();
  if (input.links.length === 0) return { linked: 0, sourceIds: [] };
  const profiles = await database
    .select({
      id: externalPlayerProfiles.id,
      sourceId: externalPlayerProfiles.sourceId,
      externalPersonId: externalPlayerProfiles.externalPersonId,
      rawProfile: externalPlayerProfiles.rawProfile,
    })
    .from(externalPlayerProfiles)
    .where(
      inArray(
        externalPlayerProfiles.id,
        input.links.map((link) => link.profileId),
      ),
    );
  const personIds = [...new Set(input.links.map((link) => link.personId))];
  const found = await database
    .select({ id: people.id })
    .from(people)
    .where(and(inArray(people.id, personIds), ne(people.status, "deleted")));
  const livePeople = new Set(found.map((person) => person.id));
  const statements: BatchItem<"pg">[] = [];
  const sourceIds = new Set<string>();
  let linked = 0;
  for (const link of input.links) {
    const profile = profiles.find(
      (candidate) => candidate.id === link.profileId,
    );
    if (!profile || !livePeople.has(link.personId)) continue;
    if (record(profile.rawProfile).source === "avp-league") {
      // AVP League roster overrides follow the link; use the full path.
      await linkExternalPlayer({
        actor: input.actor,
        externalProfileId: profile.id,
        personId: link.personId,
        reason: link.reason,
        now: input.now,
      });
      linked += 1;
      continue;
    }
    const evidence = {
      method: "administrator-link",
      reason: link.reason,
      linkedByPersonId: input.actor.personId,
    };
    statements.push(
      database
        .update(externalPlayerProfiles)
        .set({
          personId: link.personId,
          mappingState: "linked",
          mappingScoreBps: 10_000,
          mappingEvidence: evidence,
          updatedAt: input.now,
        })
        .where(eq(externalPlayerProfiles.id, profile.id)),
      database
        .insert(importLinks)
        .values({
          sourceId: profile.sourceId,
          externalPersonId: profile.externalPersonId,
          personId: link.personId,
          resolutionScoreBps: 10_000,
          resolutionState: "linked",
          evidence,
          claimedAt: input.now,
          createdAt: input.now,
          updatedAt: input.now,
        })
        .onConflictDoUpdate({
          target: [importLinks.sourceId, importLinks.externalPersonId],
          set: {
            personId: link.personId,
            resolutionScoreBps: 10_000,
            resolutionState: "linked",
            evidence,
            claimedAt: input.now,
            updatedAt: input.now,
          },
        }),
      database.insert(auditLog).values({
        actorPersonId: input.actor.personId,
        actorType: "person",
        action: "sand-data.player.linked",
        entityType: "external-player-profile",
        entityId: profile.id,
        afterHash: stableHash({ personId: link.personId, evidence }),
        reason: link.reason,
        createdAt: input.now,
      }),
    );
    sourceIds.add(profile.sourceId);
    linked += 1;
  }
  for (let offset = 0; offset < statements.length; offset += 60) {
    const [first, ...rest] = statements.slice(offset, offset + 60);
    if (first) await database.batch([first, ...rest]);
  }
  for (const sourceId of sourceIds) {
    await refreshMatchMappingStates(sourceId, input.now);
  }
  return { linked, sourceIds: [...sourceIds] };
}

/** One-tap accept of Duna's suggested person for a source row. */
export async function acceptIdentitySuggestion(input: {
  readonly actor: ApiActor;
  readonly externalProfileId: string;
  readonly personId: string;
  readonly now?: Date;
}) {
  requireDatabase();
  const actor = requireSuperAdmin(input.actor);
  const now = input.now ?? new Date();
  const profile = await getDatabase().query.externalPlayerProfiles.findFirst({
    where: eq(externalPlayerProfiles.id, input.externalProfileId),
  });
  if (!profile) {
    throw new SandDataServiceError(
      "PLAYER_NOT_FOUND",
      "That source player was not found.",
    );
  }
  if (profile.mappingState === "linked" && profile.personId) {
    throw new SandDataServiceError(
      "MAPPING_CONFLICT",
      "That source player is already linked. Change it in Player mapping.",
    );
  }
  const evidence = record(profile.mappingEvidence);
  const best = record(evidence.best);
  const result = await linkProfiles({
    actor,
    links: [
      {
        profileId: profile.id,
        personId: input.personId,
        reason:
          text(evidence.candidatePersonId) === input.personId
            ? `Accepted Duna's suggestion (${String(best.scoreBps ?? profile.mappingScoreBps ?? "?")} bps).`
            : "Linked by a super admin from the pro results desk.",
      },
    ],
    now,
  });
  if (result.linked === 0) {
    throw new SandDataServiceError(
      "PLAYER_NOT_FOUND",
      "The Duna player was not found.",
    );
  }
  return { externalProfileId: profile.id, personId: input.personId };
}

/** Rejects one suggested person; Duna will not suggest them for this row again. */
export async function rejectIdentitySuggestion(input: {
  readonly actor: ApiActor;
  readonly externalProfileId: string;
  readonly personId: string;
  readonly reason?: string;
  readonly now?: Date;
}) {
  requireDatabase();
  const actor = requireSuperAdmin(input.actor);
  const now = input.now ?? new Date();
  const database = getDatabase();
  const profile = await database.query.externalPlayerProfiles.findFirst({
    where: eq(externalPlayerProfiles.id, input.externalProfileId),
  });
  if (!profile) {
    throw new SandDataServiceError(
      "PLAYER_NOT_FOUND",
      "That source player was not found.",
    );
  }
  if (profile.mappingState === "linked") {
    throw new SandDataServiceError(
      "MAPPING_CONFLICT",
      "That source player is already linked. Change it in Player mapping.",
    );
  }
  const previous = record(profile.mappingEvidence);
  const rejected = new Set(
    Array.isArray(previous.rejectedPersonIds)
      ? previous.rejectedPersonIds.filter(
          (value): value is string => typeof value === "string",
        )
      : [],
  );
  rejected.add(input.personId);
  const evidence = {
    method: "suggestion-rejected",
    rejectedPersonIds: [...rejected],
    rejectedByPersonId: actor.personId,
    evaluatedAt: now.toISOString(),
  };
  await database.batch([
    database
      .update(externalPlayerProfiles)
      .set({
        mappingState: "unresolved",
        mappingScoreBps: null,
        mappingEvidence: evidence,
        updatedAt: now,
      })
      .where(eq(externalPlayerProfiles.id, profile.id)),
    database
      .update(importLinks)
      .set({
        resolutionState: "unresolved",
        resolutionScoreBps: null,
        evidence,
        updatedAt: now,
      })
      .where(
        and(
          eq(importLinks.sourceId, profile.sourceId),
          eq(importLinks.externalPersonId, profile.externalPersonId),
          ne(importLinks.resolutionState, "linked"),
        ),
      ),
    database.insert(auditLog).values({
      actorPersonId: actor.personId,
      actorType: "person",
      action: "sand-data.player.suggestion-rejected",
      entityType: "external-player-profile",
      entityId: profile.id,
      afterHash: stableHash(evidence),
      reason: `Rejected suggested person ${input.personId}. ${input.reason?.trim() || "Not the same player."}`,
      createdAt: now,
    }),
  ]);
  return { externalProfileId: profile.id, rejectedPersonId: input.personId };
}

/**
 * Accepts every open suggestion at or above a score, for unclaimed adult
 * profiles only: claimed accounts and vetoed candidates are always decided
 * one at a time.
 */
export async function bulkAcceptIdentitySuggestions(input: {
  readonly actor: ApiActor;
  readonly minScoreBps: number;
  readonly limit?: number;
  readonly now?: Date;
}) {
  requireDatabase();
  const actor = requireSuperAdmin(input.actor);
  const now = input.now ?? new Date();
  const minScoreBps = Math.max(
    BULK_ACCEPT_FLOOR_BPS,
    Math.min(10_000, Math.floor(input.minScoreBps)),
  );
  const limit = Math.min(
    BULK_ACCEPT_CAP,
    Math.max(1, Math.floor(input.limit ?? BULK_ACCEPT_CAP)),
  );
  const rows = await getDatabase()
    .select({
      id: externalPlayerProfiles.id,
      mappingScoreBps: externalPlayerProfiles.mappingScoreBps,
      mappingEvidence: externalPlayerProfiles.mappingEvidence,
    })
    .from(externalPlayerProfiles)
    .where(
      and(
        eq(externalPlayerProfiles.mappingState, "suggested"),
        sql`${externalPlayerProfiles.mappingScoreBps} >= ${minScoreBps}`,
      ),
    )
    .orderBy(desc(externalPlayerProfiles.mappingScoreBps))
    .limit(limit * 3);
  const candidateIds = rows.flatMap((row) => {
    const id = text(record(row.mappingEvidence).candidatePersonId);
    return id ? [id] : [];
  });
  const candidates = candidateIds.length
    ? await getDatabase()
        .select({
          id: people.id,
          profileClaimStatus: people.profileClaimStatus,
          isMinor: people.isMinor,
        })
        .from(people)
        .where(inArray(people.id, [...new Set(candidateIds)]))
    : [];
  const eligible = new Set(
    candidates
      .filter(
        (person) =>
          person.profileClaimStatus === "unclaimed" && !person.isMinor,
      )
      .map((person) => person.id),
  );
  const links = rows
    .flatMap((row) => {
      const evidence = record(row.mappingEvidence);
      const personId = text(evidence.candidatePersonId);
      const vetoes = record(evidence.best).vetoes;
      const vetoed =
        Array.isArray(vetoes) &&
        vetoes.some((veto) => veto !== "claimed-account");
      return personId && eligible.has(personId) && !vetoed
        ? [
            {
              profileId: row.id,
              personId,
              reason: `Bulk accepted with every suggestion at ${minScoreBps} bps or above (this one ${row.mappingScoreBps ?? "?"} bps).`,
            },
          ]
        : [];
    })
    .slice(0, limit);
  const result = await linkProfiles({ actor, links, now });
  return {
    linked: result.linked,
    skipped: rows.length - result.linked,
    minScoreBps,
  };
}

/** Links one seat of an imported match, then tries to admit that match. */
export async function linkImportedMatchSeat(input: {
  readonly actor: ApiActor;
  readonly importedMatchId: string;
  readonly externalPersonId: string;
  readonly personId: string;
  readonly requestId: string;
  readonly now?: Date;
}) {
  requireDatabase();
  const actor = requireSuperAdmin(input.actor);
  const now = input.now ?? new Date();
  const database = getDatabase();
  const match = await database.query.importedMatches.findFirst({
    where: eq(importedMatches.id, input.importedMatchId),
  });
  const seat = match?.participants.find(
    (participant) => participant.externalPersonId === input.externalPersonId,
  );
  if (!match || !seat) {
    throw new SandDataServiceError(
      "MATCH_NOT_FOUND",
      "That match or seat was not found.",
    );
  }
  let profile = await database.query.externalPlayerProfiles.findFirst({
    where: and(
      eq(externalPlayerProfiles.sourceId, match.sourceId),
      eq(externalPlayerProfiles.externalPersonId, input.externalPersonId),
    ),
  });
  if (!profile) {
    // The source listed this player only inside a match: record the row.
    [profile] = await database
      .insert(externalPlayerProfiles)
      .values({
        sourceId: match.sourceId,
        externalPersonId: input.externalPersonId,
        displayName: seat.name,
        normalizedName: normalizePersonName(seat.name),
        mappingState: "unresolved",
        isProfessional: true,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .returning();
    profile ??= await database.query.externalPlayerProfiles.findFirst({
      where: and(
        eq(externalPlayerProfiles.sourceId, match.sourceId),
        eq(externalPlayerProfiles.externalPersonId, input.externalPersonId),
      ),
    });
  }
  if (!profile) {
    throw new SandDataServiceError(
      "PLAYER_NOT_FOUND",
      "That source player could not be recorded.",
    );
  }
  const result = await linkProfiles({
    actor,
    links: [
      {
        profileId: profile.id,
        personId: input.personId,
        reason: `Linked from the pro results desk for ${match.title}.`,
      },
    ],
    now,
  });
  if (result.linked === 0) {
    throw new SandDataServiceError(
      "PLAYER_NOT_FOUND",
      "The Duna player was not found.",
    );
  }
  const autoApprove = await isFeatureEnabled("sandData.autoApprove");
  const approval = autoApprove
    ? await autoApproveProMatches({
        importedMatchIds: [match.id],
        actor,
        requestId: input.requestId,
        now,
        limit: 1,
      })
    : undefined;
  return {
    importedMatchId: match.id,
    linked: true,
    approved: (approval?.approved ?? 0) > 0,
    autoApprove,
  };
}

/**
 * Undoes one automatic approval: the canonical match, its two teams and its
 * rating events go, the import returns to the review queue held for a
 * person, and ratings replay. Refused while anything else (a note, a
 * dispute, a video, a backtest...) points at the match.
 */
export async function undoAutoApproval(input: {
  readonly actor: ApiActor;
  readonly importedMatchId: string;
  readonly reason: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now?: Date;
}) {
  requireDatabase();
  const actor = requireSuperAdmin(input.actor);
  const now = input.now ?? new Date();
  const reason = input.reason.trim() || "Automatic approval undone.";
  const transactional = getTransactionalDatabase();
  const undone = await transactional.transaction(async (tx) => {
    const [imported] = await tx
      .select()
      .from(importedMatches)
      .where(eq(importedMatches.id, input.importedMatchId))
      .for("update");
    if (!imported?.canonicalMatchId || imported.importState !== "approved") {
      throw new SandDataServiceError(
        "MATCH_NOT_FOUND",
        "That match is not an approved import.",
      );
    }
    const canonicalMatchId = imported.canonicalMatchId;
    const [canonical] = await tx
      .select({
        id: matches.id,
        teamAId: matches.teamAId,
        teamBId: matches.teamBId,
        format: matches.format,
      })
      .from(matches)
      .where(eq(matches.id, canonicalMatchId));
    if (!canonical || !record(canonical.format).autoApproval) {
      throw new SandDataServiceError(
        "MATCH_NOT_READY",
        "Only an automatic approval can be undone here.",
      );
    }
    const foreignKeys = rowsOf<{ table: string; column: string }>(
      await tx.execute(sql`
        SELECT c.conrelid::regclass::text AS "table",
               quote_ident(a.attname) AS "column"
        FROM pg_constraint c
        JOIN pg_attribute a
          ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
        WHERE c.contype = 'f'
          AND c.confrelid = 'public.matches'::regclass
          AND array_length(c.conkey, 1) = 1
      `),
    );
    const counts = foreignKeys.length
      ? rowsOf<{ table: string; column: string; rows: number }>(
          await tx.execute(
            sql.join(
              foreignKeys.map(
                (reference) =>
                  sql`SELECT ${reference.table}::text AS "table", ${reference.column}::text AS "column", count(*)::int AS "rows" FROM ${sql.raw(reference.table)} WHERE ${sql.raw(reference.column)} = ${canonicalMatchId}`,
              ),
              sql` UNION ALL `,
            ),
          ),
        )
      : [];
    const blockers = undoBlockers(counts);
    if (blockers.length > 0) {
      throw new SandDataServiceError(
        "MATCH_NOT_READY",
        `This match is already used elsewhere (${blockers.join(", ")}), so it cannot be undone here. Use Exclude in Evidence reviews instead.`,
      );
    }
    await tx
      .delete(ratingEvents)
      .where(eq(ratingEvents.matchId, canonicalMatchId));
    await tx
      .update(importedMatches)
      .set({
        importState: "ready",
        canonicalMatchId: null,
        approvedAt: null,
        approvedByPersonId: null,
        exclusionReason: `${AUTO_APPROVAL_HOLD_PREFIX} automatic approval undone by a super admin. ${reason}`,
        updatedAt: now,
      })
      .where(eq(importedMatches.id, imported.id));
    await tx.delete(matches).where(eq(matches.id, canonicalMatchId));
    const teamIds = [canonical.teamAId, canonical.teamBId].filter(
      (id): id is string => Boolean(id),
    );
    if (teamIds.length > 0) {
      await tx.delete(teamMembers).where(inArray(teamMembers.teamId, teamIds));
      await tx.delete(teams).where(inArray(teams.id, teamIds));
    }
    await tx.insert(auditLog).values({
      actorPersonId: actor.personId,
      actorType: "person",
      action: "sand-data.match.auto-approval-undone",
      entityType: "imported-match",
      entityId: imported.id,
      beforeHash: stableHash({ canonicalMatchId }),
      reason,
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: now,
    });
    return { importedMatchId: imported.id, canonicalMatchId };
  });
  await rebuildDunaRatingProjection({
    actor,
    reason: "An automatic pro result approval was undone; ratings replayed.",
    requestId: input.requestId,
    ipAddress: input.ipAddress,
    now,
  });
  return { ...undone, status: "held" as const };
}

function rowsOf<T>(result: unknown): T[] {
  return (
    Array.isArray(result) ? result : ((result as { rows?: T[] }).rows ?? [])
  ) as T[];
}

/* ------------------------------------------------------------------ */
/* 5. The review desk                                                  */
/* ------------------------------------------------------------------ */

function topPartners(
  counts: ReadonlyMap<string, number> | undefined,
  names: ReadonlyMap<string, string>,
): readonly { readonly name: string; readonly matches: number }[] {
  return [...(counts ?? new Map<string, number>())]
    .sort((left, right) => right[1] - left[1])
    .slice(0, 3)
    .map(([personId, count]) => ({
      name: names.get(personId) ?? "Unknown player",
      matches: count,
    }));
}

export async function loadProResultsReview(input: {
  readonly actor: ApiActor;
  readonly now?: Date;
}) {
  requireDatabase();
  requireSuperAdmin(input.actor);
  const now = input.now ?? new Date();
  const database = getDatabase();
  const { slugById } = await sourceMap();
  const [
    matchCounts,
    profileCounts,
    suggestionRows,
    openMatches,
    historyRows,
    recentRows,
    autoLink,
    autoApprove,
  ] = await Promise.all([
    database
      .select({
        sourceId: importedMatches.sourceId,
        state: importedMatches.importState,
        count: sql<number>`count(*)::int`,
      })
      .from(importedMatches)
      .groupBy(importedMatches.sourceId, importedMatches.importState),
    database
      .select({
        sourceId: externalPlayerProfiles.sourceId,
        state: externalPlayerProfiles.mappingState,
        count: sql<number>`count(*)::int`,
      })
      .from(externalPlayerProfiles)
      .groupBy(
        externalPlayerProfiles.sourceId,
        externalPlayerProfiles.mappingState,
      ),
    database
      .select({
        id: externalPlayerProfiles.id,
        sourceId: externalPlayerProfiles.sourceId,
        externalPersonId: externalPlayerProfiles.externalPersonId,
        displayName: externalPlayerProfiles.displayName,
        profileUrl: externalPlayerProfiles.profileUrl,
        countryCode: externalPlayerProfiles.countryCode,
        birthDate: externalPlayerProfiles.birthDate,
        mappingScoreBps: externalPlayerProfiles.mappingScoreBps,
        mappingEvidence: externalPlayerProfiles.mappingEvidence,
      })
      .from(externalPlayerProfiles)
      .where(eq(externalPlayerProfiles.mappingState, "suggested"))
      .orderBy(
        desc(externalPlayerProfiles.mappingScoreBps),
        asc(externalPlayerProfiles.displayName),
      )
      .limit(150),
    database
      .select({
        id: importedMatches.id,
        sourceId: importedMatches.sourceId,
        title: importedMatches.title,
        roundLabel: importedMatches.roundLabel,
        importState: importedMatches.importState,
        exclusionReason: importedMatches.exclusionReason,
        possibleDuplicateOfId: importedMatches.possibleDuplicateOfId,
        playedAt: importedMatches.playedAt,
        sets: importedMatches.sets,
        winnerSide: importedMatches.winnerSide,
        participants: importedMatches.participants,
      })
      .from(importedMatches)
      .where(inArray(importedMatches.importState, [...OPEN_STATES]))
      .orderBy(desc(importedMatches.playedAt)),
    database
      .select({
        sourceId: importedMatches.sourceId,
        participants: importedMatches.participants,
      })
      .from(importedMatches)
      .where(
        inArray(importedMatches.importState, [
          "approved",
          "ready",
          "needs-mapping",
        ]),
      ),
    database
      .select({
        id: importedMatches.id,
        sourceId: importedMatches.sourceId,
        title: importedMatches.title,
        roundLabel: importedMatches.roundLabel,
        playedAt: importedMatches.playedAt,
        participants: importedMatches.participants,
        sets: importedMatches.sets,
        winnerSide: importedMatches.winnerSide,
        approvedAt: importedMatches.approvedAt,
      })
      .from(importedMatches)
      .innerJoin(matches, eq(importedMatches.canonicalMatchId, matches.id))
      .where(
        and(
          eq(importedMatches.importState, "approved"),
          isNull(importedMatches.approvedByPersonId),
          sql`(${matches.format} -> 'autoApproval') IS NOT NULL`,
        ),
      )
      .orderBy(desc(importedMatches.approvedAt))
      .limit(40),
    isFeatureEnabled("sandData.autoLink"),
    isFeatureEnabled("sandData.autoApprove"),
  ]);

  // Names and partners from match history.
  const nameByPerson = new Map<string, string>();
  const historyForPartners = historyRows.map((row) => ({
    participants: row.participants.map((participant) => {
      if (participant.personId && !nameByPerson.has(participant.personId)) {
        nameByPerson.set(participant.personId, participant.name);
      }
      return {
        side: participant.side,
        personId: participant.personId,
        key: participant.personId,
      };
    }),
  }));
  const partnersByPerson = partnerCounts(historyForPartners);
  const partnerNameBySeat = new Map<string, Map<string, number>>();
  for (const row of historyRows) {
    for (const participant of row.participants) {
      const key = seatKey(row.sourceId, participant.externalPersonId);
      for (const partner of row.participants) {
        if (partner === participant || partner.side !== participant.side) {
          continue;
        }
        const counts = partnerNameBySeat.get(key) ?? new Map<string, number>();
        counts.set(partner.name, (counts.get(partner.name) ?? 0) + 1);
        partnerNameBySeat.set(key, counts);
      }
    }
  }

  const candidateIds = [
    ...new Set(
      suggestionRows.flatMap((row) => {
        const id = text(record(row.mappingEvidence).candidatePersonId);
        return id ? [id] : [];
      }),
    ),
  ];
  const [candidateRows, candidateLinks, candidateCountries] =
    candidateIds.length
      ? await Promise.all([
          database
            .select({
              id: people.id,
              displayName: people.displayName,
              handle: people.handle,
              profileClaimStatus: people.profileClaimStatus,
              isProfessional: people.isProfessional,
              birthDate: people.birthDate,
              genderCategory: people.genderCategory,
            })
            .from(people)
            .where(inArray(people.id, candidateIds)),
          database
            .select({
              personId: externalPlayerProfiles.personId,
              sourceId: externalPlayerProfiles.sourceId,
              countryCode: externalPlayerProfiles.countryCode,
            })
            .from(externalPlayerProfiles)
            .where(
              and(
                inArray(externalPlayerProfiles.personId, candidateIds),
                eq(externalPlayerProfiles.mappingState, "linked"),
              ),
            ),
          database
            .select({
              personId: playerPublicProfiles.personId,
              countryCode: playerPublicProfiles.countryCode,
            })
            .from(playerPublicProfiles)
            .where(inArray(playerPublicProfiles.personId, candidateIds)),
        ])
      : [[], [], []];

  const suggestions = suggestionRows.flatMap((row) => {
    const evidence = record(row.mappingEvidence);
    const best = record(evidence.best);
    const personId = text(evidence.candidatePersonId);
    const person = candidateRows.find((candidate) => candidate.id === personId);
    if (!personId || !person) return [];
    const sources = [
      ...new Set(
        candidateLinks
          .filter((link) => link.personId === personId)
          .flatMap((link) => {
            const slug = slugById.get(link.sourceId);
            return slug ? [slug] : [];
          }),
      ),
    ].sort();
    const countries = [
      ...new Set(
        [
          ...candidateLinks
            .filter((link) => link.personId === personId)
            .map((link) => link.countryCode),
          ...candidateCountries
            .filter((entry) => entry.personId === personId)
            .map((entry) => entry.countryCode),
        ].flatMap((code) => (code ? [code.toUpperCase()] : [])),
      ),
    ];
    const vetoes = Array.isArray(best.vetoes)
      ? best.vetoes.filter((veto): veto is string => typeof veto === "string")
      : [];
    return [
      {
        externalProfileId: row.id,
        source: slugById.get(row.sourceId) ?? "unknown",
        scoreBps: row.mappingScoreBps ?? 0,
        heldBecause: text(evidence.heldBecause) ?? text(evidence.method),
        subject: {
          displayName: row.displayName,
          externalPersonId: row.externalPersonId,
          profileUrl: row.profileUrl,
          countryCode: row.countryCode,
          birthDate: row.birthDate,
          partners: [
            ...(partnerNameBySeat.get(
              seatKey(row.sourceId, row.externalPersonId),
            ) ?? new Map<string, number>()),
          ]
            .sort((left, right) => right[1] - left[1])
            .slice(0, 3)
            .map(([name, matches]) => ({ name, matches })),
        },
        candidate: {
          personId: person.id,
          displayName: person.displayName,
          handle: person.handle,
          claimStatus: person.profileClaimStatus,
          isProfessional: person.isProfessional,
          birthDate: person.birthDate,
          genderCategory: person.genderCategory,
          countries,
          sources,
          partners: topPartners(partnersByPerson.get(person.id), nameByPerson),
        },
        signals: {
          nameRule: text(best.nameRule) ?? "unknown",
          country: text(best.country) ?? "unknown",
          birthDate: text(best.birthDate) ?? "unknown",
          gender: text(best.gender) ?? "unknown",
          sharedPartnerMatches:
            typeof best.sharedPartnerMatches === "number"
              ? best.sharedPartnerMatches
              : 0,
          seatMatches:
            typeof best.seatMatches === "number" ? best.seatMatches : 0,
          vetoes,
        },
        bulkEligible:
          person.profileClaimStatus === "unclaimed" &&
          vetoes.every((veto) => veto === "claimed-account"),
      },
    ];
  });

  // The match queue: open matches in automated sources that need a person.
  const automatedSourceIds = new Set(
    [...slugById].flatMap(([id, slug]) =>
      (AUTO_APPROVE_SOURCES as readonly string[]).includes(slug) ? [id] : [],
    ),
  );
  const [links, admitted] = await Promise.all([
    linkLookup([...automatedSourceIds]),
    admittedResultKeys(),
  ]);
  const verdicts = openMatches
    .filter((row) => automatedSourceIds.has(row.sourceId))
    .map((row) => ({
      row,
      verdict: autoApprovalVerdict(
        {
          id: row.id,
          sourceSlug: slugById.get(row.sourceId) ?? "",
          importState: row.importState,
          exclusionReason: row.exclusionReason,
          possibleDuplicateOfId: row.possibleDuplicateOfId,
          playedAt: row.playedAt,
          sets: row.sets,
          winnerSide: row.winnerSide,
          participants: row.participants,
        },
        {
          now,
          linkFor: (externalPersonId) =>
            links.get(seatKey(row.sourceId, externalPersonId)),
          admittedResultKeys: admitted,
        },
      ),
    }));
  const blockedBySeat = new Map<string, number>();
  let approvable = 0;
  for (const { row, verdict } of verdicts) {
    if (verdict.approve) {
      approvable += 1;
      continue;
    }
    for (const seat of verdict.unlinkedSeats) {
      const key = seatKey(row.sourceId, seat.externalPersonId);
      blockedBySeat.set(key, (blockedBySeat.get(key) ?? 0) + 1);
    }
  }
  const needsPerson = verdicts.flatMap(({ row, verdict }) =>
    verdict.approve ? [] : [{ row, verdict }],
  );
  needsPerson.sort(
    (left, right) =>
      left.verdict.unlinkedSeats.length - right.verdict.unlinkedSeats.length ||
      Math.max(
        0,
        ...right.verdict.unlinkedSeats.map(
          (seat) =>
            blockedBySeat.get(
              seatKey(right.row.sourceId, seat.externalPersonId),
            ) ?? 0,
        ),
      ) -
        Math.max(
          0,
          ...left.verdict.unlinkedSeats.map(
            (seat) =>
              blockedBySeat.get(
                seatKey(left.row.sourceId, seat.externalPersonId),
              ) ?? 0,
          ),
        ) ||
      (right.row.playedAt?.getTime() ?? 0) -
        (left.row.playedAt?.getTime() ?? 0),
  );
  const shown = needsPerson.slice(0, 60);
  const seatProfiles = shown.length
    ? await database
        .select({
          sourceId: externalPlayerProfiles.sourceId,
          externalPersonId: externalPlayerProfiles.externalPersonId,
          mappingEvidence: externalPlayerProfiles.mappingEvidence,
          mappingScoreBps: externalPlayerProfiles.mappingScoreBps,
          mappingState: externalPlayerProfiles.mappingState,
        })
        .from(externalPlayerProfiles)
        .where(
          and(
            inArray(externalPlayerProfiles.sourceId, [
              ...new Set(shown.map(({ row }) => row.sourceId)),
            ]),
            inArray(externalPlayerProfiles.externalPersonId, [
              ...new Set(
                shown.flatMap(({ verdict }) =>
                  verdict.unlinkedSeats.map((seat) => seat.externalPersonId),
                ),
              ),
            ]),
          ),
        )
    : [];
  const matchQueue = shown.map(({ row, verdict }) => ({
    importedMatchId: row.id,
    source: slugById.get(row.sourceId) ?? "unknown",
    title: row.title,
    roundLabel: row.roundLabel,
    playedAt: row.playedAt?.toISOString(),
    sets: row.sets,
    winnerSide: row.winnerSide,
    importState: row.importState,
    blockers: verdict.blockers.map((blocker) => ({
      code: blocker,
      label: blockerLabels[blocker],
    })),
    heldReason: row.exclusionReason?.startsWith(AUTO_APPROVAL_HOLD_PREFIX)
      ? row.exclusionReason
      : undefined,
    seats: row.participants.map((participant) => {
      const unlinked = verdict.unlinkedSeats.some(
        (seat) => seat.externalPersonId === participant.externalPersonId,
      );
      const profile = unlinked
        ? seatProfiles.find(
            (candidate) =>
              candidate.sourceId === row.sourceId &&
              candidate.externalPersonId === participant.externalPersonId,
          )
        : undefined;
      const evidence = record(profile?.mappingEvidence);
      return {
        externalPersonId: participant.externalPersonId,
        name: participant.name,
        side: participant.side,
        linked: !unlinked,
        personName: participant.personId
          ? (nameByPerson.get(participant.personId) ?? participant.name)
          : undefined,
        blocksMatches: unlinked
          ? (blockedBySeat.get(
              seatKey(row.sourceId, participant.externalPersonId),
            ) ?? 1)
          : 0,
        suggestion:
          profile?.mappingState === "suggested" &&
          text(evidence.candidatePersonId)
            ? {
                personId: text(evidence.candidatePersonId)!,
                displayName: text(evidence.candidateDisplayName) ?? "Suggested",
                handle: text(evidence.candidateHandle) ?? "",
                scoreBps: profile.mappingScoreBps ?? 0,
              }
            : undefined,
      };
    }),
  }));

  const sources = [...new Set([...slugById.values()])].sort();
  const counts = sources.map((slug) => {
    const matchesFor = Object.fromEntries(
      matchCounts
        .filter((row) => slugById.get(row.sourceId) === slug)
        .map((row) => [row.state, row.count] as const),
    );
    const playersFor = Object.fromEntries(
      profileCounts
        .filter((row) => slugById.get(row.sourceId) === slug)
        .map((row) => [row.state, row.count] as const),
    );
    return {
      source: slug,
      automated: (AUTO_APPROVE_SOURCES as readonly string[]).includes(slug),
      matches: matchesFor as Readonly<Record<string, number>>,
      players: playersFor as Readonly<Record<string, number>>,
    };
  });

  return {
    generatedAt: now.toISOString(),
    switches: { autoLink, autoApprove },
    counts,
    approvableNow: approvable,
    needsPersonTotal: needsPerson.length,
    suggestions,
    matchQueue,
    recentAutoApprovals: recentRows.map((row) => ({
      importedMatchId: row.id,
      source: slugById.get(row.sourceId) ?? "unknown",
      title: row.title,
      roundLabel: row.roundLabel,
      playedAt: row.playedAt?.toISOString(),
      approvedAt: row.approvedAt?.toISOString(),
      sets: row.sets,
      winnerSide: row.winnerSide,
      sideA: row.participants
        .filter((participant) => participant.side === "A")
        .map((participant) => participant.name),
      sideB: row.participants
        .filter((participant) => participant.side === "B")
        .map((participant) => participant.name),
    })),
  };
}

export type ProResultsReview = Awaited<ReturnType<typeof loadProResultsReview>>;
