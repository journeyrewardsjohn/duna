/**
 * Super Admin result edits: change or void the result of any match, even
 * one confirmed long ago (a dispute raised later in support, a wrong import).
 *
 * - `previewMatchResultEdit` replays the Duna Rating with the change and
 *   writes nothing, so the effect on every player is seen before saving.
 * - `editMatchResult` / `voidMatchResult` write the new result, a
 *   `match_result_corrections` row with exactly what it was and what it
 *   became, and an audit row, in one batch; mark the match corrected;
 *   replay the projection; then tell every participant (and a junior's
 *   verified guardians) the old score, the new one and how their rating
 *   moved. A level crossed on the way up is celebrated once.
 * - A Duna Live tournament match goes through the event's own corrections
 *   (services/live/corrections.ts), so its bracket stays consistent; that
 *   path sends its own notices.
 * - A repeated idempotency key returns the first outcome and changes
 *   nothing.
 */
import {
  auditLog,
  divisions,
  eventTypes,
  getDatabase,
  matchHistoryDisputes,
  matchResultCorrections,
  matches,
  people,
  programs,
  sessions,
  teamMembers,
  venues,
} from "@duna/db";
import { performanceEvidenceFromSetScores } from "@duna/rating";
import { and, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { stableHash } from "../../canonical";
import { applyCorrection, previewCorrection } from "../live/corrections";
import { celebrateLevelUps } from "./level-ups";
import {
  ratingWords,
  scoreWords,
  sendDunaRatingNotices,
  type DunaRatingNotice,
} from "./notices";
import {
  currentDunaRatings,
  previewDunaRatingProjection,
  rebuildDunaRatingProjection,
  type ReplayEvidence,
} from "./projection";

export class MatchResultEditError extends Error {
  constructor(
    readonly code:
      | "NOT_FOUND"
      | "INVALID_SCORE"
      | "NOT_DOUBLES"
      | "LIVE_NEEDS_REVIEW"
      | "ALREADY_VOID",
    message: string,
  ) {
    super(message);
    this.name = "MatchResultEditError";
  }
}

export type SetScores = readonly { readonly a: number; readonly b: number }[];

interface MatchContext {
  readonly match: typeof matches.$inferSelect;
  readonly teamAIds: readonly string[];
  readonly teamBIds: readonly string[];
  readonly names: ReadonlyMap<string, string>;
  readonly sets: SetScores;
  /** The club that runs the event, when this is a Duna Live match. */
  readonly liveOrganizationId?: string;
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function setsOf(value: unknown): SetScores {
  return Array.isArray(value)
    ? value.flatMap((entry) => {
        const row = recordValue(entry);
        return typeof row.a === "number" && typeof row.b === "number"
          ? [{ a: row.a, b: row.b }]
          : [];
      })
    : [];
}

/** The score a match carries today: rating evidence, else the import. */
function storedSets(match: typeof matches.$inferSelect): SetScores {
  const evidence = setsOf(recordValue(match.ratingEvidence).setScores);
  return evidence.length > 0
    ? evidence
    : setsOf(recordValue(match.format).sets);
}

async function loadMatchContext(matchId: string): Promise<MatchContext> {
  const database = getDatabase();
  const match = await database.query.matches.findFirst({
    where: eq(matches.id, matchId),
  });
  if (!match?.teamAId || !match.teamBId) {
    throw new MatchResultEditError("NOT_FOUND", "This match was not found.");
  }
  const members = await database
    .select({
      teamId: teamMembers.teamId,
      personId: teamMembers.personId,
      name: people.displayName,
    })
    .from(teamMembers)
    .innerJoin(people, eq(people.id, teamMembers.personId))
    .where(inArray(teamMembers.teamId, [match.teamAId, match.teamBId]));
  let liveOrganizationId: string | undefined;
  if (match.divisionId && match.bracketId) {
    const [row] = await database
      .select({
        organizationId: sql<
          string | null
        >`coalesce(${programs.organizationId}, ${eventTypes.organizationId}, ${venues.organizationId})`,
      })
      .from(divisions)
      .innerJoin(sessions, eq(divisions.sessionId, sessions.id))
      .leftJoin(programs, eq(sessions.programId, programs.id))
      .leftJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
      .leftJoin(venues, eq(sessions.venueId, venues.id))
      .where(eq(divisions.id, match.divisionId))
      .limit(1);
    liveOrganizationId = row?.organizationId ?? undefined;
  }
  return {
    match,
    teamAIds: members
      .filter((row) => row.teamId === match.teamAId)
      .map((row) => row.personId),
    teamBIds: members
      .filter((row) => row.teamId === match.teamBId)
      .map((row) => row.personId),
    names: new Map(members.map((row) => [row.personId, row.name])),
    sets: storedSets(match),
    ...(liveOrganizationId ? { liveOrganizationId } : {}),
  };
}

/** Validates a corrected score and works out what it is worth. */
export function evidenceForSets(
  sets: SetScores,
  winner?: "A" | "B",
): ReplayEvidence {
  let performance: ReturnType<typeof performanceEvidenceFromSetScores>;
  try {
    performance = performanceEvidenceFromSetScores(sets);
  } catch (error) {
    throw new MatchResultEditError(
      "INVALID_SCORE",
      error instanceof Error
        ? `${error.message}.`
        : "The score must have a set winner.",
    );
  }
  const won = sets.filter((set) => set.a > set.b).length;
  const lost = sets.filter((set) => set.b > set.a).length;
  const scoreWinner = won > lost ? "A" : "B";
  if (winner && winner !== scoreWinner) {
    throw new MatchResultEditError(
      "INVALID_SCORE",
      `The sets say team ${scoreWinner} won, not team ${winner}.`,
    );
  }
  return {
    setScores: sets.map((set) => ({ a: set.a, b: set.b })),
    actualTeamA: performance.actualTeamA,
    pointShareTeamA: performance.pointShareTeamA,
    marginMultiplier: performance.marginMultiplier,
  };
}

function participantsOf(context: MatchContext) {
  return [
    ...context.teamAIds.map((personId) => ({ personId, team: "A" as const })),
    ...context.teamBIds.map((personId) => ({ personId, team: "B" as const })),
  ].map((row) => ({ ...row, name: context.names.get(row.personId) ?? "" }));
}

export interface MatchResultEditPreview {
  readonly matchId: string;
  readonly live: boolean;
  readonly before: { readonly sets: SetScores; readonly status: string };
  readonly after: { readonly sets: SetScores | null; readonly void: boolean };
  readonly participants: readonly {
    readonly personId: string;
    readonly name: string;
    readonly team: "A" | "B";
    readonly current: number | null;
    readonly projected: number | null;
  }[];
}

export async function previewMatchResultEdit(input: {
  readonly matchId: string;
  readonly change:
    | {
        readonly kind: "edit";
        readonly sets: SetScores;
        readonly winner?: "A" | "B";
      }
    | { readonly kind: "void" };
  readonly now: Date;
}): Promise<MatchResultEditPreview> {
  const context = await loadMatchContext(input.matchId);
  const evidence =
    input.change.kind === "edit"
      ? evidenceForSets(input.change.sets, input.change.winner)
      : undefined;
  const participants = participantsOf(context);
  const personIds = participants.map((row) => row.personId);
  const doubles =
    context.teamAIds.length === 2 && context.teamBIds.length === 2;
  const [current, projected] = await Promise.all([
    currentDunaRatings(personIds, input.now),
    doubles
      ? previewDunaRatingProjection({
          now: input.now,
          overrides: new Map([[input.matchId, evidence ?? ("void" as const)]]),
          personIds,
        })
      : Promise.resolve(new Map<string, { display: number }>()),
  ]);
  return {
    matchId: input.matchId,
    live: Boolean(context.liveOrganizationId),
    before: { sets: context.sets, status: context.match.status },
    after: {
      sets: evidence?.setScores ?? null,
      void: input.change.kind === "void",
    },
    participants: participants.map((row) => ({
      ...row,
      current: current.get(row.personId) ?? null,
      projected:
        projected.get(row.personId)?.display ??
        current.get(row.personId) ??
        null,
    })),
  };
}

export interface MatchResultEditOutcome {
  readonly correctionId: string;
  readonly matchId: string;
  readonly action: "edit" | "void";
  readonly via: "duna-rating" | "duna-live";
  readonly before: { readonly sets: SetScores; readonly status: string };
  readonly after: { readonly sets: SetScores | null; readonly status: string };
  readonly ratingEffect: readonly {
    readonly personId: string;
    readonly before: number | null;
    readonly after: number | null;
  }[];
  readonly notified: number;
  readonly replayed: boolean;
}

interface EditCommon {
  readonly actorPersonId: string;
  readonly matchId: string;
  readonly reason: string;
  readonly idempotencyKey: string;
  readonly notify: boolean;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}

async function existingOutcome(
  input: EditCommon,
): Promise<MatchResultEditOutcome | undefined> {
  const [row] = await getDatabase()
    .select()
    .from(matchResultCorrections)
    .where(
      and(
        eq(matchResultCorrections.actorPersonId, input.actorPersonId),
        eq(matchResultCorrections.idempotencyKey, input.idempotencyKey),
      ),
    )
    .limit(1);
  if (!row) return undefined;
  const after = recordValue(row.after);
  const before = recordValue(row.before);
  return {
    correctionId: row.id,
    matchId: row.matchId,
    action: row.action === "void" ? "void" : "edit",
    via: after.via === "duna-live" ? "duna-live" : "duna-rating",
    before: { sets: setsOf(before.sets), status: String(before.status ?? "") },
    after: {
      sets: row.action === "void" ? null : setsOf(after.sets),
      status: String(after.status ?? ""),
    },
    ratingEffect: row.ratingEffect,
    notified: 0,
    replayed: false,
  };
}

function dateWords(date: Date | null): string {
  return date
    ? date.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      })
    : "an earlier date";
}

