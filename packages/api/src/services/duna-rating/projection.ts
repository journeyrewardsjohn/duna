/**
 * Duna Rating projection: replay every rated match in time order and write
 * the ratings and rating events that follow.
 *
 * - Players enter the pool at the level of the first verified event they
 *   played (imported results carry their event's level), or at their
 *   onboarding prior, or at the unknown-player prior. A world-ranked player
 *   enters at the elite level.
 * - A level is a starting point only; results decide from there.
 * - Each distinct professional main draw a player reaches steps them up a
 *   little, once per event and capped (`applyMainDrawAppearance`);
 *   qualifiers add nothing beyond their results.
 * - Time away ages a rating (`ageRating`): before a returning player's next
 *   result, and when a rating is read. Each row keeps the state as of the
 *   last result and when that was, so ageing never compounds.
 * - The replay is a function of the evidence alone, so running it twice ends
 *   where running it once does. `replayDunaRating` is pure; the loader and
 *   the writer around it touch the database.
 */
import {
  auditLog,
  getDatabase,
  getTransactionalDatabase,
  importSources,
  importedMatches,
  matches,
  people,
  professionalEvents,
  ratingEvents,
  ratingLevelUps,
  ratings,
  teamMembers,
  worldRankings,
} from "@duna/db";
import {
  competitionLevelForEvent,
  isProFeed,
  proEventKey,
  profilePrior,
  rateDoublesMatch,
  rateDoublesPerformance,
  ratingForUnknownEntry,
  ratingForVerifiedLevel,
  ageRating,
  agedDisplay,
  applyMainDrawAppearance,
  applyProfilePrior,
  createMainDrawTracker,
  drawRoundOf,
  proEventKeyFor,
  type CompetitionLevel,
  type MatchRatingResult,
  type ProEventResult,
  type ProfilePrior,
  type RatingState,
} from "@duna/rating";
import { proTourStartingInputs } from "@duna/core";
import { and, eq, inArray, isNotNull, isNull, ne, or } from "drizzle-orm";
import { stableHash } from "../../canonical";

const DISCIPLINE = "beach-2s" as const;
const WEEK_MS = 7 * 24 * 60 * 60_000;

export interface ReplayEvidence {
  readonly setScores: readonly { readonly a: number; readonly b: number }[];
  readonly actualTeamA: number;
  readonly pointShareTeamA: number;
  readonly marginMultiplier: number;
  readonly repeatOpponentWeight?: number;
}

export interface ReplayMatch {
  readonly id: string;
  readonly occurredAt: Date;
  readonly teamAIds: readonly [string, string];
  readonly teamBIds: readonly [string, string];
  /** False for a result held back (disputed, voided): it rates nobody. */
  readonly eligible: boolean;
  readonly evidence: ReplayEvidence;
  readonly verificationWeightBps: number;
  readonly level?: CompetitionLevel;
  /** The professional event and draw, for main-draw experience. */
  readonly proEvent?: ProEventResult;
}

export interface ReplayInput {
  readonly matches: readonly ReplayMatch[];
  /** World-ranked players: verified elite from the start. */
  readonly eliteEntries: ReadonlySet<string>;
  readonly profilePriors: ReadonlyMap<string, ProfilePrior>;
  readonly now: Date;
}

export interface ReplayState {
  readonly state: RatingState;
  readonly windowStart: Date;
  /** When the last confirmed result was played; absent before the first. */
  readonly lastResultAt?: Date;
  readonly peak: number;
  readonly sequence: number;
  /** Main-draw experience added so far, and the events it came from. */
  readonly mainDraw?: {
    readonly awarded: number;
    readonly events: ReadonlySet<string>;
  };
}

export interface ReplayEvent {
  readonly personId: string;
  readonly matchId: string;
  readonly sequence: number;
  readonly before: RatingState;
  readonly after: RatingState;
  readonly explanation: MatchRatingResult["updates"][number]["explanation"] & {
    /** Display points this match's main-draw appearance added first. */
    readonly mainDrawStep?: number;
  };
  readonly verificationWeightBps: number;
  readonly createdAt: Date;
}

