/**
 * Contracts: Duna Live, second package (LIVE-API-2). Scorekeepers and
 * point-by-point scoring, correcting a past match, members-only entry,
 * finishing an event and confirming results, and prize money.
 * docs/product/duna-live.md.
 *
 * Money: only the prize shapes and the entry-fee totals behind a
 * percentage prize pool carry money. A prize pool is a number the club
 * chose to publish; the club's fee totals are returned to `payments:read`
 * only (docs/product/money-visibility.md).
 */
import { z } from "zod";
import {
  matchFormatSchema,
  scoreEventSchema,
  scoreStateSchema,
} from "../contracts";
import {
  liveMatchSchema,
  liveResultInputSchema,
  liveScoreAccessSchema,
  liveScoreSchema,
  liveScorekeeperCapacitySchema,
  liveScorekeeperSchema,
  liveScorekeeperSurfaceSchema,
  liveTeamSchema,
} from "./live";

const id = z.uuid();
const dateTime = z.iso.datetime({ offset: true });
const idempotencyKey = z.uuid();
const deviceId = z.string().trim().min(3).max(128);

/** How long a reason a person types may be. */
export const LIVE_REASON_MAXIMUM = 280;
/**
 * A reason a person types: plain text. Control characters and line breaks
 * become spaces; it is shown as text, never as markup.
 */
export const livePlainReasonSchema = z
  .string()
  .transform((value) =>
    value
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f]+/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  )
  .pipe(z.string().min(3).max(LIVE_REASON_MAXIMUM));

// --- 1. Scorekeeper and point-by-point scoring ---------------------------

/** Why a person cannot keep score. Stable: screens branch on it. */
export const liveScoringRefusalSchema = z.enum([
  "event_finished",
  "match_not_playable",
  "taken",
  "locked_to_staff",
  "staff_only",
  "entrants_and_officials_only",
  "adult_required",
]);
export const liveScorekeeperEndSchema = z.object({
  reason: z.enum([
    "released",
    "taken_over",
    "removed",
    "replaced_stale",
    "locked_to_staff",
    "match_ended",
    "event_finished",
  ]),
  at: dateTime,
});

export const liveScoringStateInputSchema = z.object({
  matchId: id,
  /** This device, so the answer can say whether it is the scoring device. */
  deviceId: deviceId.optional(),
  /** The version the client already holds. */
  version: z.string().max(160).optional(),
});
export const liveScoringStateSchema = z.discriminatedUnion("changed", [
  z.object({ changed: z.literal(false), version: z.string() }),
  z.object({
    changed: z.literal(true),
    version: z.string(),
    match: liveMatchSchema,
    format: matchFormatSchema,
    /** The point log, oldest first. */
    events: z.array(scoreEventSchema),
    score: scoreStateSchema,
    /** The numbers the next entry from the scoring device carries. */
    nextSequence: z.number().int().positive(),
    nextMonotonicCounter: z.number().int().positive(),
    scoreAccess: liveScoreAccessSchema,
    lockedToStaff: z.boolean(),
    you: z.object({
      /** The capacity this person would keep score in. */
      capacity: liveScorekeeperCapacitySchema,
      scorekeeper: z.boolean(),
      /** Present with `deviceId`: this device is the scoring device. */
      thisDevice: z.boolean().optional(),
      /** This person's turn ended: say so, and put unsent entries aside. */
      ended: liveScorekeeperEndSchema.optional(),
    }),
    claim: z.object({
      allowed: z.boolean(),
      refusal: liveScoringRefusalSchema.optional(),
      message: z.string().optional(),
      /** Who keeps score now, when it is someone else. */
      heldBy: liveScorekeeperSchema.optional(),
      /** When a silent scorekeeper can be replaced. */
      replaceableAt: dateTime.optional(),
    }),
    staleAfterMinutes: z.number().int().positive(),
    heartbeatSeconds: z.number().int().positive(),
  }),
]);