function moveWords(before: number | null, after: number | null): string {
  if (after === null) return "";
  if (before === null) return ` Your Duna Rating is now ${ratingWords(after)}.`;
  const delta = after - before;
  if (Math.abs(delta) < 0.005) {
    return ` Your Duna Rating stays at ${ratingWords(after)}.`;
  }
  const sign = delta > 0 ? "+" : "−";
  return ` Your Duna Rating moved from ${ratingWords(before)} to ${ratingWords(after)} (${sign}${ratingWords(Math.abs(delta))}).`;
}

/**
 * The words every participant receives. The scores are given from the
 * player's own side first.
 */
export function correctionNoticeFor(input: {
  readonly team: "A" | "B";
  readonly action: "edit" | "void";
  readonly playedAt: Date | null;
  readonly before: SetScores;
  readonly after: SetScores | null;
  readonly ratingBefore: number | null;
  readonly ratingAfter: number | null;
}): { readonly title: string; readonly body: string } {
  const own = (sets: SetScores) =>
    scoreWords(
      input.team === "A" ? sets : sets.map((set) => ({ a: set.b, b: set.a })),
    );
  const when = dateWords(input.playedAt);
  const rating = moveWords(input.ratingBefore, input.ratingAfter);
  if (input.action === "void") {
    return {
      title: "Match removed from your record",
      body: `Duna removed your match on ${when}${input.before.length ? ` (${own(input.before)})` : ""} after a review.${rating}`,
    };
  }
  return {
    title: "Match result corrected",
    body: `Duna corrected your match on ${when} from ${input.before.length ? own(input.before) : "no score"} to ${own(input.after ?? [])}.${rating}`,
  };
}