export interface ReplayResult {
  readonly states: ReadonlyMap<string, ReplayState>;
  readonly events: readonly ReplayEvent[];
}

/** Where a person starts: verified level, else onboarding prior, else unknown. */
function entryState(
  personId: string,
  level: CompetitionLevel | undefined,
  input: ReplayInput,
): RatingState {
  if (input.eliteEntries.has(personId)) {
    return ratingForVerifiedLevel({ playerId: personId, level: "elite" });
  }
  if (level) return ratingForVerifiedLevel({ playerId: personId, level });
  const prior = input.profilePriors.get(personId);
  const unknown = ratingForUnknownEntry(personId);
  return prior ? applyProfilePrior({ state: unknown, prior }) : unknown;
}

/** Recovers a repeat-opponent count from the weight stored with a result. */
function meetingsFromWeight(weight: number | undefined): number | undefined {
  return weight && weight > 0
    ? Math.max(0, Math.round(1 / weight ** 2) - 1)
    : undefined;
}

export function replayDunaRating(input: ReplayInput): ReplayResult {
  const states = new Map<string, ReplayState>();
  const events: ReplayEvent[] = [];
  const firstAt = input.matches[0]?.occurredAt ?? input.now;
  const seed = (personId: string, state: RatingState, at: Date) => {
    const entry = { state, windowStart: at, peak: state.display, sequence: 0 };
    states.set(personId, entry);
    return entry;
  };
  for (const personId of input.eliteEntries) {
    seed(personId, entryState(personId, undefined, input), firstAt);
  }
  const stateAt = (
    personId: string,
    occurredAt: Date,
    level: CompetitionLevel | undefined,
  ): ReplayState => {
    const existing = states.get(personId);
    if (!existing) {
      return seed(personId, entryState(personId, level, input), occurredAt);
    }
    // Time away since the last result ages the rating before this one.
    const aged = existing.lastResultAt
      ? ageRating(existing.state, {
          lastResultAt: existing.lastResultAt,
          at: occurredAt,
        })
      : existing.state;
    const windowOver =
      occurredAt.getTime() - existing.windowStart.getTime() >= WEEK_MS;
    if (aged === existing.state && !windowOver) return existing;
    const next = {
      ...existing,
      state: windowOver ? { ...aged, weeklyPositiveDisplayGain: 0 } : aged,
      windowStart: windowOver ? occurredAt : existing.windowStart,
    };
    states.set(personId, next);
    return next;
  };
  const mainDraw = createMainDrawTracker();
  const mainDrawSteps = new Map<string, number>();
  /** A player's first main-draw appearance at an event steps them up once. */
  const reachMainDraw = (personId: string, eventKey: string) => {
    const current = states.get(personId)!;
    const record = current.mainDraw ?? { awarded: 0, events: new Set() };
    if (record.events.has(eventKey)) return;
    const next = applyMainDrawAppearance({
      state: current.state,
      awarded: record.awarded,
    });
    const step = Math.round((next.awarded - record.awarded) * 1e6) / 1e6;
    if (step > 0) mainDrawSteps.set(personId, step);
    states.set(personId, {
      ...current,
      state: next.state,
      peak: Math.max(current.peak, next.state.display),
      mainDraw: {
        awarded: next.awarded,
        events: new Set([...record.events, eventKey]),
      },
    });
  };
  for (const match of input.matches) {
    if (!match.eligible) continue;
    const at = match.occurredAt;
    for (const id of [...match.teamAIds, ...match.teamBIds]) {
      stateAt(id, at, match.level);
    }
    mainDrawSteps.clear();
    if (
      match.proEvent &&
      mainDraw.isMainDraw({
        event: match.proEvent,
        occurredAt: at,
        teamA: match.teamAIds,
        teamB: match.teamBIds,
      })
    ) {
      for (const id of [...match.teamAIds, ...match.teamBIds]) {
        reachMainDraw(id, match.proEvent.eventKey);
      }
    }
    const [a1, a2] = match.teamAIds.map((id) => states.get(id)!) as [
      ReplayState,
      ReplayState,
    ];
    const [b1, b2] = match.teamBIds.map((id) => states.get(id)!) as [
      ReplayState,
      ReplayState,
    ];
    const teamA = [{ state: a1.state }, { state: a2.state }] as const;
    const teamB = [{ state: b1.state }, { state: b2.state }] as const;
    const verificationWeight = match.verificationWeightBps / 10_000;
    const result =
      match.evidence.setScores.length > 0
        ? rateDoublesMatch({
            teamA,
            teamB,
            setScores: match.evidence.setScores,
            verificationWeight,
            previousPairMeetingsInWindow: meetingsFromWeight(
              match.evidence.repeatOpponentWeight,
            ),
          })
        : rateDoublesPerformance({
            teamA,
            teamB,
            actualTeamA: match.evidence.actualTeamA,
            pointShareTeamA: match.evidence.pointShareTeamA,
            marginMultiplier: match.evidence.marginMultiplier,
            verificationWeight,
            ...(match.evidence.repeatOpponentWeight === undefined
              ? {}
              : { repeatOpponentWeight: match.evidence.repeatOpponentWeight }),
          });
    for (const update of result.updates) {
      const current = states.get(update.playerId)!;
      const sequence = current.sequence + 1;
      states.set(update.playerId, {
        ...current,
        state: update.after,
        peak: Math.max(current.peak, update.after.display),
        sequence,
        lastResultAt: at,
      });
      const mainDrawStep = mainDrawSteps.get(update.playerId);
      events.push({
        personId: update.playerId,
        matchId: match.id,
        sequence,
        before: update.before,
        after: update.after,
        explanation: mainDrawStep
          ? { ...update.explanation, mainDrawStep }
          : update.explanation,
        verificationWeightBps: match.verificationWeightBps,
        createdAt: at,
      });
    }
  }
  // Someone who told us their level but has no result yet starts there.
  for (const [personId] of input.profilePriors) {
    if (!states.has(personId)) {
      seed(personId, entryState(personId, undefined, input), input.now);
    }
  }
  return { states, events };
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function setScoresOf(value: unknown) {
  return Array.isArray(value)
    ? value.flatMap((score) => {
        const row = recordValue(score);
        const a = finiteNumber(row.a);
        const b = finiteNumber(row.b);
        return a !== undefined &&
          b !== undefined &&
          Number.isSafeInteger(a) &&
          Number.isSafeInteger(b)
          ? [{ a, b }]
          : [];
      })
    : [];
}

/**
 * Names of events a professional feed lists (bvbinfo, AVP, FIVB, and the
 * professional events table), normalised. A legacy-archive event counts as
 * professional only when its name is among them.
 */
export async function professionalEventKeys(): Promise<Set<string>> {
  const database = getDatabase();
  const [imported, events] = await Promise.all([
    database
      .selectDistinct({
        title: importedMatches.title,
        source: importSources.slug,
      })
      .from(importedMatches)
      .innerJoin(importSources, eq(importSources.id, importedMatches.sourceId)),
    database
      .selectDistinct({ name: professionalEvents.name })
      .from(professionalEvents),
  ]);
  return new Set([
    ...imported
      .filter((row) => isProFeed(row.source))
      .map((row) => proEventKey(row.title)),
    ...events.map((row) => proEventKey(row.name)),
  ]);
}

type LevelRow = {
  readonly source: string;
  readonly title: string;
  readonly roundLabel: string | null;
  readonly category: string | null;
};

function levelOf(
  row: LevelRow,
  verification: string | null,
  proEvents: ReadonlySet<string>,
): CompetitionLevel | undefined {
  return competitionLevelForEvent({
    ...row,
    verification,
    corroboratedProEvent: proEvents.has(proEventKey(row.title)),
  });
}

/** The professional event an imported result was played at, and its draw. */
export interface ImportedEvent {
  readonly title: string;
  readonly eventLevel: CompetitionLevel;
  readonly round: ProEventResult["round"];
}

/**
 * The level each rated result was played at, keyed by Duna match id: from
 * the import record that points at the match; else the import record the
 * match was created from (`format.importedMatchId`); else the match's own
 * verification (imported-professional is pro). Results at a professional
 * event also carry the event and its draw (main, qualifier or unlabelled).
 */
export async function importedMatchLevels(): Promise<
  Map<
    string,
    { readonly level?: CompetitionLevel; readonly event?: ImportedEvent }
  >
> {
  const database = getDatabase();
  const [rated, importRows, proEvents] = await Promise.all([
    database
      .select({
        id: matches.id,
        verification: matches.verification,
        format: matches.format,
      })
      .from(matches)
      .where(isNotNull(matches.ratingAppliedAt)),
    database
      .select({
        id: importedMatches.id,
        matchId: importedMatches.canonicalMatchId,
        source: importSources.slug,
        title: importedMatches.title,
        roundLabel: importedMatches.roundLabel,
        category: professionalEvents.category,
        importState: importedMatches.importState,
        duplicateOf: importedMatches.possibleDuplicateOfId,
      })
      .from(importedMatches)
      .innerJoin(importSources, eq(importSources.id, importedMatches.sourceId))
      .leftJoin(
        professionalEvents,
        and(
          eq(professionalEvents.sourceId, importedMatches.sourceId),
          eq(
            professionalEvents.externalEventId,
            importedMatches.externalEventId,
          ),
        ),
      )
      .where(isNotNull(importedMatches.canonicalMatchId)),
    professionalEventKeys(),
  ]);
  const byMatch = new Map<string, LevelRow>();
  const byImport = new Map<string, LevelRow>();
  for (const row of [...importRows].sort((left, right) =>
    left.id.localeCompare(right.id),
  )) {
    byImport.set(row.id, row);
    if (row.matchId && !byMatch.has(row.matchId)) byMatch.set(row.matchId, row);
  }
  // A copy of the same match set aside as a duplicate may name the round
  // where the kept copy does not (bvbinfo labels rounds, the legacy archive
  // does not): the kept match takes its draw from that copy. A qualifier
  // label wins over a main-draw one.
  const drawFromDuplicates = new Map<string, ProEventResult["round"]>();
  for (const row of importRows) {
    if (row.importState !== "duplicate" || !row.duplicateOf) continue;
    const keptMatch = importRows.find(
      (candidate) => candidate.id === row.duplicateOf,
    )?.matchId;
    const round = drawRoundOf(row.roundLabel);
    if (!keptMatch || round === "unlabelled") continue;
    if (drawFromDuplicates.get(keptMatch) !== "qualifier") {
      drawFromDuplicates.set(keptMatch, round);
    }
  }
  const levels = new Map<
    string,
    { readonly level?: CompetitionLevel; readonly event?: ImportedEvent }
  >();
  for (const match of rated) {
    const fromFormat = (match.format as { importedMatchId?: unknown })
      .importedMatchId;
    const row =
      byMatch.get(match.id) ??
      (typeof fromFormat === "string" ? byImport.get(fromFormat) : undefined);
    const level = row
      ? levelOf(row, match.verification, proEvents)
      : competitionLevelForEvent({ verification: match.verification });
    const eventLevel = row
      ? levelOf({ ...row, roundLabel: null }, match.verification, proEvents)
      : undefined;
    const ownRound = row ? drawRoundOf(row.roundLabel) : "unlabelled";
    const round =
      ownRound === "unlabelled"
        ? (drawFromDuplicates.get(match.id) ?? ownRound)
        : ownRound;
    const event =
      row && (eventLevel === "elite" || eventLevel === "pro")
        ? { title: row.title, eventLevel, round }
        : undefined;
    if (level || event) {
      levels.set(match.id, {
        ...(level ? { level } : {}),
        ...(event ? { event } : {}),
      });
    }
  }
  return levels;
}

/** The level of one imported result, from its staged import row. */
export async function importedResultLevel(
  importedMatchId: string,
): Promise<CompetitionLevel | undefined> {
  const [row] = await getDatabase()
    .select({
      source: importSources.slug,
      title: importedMatches.title,
      roundLabel: importedMatches.roundLabel,
      category: professionalEvents.category,
    })
    .from(importedMatches)
    .innerJoin(importSources, eq(importSources.id, importedMatches.sourceId))
    .leftJoin(
      professionalEvents,
      and(
        eq(professionalEvents.sourceId, importedMatches.sourceId),
        eq(professionalEvents.externalEventId, importedMatches.externalEventId),
      ),
    )
    .where(eq(importedMatches.id, importedMatchId))
    .limit(1);
  return row ? levelOf(row, null, await professionalEventKeys()) : undefined;
}

/** Onboarding priors for everyone who told us their level. */
export async function loadProfilePriors(
  personIds?: readonly string[],
): Promise<Map<string, ProfilePrior>> {
  const rows = await getDatabase()
    .select({
      id: people.id,
      experience: people.playingExperience,
      yearsPlaying: people.yearsPlaying,
      proTours: people.proTours,
    })
    .from(people)
    .where(
      and(
        isNull(people.demoOrganizationId),
        or(
          ne(people.playingExperience, "not-set"),
          isNotNull(people.yearsPlaying),
        ),
        personIds ? inArray(people.id, [...personIds]) : undefined,
      ),
    );
  const priors = new Map<string, ProfilePrior>();
  for (const row of rows) {
    const prior = profilePriorOf(row);
    if (prior) priors.set(row.id, prior);
  }
  return priors;
}

export function profilePriorOf(row: {
  readonly experience: string;
  readonly yearsPlaying: number | null;
  readonly proTours: readonly {
    readonly tourId: string;
    readonly discipline: "beach" | "indoor";
  }[];
}): ProfilePrior | undefined {
  const level =
    row.experience === "professional" ||
    row.experience === "collegiate" ||
    row.experience === "local-tournaments" ||
    row.experience === "pickup"
      ? row.experience
      : "not-set";
  if (level === "not-set" && row.yearsPlaying === null) return undefined;
  return profilePrior({
    level,
    yearsPlaying: row.yearsPlaying,
    ...proTourStartingInputs(row.proTours),
  });
}

/** World-ranked players (the latest top 200 per gender). */
async function worldRankedPeople(): Promise<Set<string>> {
  const rows = await getDatabase()
    .select({
      rankingDate: worldRankings.rankingDate,
      genderCategory: worldRankings.genderCategory,
      rank: worldRankings.rank,
      personId: worldRankings.personId,
    })
    .from(worldRankings)
    .where(
      and(
        isNotNull(worldRankings.personId),
        inArray(worldRankings.genderCategory, ["men", "women"]),
      ),
    );
  const ranked = new Set<string>();
  for (const gender of ["men", "women"] as const) {
    const latest = rows
      .filter((row) => row.genderCategory === gender)
      .reduce(
        (max, row) => (row.rankingDate > max ? row.rankingDate : max),
        "",
      );
    const seen = new Set<string>();
    for (const row of rows
      .filter(
        (candidate) =>
          candidate.genderCategory === gender &&
          candidate.rankingDate === latest &&
          candidate.personId,
      )
      .sort(
        (left, right) =>
          left.rank - right.rank ||
          (left.personId ?? "").localeCompare(right.personId ?? ""),
      )) {
      if (!row.personId || seen.has(row.personId)) continue;
      seen.add(row.personId);
      ranked.add(row.personId);
      if (seen.size >= 200) break;
    }
  }
  return ranked;
}

export interface LoadedReplay {
  readonly input: ReplayInput;
  readonly skipped: number;
  readonly evidenceBackfills: readonly {
    readonly matchId: string;
    readonly evidence: Record<string, unknown>;
  }[];
}

/** What a stored result is worth to the rating, from its evidence. */
export function replayEvidenceOf(
  stored: Record<string, unknown>,
  fallback: Record<string, unknown> = {},
): ReplayEvidence | undefined {
  const actualTeamA =
    finiteNumber(stored.actualTeamA) ?? finiteNumber(fallback.actualResult);
  const pointShareTeamA =
    finiteNumber(stored.pointShareTeamA) ?? finiteNumber(fallback.pointShare);
  const marginMultiplier =
    finiteNumber(stored.marginMultiplier) ??
    finiteNumber(fallback.marginMultiplier);
  const repeatOpponentWeight =
    finiteNumber(stored.repeatOpponentWeight) ??
    finiteNumber(fallback.repeatOpponentWeight);
  if (
    actualTeamA === undefined ||
    pointShareTeamA === undefined ||
    marginMultiplier === undefined
  ) {
    return undefined;
  }
  return {
    setScores: setScoresOf(stored.setScores),
    actualTeamA,
    pointShareTeamA,
    marginMultiplier,
    ...(repeatOpponentWeight === undefined ? {} : { repeatOpponentWeight }),
  };
}

export async function loadReplayInput(now: Date): Promise<LoadedReplay> {
  const database = getDatabase();
  const occurredAtFor = (match: {
    readonly completedAt: Date | null;
    readonly scheduledAt: Date | null;
    readonly ratingAppliedAt: Date | null;
  }): Date =>
    match.completedAt ?? match.scheduledAt ?? match.ratingAppliedAt ?? now;
  const rows = (
    await database
      .select({
        id: matches.id,
        teamAId: matches.teamAId,
        teamBId: matches.teamBId,
        ratingEligible: matches.ratingEligible,
        ratingEvidence: matches.ratingEvidence,
        verificationWeightBps: matches.verificationWeightBps,
        completedAt: matches.completedAt,
        scheduledAt: matches.scheduledAt,
        ratingAppliedAt: matches.ratingAppliedAt,
      })
      .from(matches)
      .where(isNotNull(matches.ratingAppliedAt))
  ).sort(
    (left, right) =>
      occurredAtFor(left).getTime() - occurredAtFor(right).getTime() ||
      left.id.localeCompare(right.id),
  );
  const teamIds = [
    ...new Set(
      rows.flatMap((row) =>
        [row.teamAId, row.teamBId].filter((id): id is string => Boolean(id)),
      ),
    ),
  ];
  const matchIds = rows.map((row) => row.id);
  const [memberRows, storedEvents, levels, eliteEntries, profilePriors] =
    await Promise.all([
      teamIds.length
        ? database
            .select({
              teamId: teamMembers.teamId,
              personId: teamMembers.personId,
            })
            .from(teamMembers)
            .where(inArray(teamMembers.teamId, teamIds))
        : Promise.resolve([]),
      matchIds.length
        ? database
            .select({
              matchId: ratingEvents.matchId,
              personId: ratingEvents.personId,
              explanation: ratingEvents.explanation,
              verificationWeightBps: ratingEvents.verificationWeightBps,
            })
            .from(ratingEvents)
            .where(eq(ratingEvents.discipline, DISCIPLINE))
        : Promise.resolve([]),
      importedMatchLevels(),
      worldRankedPeople(),
      loadProfilePriors(),
    ]);
  const membersByTeam = new Map<string, string[]>();
  // Sorted by person id: nothing about a rating may depend on row order.
  for (const member of [...memberRows].sort((left, right) =>
    left.personId.localeCompare(right.personId),
  )) {
    const list = membersByTeam.get(member.teamId) ?? [];
    list.push(member.personId);
    membersByTeam.set(member.teamId, list);
  }
  const eventsByMatch = new Map<string, (typeof storedEvents)[number][]>();
  for (const event of storedEvents) {
    const list = eventsByMatch.get(event.matchId) ?? [];
    list.push(event);
    eventsByMatch.set(event.matchId, list);
  }
  let skipped = 0;
  const replayMatches: ReplayMatch[] = [];
  const evidenceBackfills: LoadedReplay["evidenceBackfills"][number][] = [];
  for (const row of rows) {
    if (!row.teamAId || !row.teamBId) continue;
    const teamAIds = membersByTeam.get(row.teamAId) ?? [];
    const teamBIds = membersByTeam.get(row.teamBId) ?? [];
    if (teamAIds.length !== 2 || teamBIds.length !== 2) {
      skipped += 1;
      continue;
    }
    const stored = recordValue(row.ratingEvidence);
    const prior = (eventsByMatch.get(row.id) ?? []).find((event) =>
      teamAIds.includes(event.personId),
    );
    const evidence = replayEvidenceOf(stored, recordValue(prior?.explanation));
    if (!evidence) {
      skipped += 1;
      continue;
    }
    if (!row.ratingEvidence) {
      evidenceBackfills.push({
        matchId: row.id,
        evidence: { ...stored, ...evidence },
      });
    }
    const { level, event } = levels.get(row.id) ?? {};
    const occurredAt = occurredAtFor(row);
    replayMatches.push({
      id: row.id,
      occurredAt,
      teamAIds: teamAIds as unknown as [string, string],
      teamBIds: teamBIds as unknown as [string, string],
      eligible: row.ratingEligible,
      evidence,
      verificationWeightBps:
        row.verificationWeightBps ?? prior?.verificationWeightBps ?? 10_000,
      ...(level ? { level } : {}),
      ...(event
        ? {
            proEvent: {
              eventKey: proEventKeyFor(event.title, occurredAt),
              eventLevel: event.eventLevel,
              round: event.round,
            },
          }
        : {}),
    });
  }
  return {
    input: { matches: replayMatches, eliteEntries, profilePriors, now },
    skipped,
    evidenceBackfills,
  };
}

function chunks<T>(rows: readonly T[], size = 500): T[][] {
  const out: T[][] = [];
  for (let offset = 0; offset < rows.length; offset += size) {
    out.push(rows.slice(offset, offset + size));
  }
  return out;
}

/**
 * Rebuilds the whole Duna Rating projection in one transaction batch.
 * Levels already reached are recorded without a push, so a recalibration
 * never sends a wave of level-up notices.
 */
export async function rebuildDunaRatingProjection(input: {
  readonly actorPersonId?: string;
  readonly reason: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}) {
  const loaded = await loadReplayInput(input.now);
  const result = replayDunaRating(loaded.input);
  const projected = [...result.states.values()].map((entry) => ({
    personId: entry.state.playerId,
    discipline: DISCIPLINE,
    mu: entry.state.mu,
    phi: entry.state.phi,
    sigma: entry.state.sigma,
    display: entry.state.display,
    confidence: entry.state.confidence,
    current52WeekPeak: entry.peak,
    ratedMatches: entry.state.ratedMatches,
    weeklyPositiveDisplayGain: entry.state.weeklyPositiveDisplayGain,
    weeklyGainWindowStart: entry.windowStart,
    lastResultAt: entry.lastResultAt ?? null,
    updatedAt: input.now,
  }));
  const eventRows = result.events.map((event) => ({
    personId: event.personId,
    matchId: event.matchId,
    discipline: DISCIPLINE,
    sequence: event.sequence,
    before: event.before as unknown as Record<string, number | string>,
    after: event.after as unknown as Record<string, number | string>,
    explanation: event.explanation as unknown as Record<
      string,
      number | string | boolean
    >,
    verificationWeightBps: event.verificationWeightBps,
    createdAt: event.createdAt,
  }));
  const reached = projected.flatMap((row) =>
    [3, 4, 5, 6, 7]
      .filter((level) => row.display >= level)
      .map((level) => ({
        personId: row.personId,
        discipline: DISCIPLINE,
        level,
        source: "recalibration",
        reachedAt: input.now,
      })),
  );
  const ratedMatches = new Set(result.events.map((event) => event.matchId));
  // One transaction over the pooled connection: the replay writes several
  // megabytes of events, more than one HTTP request should carry.
  await getTransactionalDatabase().transaction(async (tx) => {
    await tx
      .delete(ratingEvents)
      .where(eq(ratingEvents.discipline, DISCIPLINE));
    await tx.delete(ratings).where(eq(ratings.discipline, DISCIPLINE));
    for (const backfill of loaded.evidenceBackfills) {
      await tx
        .update(matches)
        .set({ ratingEvidence: backfill.evidence })
        .where(eq(matches.id, backfill.matchId));
    }
    for (const rows of chunks(projected)) {
      await tx.insert(ratings).values(rows);
    }
    for (const rows of chunks(eventRows)) {
      await tx.insert(ratingEvents).values(rows);
    }
    for (const rows of chunks(reached)) {
      await tx.insert(ratingLevelUps).values(rows).onConflictDoNothing();
    }
    await tx.insert(auditLog).values({
      actorPersonId: input.actorPersonId ?? null,
      actorType: input.actorPersonId ? "person" : "system",
      action: "rating.projection.rebuilt",
      entityType: "rating-projection",
      entityId: DISCIPLINE,
      afterHash: stableHash({
        matches: ratedMatches.size,
        events: eventRows.length,
        players: projected.length,
        worldRanked: loaded.input.eliteEntries.size,
        profilePriors: loaded.input.profilePriors.size,
        skipped: loaded.skipped,
      }),
      reason: input.reason,
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    });
  });
  return {
    matches: ratedMatches.size,
    players: projected.length,
    events: eventRows.length,
    professionalSeeds: loaded.input.eliteEntries.size,
    profilePriors: loaded.input.profilePriors.size,
    skipped: loaded.skipped,
  };
}

/**
 * What the projection would be with some results changed, without writing
 * anything: each changed match gets new evidence, or none (it no longer
 * counts). Used to preview a Super Admin result edit.
 */
export async function previewDunaRatingProjection(input: {
  readonly now: Date;
  readonly overrides: ReadonlyMap<string, ReplayEvidence | "void">;
  readonly personIds: readonly string[];
}): Promise<
  Map<string, { readonly display: number; readonly ratedMatches: number }>
> {
  const loaded = await loadReplayInput(input.now);
  const replayMatches = loaded.input.matches.map((match) => {
    const override = input.overrides.get(match.id);
    if (!override) return match;
    if (override === "void") return { ...match, eligible: false };
    return { ...match, eligible: true, evidence: override };
  });
  const result = replayDunaRating({ ...loaded.input, matches: replayMatches });
  const out = new Map<string, { display: number; ratedMatches: number }>();
  for (const personId of input.personIds) {
    const entry = result.states.get(personId);
    if (entry) {
      out.set(personId, {
        display: agedDisplay(
          entry.state.display,
          entry.lastResultAt,
          input.now,
        ),
        ratedMatches: entry.state.ratedMatches,
      });
    }
  }
  return out;
}

/** Each person's Duna Rating as it reads now, with time away applied. */
export async function currentDunaRatings(
  personIds: readonly string[],
  now: Date = new Date(),
): Promise<Map<string, number>> {
  if (personIds.length === 0) return new Map();
  const rows = await getDatabase()
    .select({
      personId: ratings.personId,
      display: ratings.display,
      lastResultAt: ratings.lastResultAt,
    })
    .from(ratings)
    .where(
      and(
        inArray(ratings.personId, [...personIds]),
        eq(ratings.discipline, DISCIPLINE),
      ),
    );
  return new Map(
    rows.map((row) => [
      row.personId,
      agedDisplay(row.display, row.lastResultAt, now),
    ]),
  );
}