export const liveClaimScoringInputSchema = z.object({
  matchId: id,
  deviceId,
  surface: liveScorekeeperSurfaceSchema,
  /** Who serves first, when this claim starts the match. Default team A. */
  initialServer: z.enum(["A", "B"]).optional(),
  idempotencyKey,
});
export const liveClaimScoringSchema = z.object({
  matchId: id,
  version: z.string(),
  scorekeeper: z.literal(true),
  capacity: liveScorekeeperCapacitySchema,
  surface: liveScorekeeperSurfaceSchema,
  /** This claim started the match. */
  started: z.boolean(),
  /** It replaced a scorekeeper who had gone quiet, or (a takeover) anyone. */
  replaced: z.boolean(),
  staleAfterMinutes: z.number().int().positive(),
  heartbeatSeconds: z.number().int().positive(),
});
export const liveReleaseScoringInputSchema = z.object({
  matchId: id,
  idempotencyKey,
});
export const liveReleaseScoringSchema = z.object({ released: z.boolean() });

export const liveScoringHeartbeatInputSchema = z.object({
  matchId: id,
  deviceId,
});
export const liveScoringHeartbeatSchema = z.object({
  scorekeeper: z.boolean(),
  ended: liveScorekeeperEndSchema.optional(),
  staleAfterMinutes: z.number().int().positive(),
});

const scoringEntry = z.object({
  sequence: z.number().int().positive(),
  monotonicCounter: z.number().int().positive(),
  event: scoreEventSchema,
});
export const liveRecordPointInputSchema = z.object({
  matchId: id,
  deviceId,
  surface: liveScorekeeperSurfaceSchema,
  /**
   * Entries from the device's queue, oldest first: points (`rally-won`),
   * timeouts and undos. One point is one entry.
   */
  entries: z.array(scoringEntry).min(1).max(100),
  idempotencyKey,
});
export const liveScoringWriteSchema = z.object({
  /** New entries stored. An entry already stored is not counted. */
  accepted: z.number().int().nonnegative(),
  version: z.string(),
  score: scoreStateSchema,
  nextSequence: z.number().int().positive(),
  nextMonotonicCounter: z.number().int().positive(),
  /** The match has a final score: no more entries are taken. */
  ended: z.boolean(),
  matchStatus: z.string(),
});
const serverEntry = z.object({
  matchId: id,
  deviceId,
  surface: liveScorekeeperSurfaceSchema,
  /** The new entry's id. Sending it again changes nothing. */
  eventId: id,
  occurredAt: z.iso.datetime(),
  idempotencyKey,
});
export const liveUndoPointInputSchema = serverEntry;
export const liveEndSetInputSchema = serverEntry;

const endMatchHow = z.discriminatedUnion("kind", [
  /** The next point, if it would end the match. */
  z.object({ kind: z.literal("point"), winner: z.enum(["A", "B"]) }),
  /** Closing the set in play at its score. */
  z.object({ kind: z.literal("set") }),
  /** A team stops: the other team wins. */
  z.object({ kind: z.literal("retirement"), side: z.enum(["A", "B"]) }),
]);
export const liveEndMatchPreviewInputSchema = z.object({
  matchId: id,
  how: endMatchHow,
});
const downstreamChange = z.object({
  match: liveMatchSchema,
  change: z.enum(["teams-set", "teams-changed", "teams-cleared"]),
  before: z.object({
    teamA: liveTeamSchema.optional(),
    teamB: liveTeamSchema.optional(),
  }),
  after: z.object({
    teamA: liveTeamSchema.optional(),
    teamB: liveTeamSchema.optional(),
  }),
});
export const liveEndMatchPreviewSchema = z.object({
  endsMatch: z.boolean(),
  /** The score after that entry. */
  score: scoreStateSchema,
  winnerTeamId: id.optional(),
  /**
   * True for club staff and the officiating team: the bracket moves at
   * once. Otherwise the result waits for the other team or the desk.
   */
  standsAtOnce: z.boolean(),
  downstream: z.array(downstreamChange).optional(),
  blocked: z
    .array(
      z.object({
        match: liveMatchSchema,
        reason: z.enum(["started", "decided"]),
      }),
    )
    .optional(),
});
export const liveEndMatchInputSchema = serverEntry.extend({
  how: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("set") }),
    z.object({ kind: z.literal("retirement"), side: z.enum(["A", "B"]) }),
  ]),
  confirmed: z.literal(true),
});