async function finishCorrection(input: {
  readonly common: EditCommon;
  readonly context: MatchContext;
  readonly correctionId: string;
  readonly action: "edit" | "void";
  readonly after: SetScores | null;
  readonly ratingsBefore: ReadonlyMap<string, number>;
  readonly notifyHere: boolean;
}): Promise<{
  readonly ratingEffect: MatchResultEditOutcome["ratingEffect"];
  readonly notified: number;
}> {
  const participants = participantsOf(input.context);
  const ratingsAfter = await currentDunaRatings(
    participants.map((row) => row.personId),
    input.common.now,
  );
  const ratingEffect = participants.map((row) => ({
    personId: row.personId,
    before: input.ratingsBefore.get(row.personId) ?? null,
    after: ratingsAfter.get(row.personId) ?? null,
  }));
  await getDatabase()
    .update(matchResultCorrections)
    .set({ ratingEffect })
    .where(eq(matchResultCorrections.id, input.correctionId));
  let notified = 0;
  if (input.notifyHere && input.common.notify) {
    const notices: DunaRatingNotice[] = participants.map((row) => {
      const effect = ratingEffect.find(
        (entry) => entry.personId === row.personId,
      )!;
      return {
        personId: row.personId,
        kind:
          input.action === "void"
            ? "duna-rating-result-voided"
            : "duna-rating-result-corrected",
        ...correctionNoticeFor({
          team: row.team,
          action: input.action,
          playedAt:
            input.context.match.completedAt ?? input.context.match.scheduledAt,
          before: input.context.sets,
          after: input.after,
          ratingBefore: effect.before,
          ratingAfter: effect.after,
        }),
        deepLink: `duna://matches/${input.context.match.id}`,
        collapseId: `duna-rating-correction-${input.correctionId}`,
      };
    });
    notified = (await sendDunaRatingNotices({ notices, now: input.common.now }))
      .inApp;
  }
  await celebrateLevelUps({
    moves: ratingEffect.flatMap((effect) =>
      effect.before !== null && effect.after !== null
        ? [
            {
              personId: effect.personId,
              before: effect.before,
              after: effect.after,
              matchId: input.context.match.id,
            },
          ]
        : [],
    ),
    source: "correction",
    now: input.common.now,
  });
  return { ratingEffect, notified };
}

