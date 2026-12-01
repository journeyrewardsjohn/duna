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

// --- 2. Correcting a past match ------------------------------------------

const correctionChoice = z.object({
  matchId: id,
  /**
   * `replay`: set that match's result aside and queue it again with the
   * right teams. `stand`: keep its teams and result; it is marked "result
   * corrected after play".
   */
  choice: z.enum(["replay", "stand"]),
});
export const liveCorrectionPreviewInputSchema = z.object({
  matchId: id,
  result: liveResultInputSchema,
  /** One per later match already played or in play (see `needsChoice`). */
  choices: z.array(correctionChoice).max(64).default([]),
});
const teamPair = z.object({
  teamA: liveTeamSchema.optional(),
  teamB: liveTeamSchema.optional(),
});
const playedState = z.enum(["not-started", "in-play", "played"]);
const poolStanding = z.object({
  rank: z.number().int().positive(),
  standing: z.enum(["advances", "out", "open"]),
});
export const liveCorrectionPreviewSchema = z.object({
  match: liveMatchSchema,
  winner: liveTeamSchema,
  winnerChanged: z.boolean(),
  /** The result that stands today. */
  replaces: liveScoreSchema,
  /** Pool tables: every team whose place or standing changes. */
  standings: z.array(
    z.object({
      pool: z.string(),
      rows: z.array(
        z.object({
          team: liveTeamSchema,
          before: poolStanding,
          after: poolStanding,
        }),
      ),
    }),
  ),
  /** Later matches that change, with whether each was already played. */
  downstream: z.array(
    z.object({
      match: liveMatchSchema,
      change: z.enum([
        "teams-set",
        "teams-changed",
        "teams-cleared",
        /** Chosen `stand`: nothing is written to it. */
        "stands",
        "replayed",
      ]),
      before: teamPair,
      after: teamPair,
      played: playedState,
      choice: z.enum(["replay", "stand"]).optional(),
    }),
  ),
  /**
   * Later matches in play or played with a team that no longer belongs
   * there, and no choice yet. Preview again with a choice for each.
   */
  needsChoice: z.array(
    z.object({
      match: liveMatchSchema,
      played: z.enum(["in-play", "played"]),
      /** The teams the corrected result would put there. */
      expected: teamPair,
    }),
  ),
  /** Sand Rating moved on the earlier result: reversed and re-applied. */
  ratingWillBeRecomputed: z.boolean(),
  /** Confirmed results must be reopened before a correction. */
  resultsConfirmed: z.boolean(),
  canApply: z.boolean(),
  /** Pass back to apply exactly what was reviewed. */
  previewHash: z.string(),
});
export const liveCorrectMatchResultInputSchema = z.object({
  matchId: id,
  result: liveResultInputSchema,
  choices: z.array(correctionChoice).max(64).default([]),
  previewHash: z.string().min(8).max(128),
  /** Shown to the two teams; never public. Plain text. */
  reason: livePlainReasonSchema,
  confirmed: z.literal(true),
  idempotencyKey,
});
const noticeSummary = z.object({
  sent: z.number().int().nonnegative(),
  notConfigured: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
});
export const liveCorrectMatchResultSchema = z.object({
  correctionId: id,
  match: liveMatchSchema,
  revision: z.number().int().positive(),
  downstream: liveCorrectionPreviewSchema.shape.downstream,
  /** Each replay is a new match; the played one is kept, set aside. */
  replays: z.array(z.object({ voidedMatchId: id, replayMatchId: id })),
  ratingRecomputed: z.boolean(),
  /** Credits-only prediction markets settled again. */
  predictionsResettled: z.number().int().nonnegative(),
  notices: noticeSummary,
});
export const liveCorrectionsInputSchema = z.object({ sessionId: id });
/** The correction log. Staff only: it carries the reasons. */
export const liveCorrectionsSchema = z.object({
  corrections: z.array(
    z.object({
      id,
      matchId: id,
      match: liveMatchSchema.optional(),
      before: liveScoreSchema,
      after: liveScoreSchema,
      reason: z.string(),
      choices: z.array(correctionChoice),
      teamsAffected: z.number().int().nonnegative(),
      ratingRecomputed: z.boolean(),
      predictionsResettled: z.number().int().nonnegative(),
      correctedBy: z.string().optional(),
      at: dateTime,
    }),
  ),
});