/** Point by point for anyone watching. Poll with the version held. */
export const liveMatchScoringInputSchema = z.object({
  matchId: id,
  version: z.string().max(160).optional(),
});
export const liveMatchScoringSchema = z.discriminatedUnion("changed", [
  z.object({ changed: z.literal(false), version: z.string() }),
  z.object({
    changed: z.literal(true),
    version: z.string(),
    match: liveMatchSchema,
    score: scoreStateSchema,
    /** The last points won, oldest first. Never who sent them. */
    points: z.array(z.object({ winner: z.enum(["A", "B"]), at: z.string() })),
  }),
]);

// The club.
export const liveTakeOverScoringInputSchema = z.object({
  matchId: id,
  deviceId,
  surface: liveScorekeeperSurfaceSchema,
  initialServer: z.enum(["A", "B"]).optional(),
  reason: livePlainReasonSchema.optional(),
  confirmed: z.literal(true),
  idempotencyKey,
});
export const liveRemoveScorekeeperInputSchema = z.object({
  matchId: id,
  reason: livePlainReasonSchema,
  confirmed: z.literal(true),
  idempotencyKey,
});
export const liveRemoveScorekeeperSchema = z.object({ removed: z.boolean() });
export const liveLockScoringInputSchema = z.object({
  matchId: id,
  locked: z.boolean(),
  reason: livePlainReasonSchema,
  confirmed: z.literal(true),
  idempotencyKey,
});
export const liveLockScoringSchema = z.object({
  lockedToStaff: z.boolean(),
  /** A scorekeeper who is not staff was removed by the lock. */
  scorekeeperRemoved: z.boolean(),
});
export const liveOverrideScoreInputSchema = z.object({
  matchId: id,
  target: z.discriminatedUnion("kind", [
    /** The points of the set in play. */
    z.object({
      kind: z.literal("current-set"),
      a: z.number().int().min(0).max(99),
      b: z.number().int().min(0).max(99),
    }),
    /** The whole result, reviewed with `recordMatchResultPreview`. */
    z.object({
      kind: z.literal("result"),
      result: liveResultInputSchema,
      previewHash: z.string().min(8).max(128),
    }),
  ]),
  reason: livePlainReasonSchema,
  confirmed: z.literal(true),
  idempotencyKey,
});
export const liveOverrideScoreSchema = z.discriminatedUnion("kind", [
  liveScoringWriteSchema.extend({ kind: z.literal("current-set") }),
  z.object({
    kind: z.literal("result"),
    match: liveMatchSchema,
    revision: z.number().int().positive(),
    downstream: z.array(downstreamChange),
    autoAssigned: z.array(z.object({ matchId: id, courtId: id })),
  }),
]);
export const liveSetScoreAccessInputSchema = z.object({
  sessionId: id,
  access: liveScoreAccessSchema,
  confirmed: z.literal(true),
  idempotencyKey,
});
export const liveScoreAccessAnswerSchema = z.object({
  scoreAccess: liveScoreAccessSchema,
});
export const liveAssignOfficiatingInputSchema = z.object({
  matchId: id,
  /** Omit to clear the assignment. */
  teamId: id.optional(),
  idempotencyKey,
});
export const liveAssignOfficiatingSchema = z.object({
  matchId: id,
  officiatingTeamId: id.optional(),
});

export { downstreamChange as liveDownstreamChangeSchema, liveScoreSchema };