async function editLiveMatch(input: {
  readonly common: EditCommon;
  readonly context: MatchContext;
  readonly sets: SetScores;
  readonly liveChoices: readonly {
    readonly matchId: string;
    readonly choice: "replay" | "stand";
  }[];
}): Promise<MatchResultEditOutcome> {
  const { common, context } = input;
  const organizationId = context.liveOrganizationId!;
  const result = {
    kind: "score" as const,
    sets: input.sets.map((set) => [set.a, set.b] as [number, number]),
  };
  const preview = await previewCorrection({
    organizationId,
    matchId: common.matchId,
    result,
    choices: input.liveChoices,
    now: common.now,
  });
  if (!preview.canApply) {
    throw new MatchResultEditError(
      "LIVE_NEEDS_REVIEW",
      preview.resultsConfirmed
        ? "This Duna Live event's results are confirmed. Reopen the results in the event before correcting this match."
        : `Later matches were played with teams this correction changes: ${preview.needsChoice
            .map((entry) => entry.match.label)
            .join(", ")}. Choose replay or stand for each (liveChoices).`,
    );
  }
  const participants = participantsOf(context);
  const ratingsBefore = await currentDunaRatings(
    participants.map((row) => row.personId),
    common.now,
  );
  const correctionId = crypto.randomUUID();
  const before = { sets: context.sets, status: context.match.status };
  const database = getDatabase();
  await database.batch([
    database.insert(matchResultCorrections).values({
      id: correctionId,
      matchId: common.matchId,
      actorPersonId: common.actorPersonId,
      action: "edit",
      reason: common.reason,
      idempotencyKey: common.idempotencyKey,
      before,
      after: {
        sets: input.sets,
        status: context.match.status,
        via: "duna-live",
      },
      createdAt: common.now,
    }),
    database
      .update(matches)
      .set({
        correctedByPersonId: common.actorPersonId,
        correctedAt: common.now,
      })
      .where(eq(matches.id, common.matchId)),
  ]);
  await applyCorrection({
    organizationId,
    actorPersonId: common.actorPersonId,
    requestId: common.requestId,
    ...(common.ipAddress ? { ipAddress: common.ipAddress } : {}),
    now: common.now,
    matchId: common.matchId,
    result,
    choices: input.liveChoices,
    previewHash: preview.previewHash,
    reason: `Super Admin: ${common.reason}`,
  });
  // Duna Live sends its own notice per correction; only level-ups here.
  const finished = await finishCorrection({
    common,
    context,
    correctionId,
    action: "edit",
    after: input.sets,
    ratingsBefore,
    notifyHere: false,
  });
  return {
    correctionId,
    matchId: common.matchId,
    action: "edit",
    via: "duna-live",
    before,
    after: { sets: input.sets, status: context.match.status },
    ratingEffect: finished.ratingEffect,
    notified: 0,
    replayed: true,
  };
}