// --- 3. Members-only entry -------------------------------------------------

export const liveEntryAccessLevelSchema = z.enum(["everyone", "members_only"]);
/** Who on a team must be a member. Default: every player. */
export const liveEntryTeamRuleSchema = z.enum(["every_player", "captain_only"]);
const entryRule = z.object({
  access: liveEntryAccessLevelSchema,
  /** Chosen plans narrow it; otherwise any of the club's memberships. */
  narrowed: z.boolean(),
  /** The memberships that qualify, by name. Never a price. */
  memberships: z.array(z.string()),
  teamRule: liveEntryTeamRuleSchema,
});
const entryClub = z.object({
  name: z.string(),
  /** The club's public page: where a person joins. */
  joinPath: z.string(),
});
const divisionEntryRule = entryRule.extend({
  divisionId: id,
  name: z.string(),
  /** No rule of its own: it follows the event's. */
  inherited: z.boolean(),
});
export const livePublicEntryAccessInputSchema = z.object({
  slug: z.string().min(1).max(96),
});
/** "Members only", and which memberships qualify. Public; no money. */
export const livePublicEntryAccessSchema = z.object({
  club: entryClub,
  event: entryRule,
  divisions: z.array(divisionEntryRule),
});
export const liveMyEntryAccessInputSchema = z.object({
  sessionId: id,
  divisionId: id.optional(),
  /** A junior the caller is a verified guardian of. Omit for yourself. */
  personId: id.optional(),
});
export const liveMyEntryAccessSchema = z.object({
  access: liveEntryAccessLevelSchema,
  allowed: z.boolean(),
  teamRule: liveEntryTeamRuleSchema,
  /** When not allowed: the words, the memberships, where to join. */
  message: z.string().optional(),
  memberships: z.array(z.string()).optional(),
  joinPath: z.string().optional(),
});
export const liveOperatorEntryAccessInputSchema = z.object({ sessionId: id });
export const liveOperatorEntryAccessSchema = z.object({
  club: entryClub,
  event: entryRule.extend({ tierIds: z.array(id) }),
  divisions: z.array(divisionEntryRule.extend({ tierIds: z.array(id) })),
  /** The club's memberships a rule can be narrowed to. Names only. */
  memberships: z.array(z.object({ id, name: z.string() })),
  /** Non-members staff let in from the desk. */
  exceptions: z.array(
    z.object({
      personId: id,
      name: z.string(),
      reason: z.string(),
      at: dateTime,
    }),
  ),
});
export const liveSetEntryAccessInputSchema = z.object({
  sessionId: id,
  /** Omit for the event's rule. A division's rule overrides it. */
  divisionId: id.optional(),
  rule: z.union([
    /** A division follows the event's rule again. */
    z.object({ inherit: z.literal(true) }),
    z.object({
      access: liveEntryAccessLevelSchema,
      /** Membership plans to narrow it to; empty for any membership. */
      tierIds: z.array(id).max(50).default([]),
      teamRule: liveEntryTeamRuleSchema.default("every_player"),
    }),
  ]),
  confirmed: z.literal(true),
  idempotencyKey,
});
export const liveEntryExceptionInputSchema = z.object({
  sessionId: id,
  personId: id,
  /** False takes the allowance back (a team already in stays in). */
  allowed: z.boolean(),
  reason: livePlainReasonSchema,
  confirmed: z.literal(true),
  idempotencyKey,
});
export const liveEntryExceptionSchema = z.object({
  personId: id,
  allowed: z.boolean(),
});

export {
  downstreamChange as liveDownstreamChangeSchema,
  noticeSummary as liveEventNoticeSummarySchema,
};
