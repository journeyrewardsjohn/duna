/**
 * Duplicate results: the same match imported from more than one source
 * (bvbinfo, the legacy archive, volleyball-life), or created twice by one
 * import. Rated twice, a single loss costs twice.
 *
 * Two rated matches are the same result when they have the same four
 * players and the same set scores (in either orientation, in any order) on the same
 * occasion: within three days of each other, or in the same calendar year
 * when either date is a bare year (bvbinfo dates some matches 1 January).
 *
 * Of each group one result is kept, the best sourced: the match its import
 * record points at, then an exact date over a bare year, then the source
 * (official tour feeds, bvbinfo, volleyball-life, the legacy archive), then
 * the earliest. The others are taken out of the rating (`rating_eligible`
 * false) and their import records marked `duplicate`; nothing is deleted.
 */
import {
  auditLog,
  getDatabase,
  importSources,
  importedMatches,
  matches,
  teamMembers,
} from "@duna/db";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { stableHash } from "../../canonical";

export interface ResultCandidate {
  readonly matchId: string;
  readonly occurredAt: Date;
  readonly teamA: readonly string[];
  readonly teamB: readonly string[];
  readonly sets: readonly { readonly a: number; readonly b: number }[];
  /** The import record that points at this match, if any. */
  readonly importedMatchId?: string;
  readonly source?: string;
}

const SOURCE_RANK: Readonly<Record<string, number>> = {
  "fivb-12ndr": 0,
  "avp-tournaments": 0,
  "avp-league": 0,
  bvbinfo: 1,
  "volleyball-life": 2,
  "duna-legacy-archive": 3,
};

const DAY_MS = 86_400_000;

/** Same four players and the same sets, whichever side is called A. */
export function resultKey(input: {
  readonly teamA: readonly string[];
  readonly teamB: readonly string[];
  readonly sets: readonly { readonly a: number; readonly b: number }[];
}): string {
  const a = [...input.teamA].sort().join("+");
  const b = [...input.teamB].sort().join("+");
  const flip = b < a;
  // Sources disagree on set order now and then, so the sets are compared
  // as a collection, not a sequence.
  const sets = input.sets
    .map((set) => (flip ? `${set.b}-${set.a}` : `${set.a}-${set.b}`))
    .sort()
    .join(",");
  return `${flip ? b : a}|${flip ? a : b}|${sets}`;
}

/**
 * A date recorded as a bare year: 1 January, at any time of day. bvbinfo's
 * year-only results are stored at noon UTC, so the time cannot be relied on.
 */
export function isBareYear(date: Date): boolean {
  return date.getUTCMonth() === 0 && date.getUTCDate() === 1;
}

export function sameOccasion(left: Date, right: Date): boolean {
  if (isBareYear(left) || isBareYear(right)) {
    return left.getUTCFullYear() === right.getUTCFullYear();
  }
  return Math.abs(left.getTime() - right.getTime()) <= 3 * DAY_MS;
}

function preference(candidate: ResultCandidate): readonly (number | string)[] {
  return [
    candidate.importedMatchId ? 0 : 1,
    isBareYear(candidate.occurredAt) ? 1 : 0,
    SOURCE_RANK[candidate.source ?? ""] ?? 4,
    candidate.occurredAt.getTime(),
    candidate.matchId,
  ];
}

function compare(left: ResultCandidate, right: ResultCandidate): number {
  const a = preference(left);
  const b = preference(right);
  for (let index = 0; index < a.length; index += 1) {
    if (a[index]! < b[index]!) return -1;
    if (a[index]! > b[index]!) return 1;
  }
  return 0;
}

/** Groups of the same result: which match to keep, which to set aside. */
export function findDuplicateResults(
  candidates: readonly ResultCandidate[],
): { readonly keep: ResultCandidate; readonly drop: ResultCandidate[] }[] {
  const byKey = new Map<string, ResultCandidate[]>();
  for (const candidate of candidates) {
    if (candidate.sets.length === 0) continue;
    const key = resultKey(candidate);
    byKey.set(key, [...(byKey.get(key) ?? []), candidate]);
  }
  const groups: { keep: ResultCandidate; drop: ResultCandidate[] }[] = [];
  for (const list of byKey.values()) {
    if (list.length < 2) continue;
    const remaining = [...list].sort(compare);
    while (remaining.length > 0) {
      const keep = remaining.shift()!;
      const drop = remaining.filter((other) =>
        sameOccasion(keep.occurredAt, other.occurredAt),
      );
      if (drop.length > 0) groups.push({ keep, drop });
      for (const dropped of drop)
        remaining.splice(remaining.indexOf(dropped), 1);
    }
  }
  return groups;
}