export async function editMatchResult(
  input: EditCommon & {
    readonly sets: SetScores;
    readonly winner?: "A" | "B";
    readonly liveChoices?: readonly {
      readonly matchId: string;
      readonly choice: "replay" | "stand";
    }[];
  },
): Promise<MatchResultEditOutcome> {
  const existing = await existingOutcome(input);
  if (existing) return existing;
  const evidence = evidenceForSets(input.sets, input.winner);
  const context = await loadMatchContext(input.matchId);
  if (context.liveOrganizationId) {
    return editLiveMatch({
      common: input,
      context,
      sets: evidence.setScores,
      liveChoices: input.liveChoices ?? [],
    });
  }
  const doubles =
    context.teamAIds.length === 2 && context.teamBIds.length === 2;
  const participants = participantsOf(context);
  const ratingsBefore = await currentDunaRatings(
    participants.map((row) => row.personId),
    input.now,
  );
  const match = context.match;
  const winnerTeamId =
    evidence.actualTeamA > 0.5 ? match.teamAId : match.teamBId;
  const format = recordValue(match.format);
  const before = {
    sets: context.sets,
    status: match.status,
    winnerTeamId: match.winnerTeamId,
    ratingEligible: match.ratingEligible,
    verification: match.verification,
  };
  const after = {
    sets: evidence.setScores,
    status: "verified",
    winnerTeamId,
    ratingEligible: doubles,
  };
  const correctionId = crypto.randomUUID();
  const database = getDatabase();
  await database.batch([
    database
      .update(matches)
      .set({
        status: "verified",
        winnerTeamId,
        ratingEligible: doubles,
        ratingEvidence: {
          ...recordValue(match.ratingEvidence),
          setScores: evidence.setScores,
          actualTeamA: evidence.actualTeamA,
          pointShareTeamA: evidence.pointShareTeamA,
          marginMultiplier: evidence.marginMultiplier,
        },
        ...(Array.isArray(format.sets)
          ? { format: { ...format, sets: evidence.setScores } }
          : {}),
        verificationWeightBps: match.verificationWeightBps ?? 10_000,
        ratingAppliedAt: match.ratingAppliedAt ?? (doubles ? input.now : null),
        correctedByPersonId: input.actorPersonId,
        correctedAt: input.now,
        updatedAt: input.now,
      })
      .where(eq(matches.id, input.matchId)),
    // A pending report about this result is settled by the correction.
    database
      .update(matchHistoryDisputes)
      .set({
        status: "upheld",
        excludesFromRating: false,
        reviewedByPersonId: input.actorPersonId,
        reviewedAt: input.now,
        resolutionNotes: `Result corrected by a Super Admin: ${input.reason}`,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(matchHistoryDisputes.matchId, input.matchId),
          eq(matchHistoryDisputes.status, "pending"),
        ),
      ),
    database.insert(matchResultCorrections).values({
      id: correctionId,
      matchId: input.matchId,
      actorPersonId: input.actorPersonId,
      action: "edit",
      reason: input.reason,
      idempotencyKey: input.idempotencyKey,
      before,
      after,
      createdAt: input.now,
    }),
    database.insert(auditLog).values({
      actorPersonId: input.actorPersonId,
      actorType: "person",
      action: "match.result.admin-corrected",
      entityType: "match",
      entityId: input.matchId,
      beforeHash: stableHash(before),
      afterHash: stableHash(after),
      reason: input.reason,
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  await rebuildDunaRatingProjection({
    actorPersonId: input.actorPersonId,
    reason: `A Super Admin corrected a match result: ${input.reason}`,
    requestId: input.requestId,
    ...(input.ipAddress ? { ipAddress: input.ipAddress } : {}),
    now: input.now,
  });
  const finished = await finishCorrection({
    common: input,
    context,
    correctionId,
    action: "edit",
    after: evidence.setScores,
    ratingsBefore,
    notifyHere: true,
  });
  return {
    correctionId,
    matchId: input.matchId,
    action: "edit",
    via: "duna-rating",
    before: { sets: context.sets, status: match.status },
    after: { sets: evidence.setScores, status: "verified" },
    ratingEffect: finished.ratingEffect,
    notified: finished.notified,
    replayed: true,
  };
}

export async function voidMatchResult(
  input: EditCommon,
): Promise<MatchResultEditOutcome> {
  const existing = await existingOutcome(input);
  if (existing) return existing;
  const context = await loadMatchContext(input.matchId);
  if (context.liveOrganizationId) {
    throw new MatchResultEditError(
      "LIVE_NEEDS_REVIEW",
      "This match belongs to a Duna Live event. Set it aside from the event's results (as a forfeit or a replay) so the bracket stays consistent.",
    );
  }
  const match = context.match;
  if (match.status === "cancelled") {
    throw new MatchResultEditError(
      "ALREADY_VOID",
      "This match is already void.",
    );
  }
  const participants = participantsOf(context);
  const ratingsBefore = await currentDunaRatings(
    participants.map((row) => row.personId),
    input.now,
  );
  const before = {
    sets: context.sets,
    status: match.status,
    ratingEligible: match.ratingEligible,
    verification: match.verification,
  };
  const after = { sets: null, status: "cancelled", ratingEligible: false };
  const correctionId = crypto.randomUUID();
  const database = getDatabase();
  await database.batch([
    database
      .update(matches)
      .set({
        status: "cancelled",
        ratingEligible: false,
        correctedByPersonId: input.actorPersonId,
        correctedAt: input.now,
        updatedAt: input.now,
      })
      .where(eq(matches.id, input.matchId)),
    database
      .update(matchHistoryDisputes)
      .set({
        status: "upheld",
        excludesFromRating: true,
        reviewedByPersonId: input.actorPersonId,
        reviewedAt: input.now,
        resolutionNotes: `Match voided by a Super Admin: ${input.reason}`,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(matchHistoryDisputes.matchId, input.matchId),
          eq(matchHistoryDisputes.status, "pending"),
        ),
      ),
    database.insert(matchResultCorrections).values({
      id: correctionId,
      matchId: input.matchId,
      actorPersonId: input.actorPersonId,
      action: "void",
      reason: input.reason,
      idempotencyKey: input.idempotencyKey,
      before,
      after,
      createdAt: input.now,
    }),
    database.insert(auditLog).values({
      actorPersonId: input.actorPersonId,
      actorType: "person",
      action: "match.result.admin-voided",
      entityType: "match",
      entityId: input.matchId,
      beforeHash: stableHash(before),
      afterHash: stableHash(after),
      reason: input.reason,
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  const replayed = Boolean(match.ratingAppliedAt);
  if (replayed) {
    await rebuildDunaRatingProjection({
      actorPersonId: input.actorPersonId,
      reason: `A Super Admin voided a match result: ${input.reason}`,
      requestId: input.requestId,
      ...(input.ipAddress ? { ipAddress: input.ipAddress } : {}),
      now: input.now,
    });
  }
  const finished = await finishCorrection({
    common: input,
    context,
    correctionId,
    action: "void",
    after: null,
    ratingsBefore,
    notifyHere: true,
  });
  return {
    correctionId,
    matchId: input.matchId,
    action: "void",
    via: "duna-rating",
    before: { sets: context.sets, status: match.status },
    after: { sets: null, status: "cancelled" },
    ratingEffect: finished.ratingEffect,
    notified: finished.notified,
    replayed,
  };
}

export interface AdminMatchRow {
  readonly matchId: string;
  readonly playedAt: string | null;
  readonly status: string;
  readonly verification: string | null;
  readonly sets: SetScores;
  readonly teamA: readonly {
    readonly personId: string;
    readonly name: string;
  }[];
  readonly teamB: readonly {
    readonly personId: string;
    readonly name: string;
  }[];
  readonly live: boolean;
  readonly correctedAt: string | null;
}

/** Finds matches by id or by a player's name, newest first. */
export async function findMatchesForAdmin(input: {
  readonly query: string;
  readonly limit: number;
}): Promise<readonly AdminMatchRow[]> {
  const database = getDatabase();
  const query = input.query.trim();
  const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      query,
    );
  let matchIds: string[];
  if (uuid) {
    matchIds = [query];
  } else {
    const escaped = query.replace(/[\\%_]/g, (character) => `\\${character}`);
    const rows = await database
      .selectDistinct({ id: matches.id, at: matches.completedAt })
      .from(matches)
      .innerJoin(
        teamMembers,
        or(
          eq(teamMembers.teamId, matches.teamAId),
          eq(teamMembers.teamId, matches.teamBId),
        ),
      )
      .innerJoin(people, eq(people.id, teamMembers.personId))
      .where(ilike(people.displayName, `%${escaped}%`))
      .orderBy(desc(matches.completedAt))
      .limit(input.limit);
    matchIds = rows.map((row) => row.id);
  }
  if (matchIds.length === 0) return [];
  const [matchRows, members] = await Promise.all([
    database.select().from(matches).where(inArray(matches.id, matchIds)),
    database
      .select({
        teamId: teamMembers.teamId,
        personId: teamMembers.personId,
        name: people.displayName,
      })
      .from(teamMembers)
      .innerJoin(people, eq(people.id, teamMembers.personId))
      .innerJoin(
        matches,
        or(
          eq(matches.teamAId, teamMembers.teamId),
          eq(matches.teamBId, teamMembers.teamId),
        ),
      )
      .where(inArray(matches.id, matchIds)),
  ]);
  const team = (teamId: string | null) => [
    ...new Map(
      members
        .filter((row) => row.teamId === teamId)
        .map((row) => [
          row.personId,
          { personId: row.personId, name: row.name },
        ]),
    ).values(),
  ];
  return matchRows
    .map((match) => ({
      matchId: match.id,
      playedAt: (match.completedAt ?? match.scheduledAt)?.toISOString() ?? null,
      status: match.status,
      verification: match.verification,
      sets: storedSets(match),
      teamA: team(match.teamAId),
      teamB: team(match.teamBId),
      live: Boolean(match.divisionId && match.bracketId),
      correctedAt: match.correctedAt?.toISOString() ?? null,
    }))
    .sort((left, right) =>
      (right.playedAt ?? "").localeCompare(left.playedAt ?? ""),
    );
}