/** Every rated, rating-eligible match as a duplicate candidate. */
export async function loadRatedResults(
  personIds?: readonly string[],
): Promise<ResultCandidate[]> {
  const database = getDatabase();
  const rows = await database
    .select({
      id: matches.id,
      teamAId: matches.teamAId,
      teamBId: matches.teamBId,
      completedAt: matches.completedAt,
      scheduledAt: matches.scheduledAt,
      ratingAppliedAt: matches.ratingAppliedAt,
      ratingEvidence: matches.ratingEvidence,
    })
    .from(matches)
    .where(
      and(isNotNull(matches.ratingAppliedAt), eq(matches.ratingEligible, true)),
    );
  const teamIds = [
    ...new Set(
      rows.flatMap((row) =>
        [row.teamAId, row.teamBId].filter((id): id is string => Boolean(id)),
      ),
    ),
  ];
  const [members, imports] = await Promise.all([
    teamIds.length
      ? database
          .select({
            teamId: teamMembers.teamId,
            personId: teamMembers.personId,
          })
          .from(teamMembers)
          .where(inArray(teamMembers.teamId, teamIds))
      : Promise.resolve([]),
    database
      .select({
        id: importedMatches.id,
        matchId: importedMatches.canonicalMatchId,
        source: importSources.slug,
      })
      .from(importedMatches)
      .innerJoin(importSources, eq(importSources.id, importedMatches.sourceId))
      .where(isNotNull(importedMatches.canonicalMatchId)),
  ]);
  const membersOf = new Map<string, string[]>();
  for (const member of members) {
    membersOf.set(member.teamId, [
      ...(membersOf.get(member.teamId) ?? []),
      member.personId,
    ]);
  }
  const importOf = new Map(imports.map((row) => [row.matchId!, row]));
  const wanted = personIds ? new Set(personIds) : undefined;
  return rows.flatMap((row) => {
    const teamA = row.teamAId ? (membersOf.get(row.teamAId) ?? []) : [];
    const teamB = row.teamBId ? (membersOf.get(row.teamBId) ?? []) : [];
    if (teamA.length !== 2 || teamB.length !== 2) return [];
    if (wanted && ![...teamA, ...teamB].every((id) => wanted.has(id)))
      return [];
    const evidence = (row.ratingEvidence ?? {}) as { setScores?: unknown };
    const sets = Array.isArray(evidence.setScores)
      ? evidence.setScores.flatMap((set) => {
          const value = set as { a?: unknown; b?: unknown };
          return typeof value.a === "number" && typeof value.b === "number"
            ? [{ a: value.a, b: value.b }]
            : [];
        })
      : [];
    const imported = importOf.get(row.id);
    return [
      {
        matchId: row.id,
        occurredAt: row.completedAt ?? row.scheduledAt ?? row.ratingAppliedAt!,
        teamA,
        teamB,
        sets,
        ...(imported
          ? { importedMatchId: imported.id, source: imported.source }
          : {}),
      },
    ];
  });
}

/**
 * Takes every duplicate result out of the rating and marks its import
 * records. Idempotent: a result already set aside is no longer a candidate.
 */
export async function setAsideDuplicateResults(input: {
  readonly requestId: string;
  readonly now: Date;
}): Promise<{ readonly groups: number; readonly setAside: number }> {
  const groups = findDuplicateResults(await loadRatedResults());
  const dropped = groups.flatMap((group) =>
    group.drop.map((drop) => ({ drop, keep: group.keep })),
  );
  if (dropped.length === 0) return { groups: 0, setAside: 0 };
  const database = getDatabase();
  await database.batch([
    database
      .update(matches)
      .set({ ratingEligible: false, updatedAt: input.now })
      .where(
        inArray(
          matches.id,
          dropped.map((entry) => entry.drop.matchId),
        ),
      ),
    ...dropped.map(({ drop, keep }) =>
      database
        .update(importedMatches)
        .set({
          importState: "duplicate",
          possibleDuplicateOfId: keep.importedMatchId ?? null,
          exclusionReason:
            "The same four players and set scores as another rated result; that result counts once.",
          updatedAt: input.now,
        })
        .where(eq(importedMatches.canonicalMatchId, drop.matchId)),
    ),
    database.insert(auditLog).values({
      actorType: "system",
      action: "rating.duplicates.set-aside",
      entityType: "rating-projection",
      entityId: "beach-2s",
      afterHash: stableHash({
        groups: groups.length,
        setAside: dropped.map((entry) => entry.drop.matchId).sort(),
      }),
      reason:
        "Results imported more than once were set aside so each match counts once in the Duna Rating.",
      traceId: input.requestId,
      createdAt: input.now,
    }),
  ]);
  return { groups: groups.length, setAside: dropped.length };
}

/** At import time: a rated match this result would duplicate, if any. */
export async function existingResultFor(input: {
  readonly teamA: readonly string[];
  readonly teamB: readonly string[];
  readonly sets: readonly { readonly a: number; readonly b: number }[];
  readonly playedAt: Date;
}): Promise<ResultCandidate | undefined> {
  const key = resultKey(input);
  const candidates = await loadRatedResults([...input.teamA, ...input.teamB]);
  return candidates.find(
    (candidate) =>
      resultKey(candidate) === key &&
      sameOccasion(candidate.occurredAt, input.playedAt),
  );
}
