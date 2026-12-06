/**
 * Contracts: Duna Live (LIVE-API). Tournament day across HQ, the public
 * site, Player and Pro: which court, what happens next, the event-day desk.
 * docs/product/duna-live.md. No shape here carries money except the fee
 * change, which only `payments:write` can call.
 */
import { z } from "zod";
import { conciergeSendProposalSchema } from "./concierge";

const id = z.uuid();
const dateTime = z.iso.datetime({ offset: true });
const reason = z.string().trim().min(3).max(500);
const idempotencyKey = z.uuid();

export const liveTeamSchema = z.object({
  id,
  name: z.string(),
  seed: z.number().int().positive().optional(),
});
export type LiveTeamRef = z.infer<typeof liveTeamSchema>;

export const liveCourtSchema = z.object({ id, name: z.string() });

/** One side of a match: a team, or in words what it is waiting for. */
export const liveSideSchema = z.object({
  team: liveTeamSchema.optional(),
  /** "Winner of Semi-final 1", "1st in Pool A". Absent when the side is a bye. */
  awaiting: z.string().optional(),
});

export const liveMatchStateSchema = z.enum([
  /** A side is not decided yet. */
  "waiting",
  /** Both teams known, not started. */
  "ready",
  /** A person called the teams to the court. */
  "called",
  "live",
  /** Stopped part-way (weather, injury, light). */
  "stopped",
  /** Players reported a score that the other team has not confirmed. */
  "result-pending",
  /** A player disputed the reported score and nobody has ruled. */
  "disputed",
  "decided",
  /** One team and a bye: the team goes through without playing. */
  "walkover",
  /** The "if necessary" final that turned out not to be needed. */
  "not-needed",
  "cancelled",
]);

export const liveScoreSchema = z.object({
  sets: z.array(z.tuple([z.number().int(), z.number().int()])),
  winnerTeamId: id.optional(),
  forfeit: z.boolean().optional(),
  /** Reported and awaiting the other team; the bracket has already moved on. */
  provisional: z.boolean().optional(),
});

export const liveScoreAccessSchema = z.enum([
  "staff_only",
  "entrants_and_officials",
  "anyone_signed_in",
]);
/** In what capacity someone keeps score. */
export const liveScorekeeperCapacitySchema = z.enum([
  /** Club staff who may score. */
  "staff",
  /** A member of the team the schedule assigns to officiate this match. */
  "officiating_team",
  /** A player in the match. */
  "entrant",
  /** Any other signed-in Duna person. */
  "member",
]);
export const liveScorekeeperSurfaceSchema = z.enum([
  "player",
  "pro",
  "hq",
  "web",
]);
/**
 * Who is keeping score. `displayName` follows the event's naming rules (a
 * junior is "First L.") and is absent for a person hidden from event
 * search: show the capacity alone. The last three fields reach staff only.
 */
export const liveScorekeeperSchema = z.object({
  displayName: z.string().optional(),
  capacity: liveScorekeeperCapacitySchema,
  surface: liveScorekeeperSurfaceSchema.optional(),
  claimedAt: dateTime.optional(),
  lastSeenAt: dateTime.optional(),
});
export const liveMatchActivitySchema = z.object({
  kind: z.enum([
    "scorekeeper-started",
    "scorekeeper-changed",
    "scoring-taken-over",
    "scorekeeper-removed",
    "score-overridden",
    "result-corrected",
  ]),
  capacity: liveScorekeeperCapacitySchema.optional(),
  at: dateTime,
});

const liveMatchShape = z.object({
  id,
  divisionId: id,
  divisionName: z.string(),
  label: z.string(),
  bracket: z.enum(["winners", "losers", "final", "pool", "consolation"]),
  round: z.number().int(),
  position: z.number().int(),
  pool: z.string().optional(),
  state: liveMatchStateSchema,
  sideA: liveSideSchema,
  sideB: liveSideSchema,
  /** A heat (King / Queen of the Beach): every team in it. */
  heat: z
    .object({
      teams: z.array(liveTeamSchema),
      advanceCount: z.number().int().positive(),
    })
    .optional(),
  court: liveCourtSchema.optional(),
  scheduledAt: dateTime.optional(),
  startedAt: dateTime.optional(),
  completedAt: dateTime.optional(),
  score: liveScoreSchema.optional(),
  calledAt: dateTime.optional(),
  /** Minutes a director delayed it by, in total. */
  delayedMinutes: z.number().int().positive().optional(),
  /** The last court move, so a screen can say "Court changed: 7 to 9". */
  courtChange: z
    .object({
      from: liveCourtSchema.optional(),
      to: liveCourtSchema.optional(),
      at: dateTime,
    })
    .optional(),
  /**
   * Point by point, while the match is in play: `score.sets` holds the
   * points of every set so far (the last one is the set in play).
   */
  points: z
    .object({
      setIndex: z.number().int().nonnegative(),
      serving: z.enum(["A", "B"]),
      setsWon: z.tuple([z.number().int(), z.number().int()]),
      /** Entries in the point log: moves with every point and undo. */
      entries: z.number().int().nonnegative(),
    })
    .optional(),
  scorekeeper: liveScorekeeperSchema.optional(),
  /** Only club staff may keep score of this match (staff answers only). */
  scoringLockedToStaff: z.boolean().optional(),
  /** The team assigned to officiate this match (staff answers only). */
  officiatingTeam: liveTeamSchema.optional(),
  /** The match's public activity line: the latest change, without names. */
  activity: liveMatchActivitySchema.optional(),
  /**
   * The result was corrected. `afterPlay`: this match was played with
   * teams an earlier correction would have changed, and its result was
   * kept ("result corrected after play"). The reason is never public.
   */
  corrected: z.object({ at: dateTime, afterPlay: z.boolean() }).optional(),
  /**
   * STREAMS: how many streams this match is showing now. Present (and at
   * least 1) when there is something to watch: the screens show "Watch".
   */
  streams: z.number().int().positive().optional(),
});
/**
 * A match as every answer carries it. An interface, so that the many
 * answers holding matches refer to it by name: the router's type stays
 * small enough for the compiler to write out.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface LiveMatchCard extends z.infer<typeof liveMatchShape> {}
export const liveMatchSchema: z.ZodType<LiveMatchCard, LiveMatchCard> =
  liveMatchShape;

const outcomeTarget = z.object({
  id,
  label: z.string(),
  court: liveCourtSchema.optional(),
  scheduledAt: dateTime.optional(),
  opponent: liveSideSchema.optional(),
});
const baseOutcome = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("match"),
    match: outcomeTarget,
    /** Byes the team gets on the way to that match. */
    byes: z.number().int().nonnegative(),
  }),
  z.object({ kind: z.literal("champion") }),
  z.object({
    kind: z.literal("place"),
    place: z.number().int().positive(),
    /** Shared with other teams (both losing semi-finalists, for example). */
    tied: z.boolean(),
  }),
  z.object({
    kind: z.literal("place-range"),
    from: z.number().int().positive(),
    to: z.number().int().positive(),
  }),
  z.object({
    kind: z.literal("pool-out"),
    pool: z.string(),
    rank: z.number().int().positive(),
  }),
  /** Goes through, but the next match is not in the draw yet. */
  z.object({ kind: z.literal("advances") }),
]);
/** Where a result leads, and (one step further) where that match leads. */
export const liveOutcomeSchema = z.object({
  outcome: baseOutcome,
  then: z.object({ ifWin: baseOutcome, ifLose: baseOutcome }).optional(),
});
export type LiveOutcome = z.infer<typeof liveOutcomeSchema>;
export type LiveBaseOutcome = z.infer<typeof baseOutcome>;

/**
 * What the format fixes for one team. No odds: `standing` says only what is
 * already certain ("advances", "out") or that it depends on other results.
 */
export const livePathSchema = z.object({
  teamId: id,
  status: z.enum([
    "pool-play",
    "playing",
    "waiting",
    "eliminated",
    "finished",
    "champion",
  ]),
  place: z.number().int().positive().optional(),
  placeTied: z.boolean().optional(),
  next: z
    .object({
      matchId: id,
      ifWin: liveOutcomeSchema,
      ifLose: liveOutcomeSchema,
    })
    .optional(),
  heat: z
    .object({
      matchId: id,
      advanceCount: z.number().int().positive(),
      field: z.number().int().positive(),
      ifAdvance: liveOutcomeSchema,
      ifNot: liveOutcomeSchema,
    })
    .optional(),
  pool: z
    .object({
      key: z.string(),
      rank: z.number().int().positive(),
      bestRank: z.number().int().positive(),
      worstRank: z.number().int().positive(),
      standing: z.enum(["advances", "out", "open"]),
      complete: z.boolean(),
      advanceCount: z.number().int().nonnegative(),
      remainingMatches: z.number().int().nonnegative(),
      byRank: z.array(
        z.object({
          rank: z.number().int().positive(),
          outcome: liveOutcomeSchema,
        }),
      ),
    })
    .optional(),
});
export type LivePath = z.infer<typeof livePathSchema>;

export const liveEventRefSchema = z.object({
  id,
  slug: z.string(),
  title: z.string(),
  status: z.string(),
  timezone: z.string(),
  /** The venue it is played at, for the venue's public court layout. */
  venueId: id.optional(),
  /**
   * LIVE-API-2. `finished`: the club marked the event finished (no scoring,
   * no court calls). `confirmed`: its results are confirmed and final
   * placings are stored (`public.live.finalResults`).
   */
  phase: z.enum(["upcoming", "live", "finished", "confirmed"]).optional(),
  /**
   * LIVE-FINISH. Whether this reader is shown courts. False only for a
   * signed-out visitor when the club shows courts to players alone; the
   * desk's copy is the club's setting for spectators.
   */
  courtsShown: z.boolean().optional(),
  /** LIVE-FINISH. The schedule was published before the event went live. */
  schedulePublishedAt: z.string().optional(),
});

const dayEntry = z.object({
  division: z.object({ id, name: z.string(), format: z.string() }),
  team: liveTeamSchema.optional(),
  /** The team's matches in playing order, past and to come. */
  matches: z.array(liveMatchSchema),
  next: liveMatchSchema.optional(),
  path: livePathSchema.optional(),
});

/** A player's day at an event. */
export const liveEventDaySchema = z.object({
  event: liveEventRefSchema,
  /** Changes whenever anything on the day changes; pass it back to poll. */
  version: z.string(),
  person: z.object({ name: z.string() }),
  /** The match to walk to now: the first of all entries. */
  next: liveMatchSchema.optional(),
  entries: z.array(dayEntry),
});
export const livePlayerEventDaySchema = liveEventDaySchema.extend({
  /** The latest call to court for this person, and whether they opened it. */
  call: z
    .object({
      id,
      matchId: id,
      court: liveCourtSchema,
      calledAt: dateTime,
      openedAt: dateTime.optional(),
    })
    .optional(),
  followedTeamIds: z.array(id),
});

export const liveEventDayInputSchema = z.object({
  sessionId: id,
  /** A junior the caller is a verified guardian of. Omit for yourself. */
  personId: id.optional(),
});

export const livePlayerStatusSchema = z.object({
  kind: z.enum(["live", "called", "next", "waiting", "done", "none"]),
  court: liveCourtSchema.optional(),
  scheduledAt: dateTime.optional(),
  matchLabel: z.string().optional(),
  place: z.number().int().positive().optional(),
});

export const liveEventPlayersInputSchema = z.object({
  slug: z.string().min(1).max(96),
  query: z.string().trim().min(2).max(60),
});
export const liveEventPlayersSchema = z.object({
  results: z.array(
    z.object({
      kind: z.enum(["player", "team"]),
      /** Opaque, valid inside this event only. Absent for a team result. */
      playerKey: z.string().optional(),
      name: z.string(),
      avatarUrl: z.string().optional(),
      team: liveTeamSchema,
      division: z.object({ id, name: z.string() }),
      status: livePlayerStatusSchema,
    }),
  ),
});

export const liveEventPlayerDayInputSchema = z.object({
  slug: z.string().min(1).max(96),
  subject: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("player"),
      playerKey: z.string().min(3).max(80),
    }),
    z.object({ kind: z.literal("team"), teamId: id }),
  ]),
});

const poolTable = z.object({
  key: z.string(),
  complete: z.boolean(),
  played: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  advanceCount: z.number().int().nonnegative(),
  rows: z.array(
    z.object({
      team: liveTeamSchema,
      rank: z.number().int().positive(),
      played: z.number().int().nonnegative(),
      wins: z.number().int().nonnegative(),
      losses: z.number().int().nonnegative(),
      setsFor: z.number().int().nonnegative(),
      setsAgainst: z.number().int().nonnegative(),
      pointsFor: z.number().int().nonnegative(),
      pointsAgainst: z.number().int().nonnegative(),
      standing: z.enum(["advances", "out", "open"]),
    }),
  ),
});

const courtNow = z.object({
  court: liveCourtSchema,
  now: liveMatchSchema.optional(),
  next: liveMatchSchema.optional(),
});

export const liveSnapshotInputSchema = z.object({
  slug: z.string().min(1).max(96),
  /** The version the client already holds. */
  version: z.string().max(120).optional(),
});
/** Poll this: `changed: false` costs one query and carries nothing else. */
export const liveSnapshotSchema = z.discriminatedUnion("changed", [
  z.object({ changed: z.literal(false), version: z.string() }),
  z.object({
    changed: z.literal(true),
    version: z.string(),
    event: liveEventRefSchema,
    courts: z.array(courtNow),
    divisions: z.array(
      z.object({
        id,
        name: z.string(),
        format: z.string(),
        pools: z.array(poolTable),
        matches: z.array(liveMatchSchema),
        championTeamId: id.optional(),
      }),
    ),
  }),
]);

/** Which public event a match belongs to (an old match address finds its page). */
export const liveMatchEventInputSchema = z.object({ matchId: id });
export const liveMatchEventSchema = z.object({
  slug: z.string(),
  divisionId: id,
});

// --- The desk -------------------------------------------------------------

export const liveDeskInputSchema = z.object({ sessionId: id });
export const liveDeskSchema = z.object({
  event: liveEventRefSchema,
  version: z.string(),
  /** `assigned`: a scorer, who sees only the courts of their own matches. */
  scope: z.enum(["all", "assigned"]),
  can: z.object({
    assignCourts: z.boolean(),
    recordResults: z.boolean(),
    callTeams: z.boolean(),
    delay: z.boolean(),
    score: z.boolean(),
  }),
  autoAssignCourts: z.boolean(),
  courts: z.array(
    courtNow.extend({
      /** Undecided matches planned on this court after the next one. */
      later: z.number().int().nonnegative(),
    }),
  ),
  queue: z.array(
    z.object({
      position: z.number().int().positive(),
      match: liveMatchSchema,
      free: z.boolean(),
      waitingOn: z
        .object({
          reason: z.enum(["team-on-court", "team-ahead-in-queue", "held"]),
          matchId: id.optional(),
        })
        .optional(),
    }),
  ),
  proposals: z.array(
    z.object({
      matchId: id,
      courtId: id,
      reason: z.enum(["planned", "next-in-queue"]),
    }),
  ),
  delays: z.array(
    z.object({
      match: liveMatchSchema,
      minutes: z.number().int().positive(),
      reason: z.string(),
      at: dateTime,
    }),
  ),
  /** Reported but unconfirmed, disputed or stopped: a director decides. */
  needsDecision: z.array(liveMatchSchema),
  calls: z.array(
    z.object({
      id,
      matchId: id,
      calledAt: dateTime,
      called: z.number().int().nonnegative(),
      opened: z.number().int().nonnegative(),
    }),
  ),
  counts: z.object({
    matches: z.number().int().nonnegative(),
    decided: z.number().int().nonnegative(),
    live: z.number().int().nonnegative(),
    ready: z.number().int().nonnegative(),
    waiting: z.number().int().nonnegative(),
    courtsInUse: z.number().int().nonnegative(),
    courtsFree: z.number().int().nonnegative(),
  }),
});
export type LiveDesk = z.infer<typeof liveDeskSchema>;

export const liveOperatorPlayersInputSchema = z.object({
  sessionId: id,
  query: z.string().trim().min(2).max(60),
});
export const liveOperatorPlayersSchema = z.object({
  results: z.array(
    z.object({
      personId: id,
      name: z.string(),
      junior: z.boolean(),
      team: liveTeamSchema,
      division: z.object({ id, name: z.string() }),
      status: livePlayerStatusSchema,
      matchId: id.optional(),
      checkedInAt: dateTime.optional(),
      call: z
        .object({ calledAt: dateTime, openedAt: dateTime.optional() })
        .optional(),
    }),
  ),
});

// --- Results --------------------------------------------------------------

export const liveResultInputSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("score"),
    /** [team A, team B] per set, in order. */
    sets: z
      .array(
        z.tuple([
          z.number().int().min(0).max(99),
          z.number().int().min(0).max(99),
        ]),
      )
      .min(1)
      .max(5),
  }),
  z.object({ kind: z.literal("forfeit"), forfeitTeamId: id }),
]);
export type LiveResultInput = z.infer<typeof liveResultInputSchema>;

export const liveResultPreviewInputSchema = z.object({
  matchId: id,
  result: liveResultInputSchema,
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
export const liveResultPreviewSchema = z.object({
  match: liveMatchSchema,
  winner: liveTeamSchema,
  /** The result that stands today, when this is a correction. */
  replaces: liveScoreSchema.optional(),
  downstream: z.array(downstreamChange),
  /** Matches that already started or finished with the teams this would change. */
  blocked: z.array(
    z.object({
      match: liveMatchSchema,
      reason: z.enum(["started", "decided"]),
    }),
  ),
  /** Sand Rating changes from the earlier result are not reversed. */
  ratingAlreadyApplied: z.boolean(),
  canConfirm: z.boolean(),
  /** Pass back to confirm exactly what was reviewed. */
  previewHash: z.string(),
});
export const liveRecordResultInputSchema = z.object({
  matchId: id,
  result: liveResultInputSchema,
  previewHash: z.string().min(8).max(128),
  reason,
  confirmed: z.literal(true),
  idempotencyKey,
});
export const liveRecordResultSchema = z.object({
  match: liveMatchSchema,
  revision: z.number().int().positive(),
  downstream: z.array(downstreamChange),
  autoAssigned: z.array(z.object({ matchId: id, courtId: id })),
});

export const liveForfeitInputSchema = z.object({
  matchId: id,
  forfeitTeamId: id,
  previewHash: z.string().min(8).max(128),
  reason,
  confirmed: z.literal(true),
  idempotencyKey,
});

export const liveResolveDivisionInputSchema = z.object({
  divisionId: id,
  idempotencyKey,
});
export const liveResolveDivisionSchema = z.object({
  divisionId: id,
  written: z.number().int().nonnegative(),
  playoffAdded: z.number().int().nonnegative(),
  blocked: z.number().int().nonnegative(),
});

// --- Courts ---------------------------------------------------------------

export const liveAssignCourtInputSchema = z.object({
  matchId: id,
  courtId: id,
  scheduledAt: dateTime.optional(),
  reason,
  confirmed: z.literal(true),
  idempotencyKey,
});
export const liveScheduleResultSchema = z.object({
  changed: z.array(
    z.object({
      matchId: id,
      court: liveCourtSchema.optional(),
      scheduledAt: dateTime.optional(),
    }),
  ),
});
export const liveDelayInputSchema = z.object({
  matchId: id,
  minutes: z.number().int().min(1).max(240),
  /** Also move the later matches planned on the same court. */
  cascade: z.boolean().default(false),
  reason,
  confirmed: z.literal(true),
  idempotencyKey,
});
export const liveCourtProposalsSchema = z.object({
  autoAssignCourts: z.boolean(),
  proposals: z.array(
    z.object({
      match: liveMatchSchema,
      court: liveCourtSchema,
      reason: z.enum(["planned", "next-in-queue"]),
    }),
  ),
});
export const liveApplyProposalsInputSchema = z.object({
  sessionId: id,
  proposals: z
    .array(z.object({ matchId: id, courtId: id }))
    .min(1)
    .max(64),
  confirmed: z.literal(true),
  idempotencyKey,
});
export const liveAutoAssignInputSchema = z.object({
  sessionId: id,
  enabled: z.boolean(),
  confirmed: z.literal(true),
  idempotencyKey,
});
export const liveAutoAssignSchema = z.object({ autoAssignCourts: z.boolean() });

/** LIVE-FINISH. Whether signed-out visitors see court numbers at this event. */
export const liveSpectatorCourtsInputSchema = z.object({
  sessionId: id,
  visible: z.boolean(),
  confirmed: z.literal(true),
  idempotencyKey,
});
export const liveSpectatorCourtsSchema = z.object({
  spectatorsSeeCourts: z.boolean(),
});

/**
 * LIVE-FINISH. Publishing the schedule before going live: what would be
 * shown, who is told and what still blocks it. Reading it changes nothing.
 */
export const livePublishSchedulePreviewInputSchema = z.object({
  sessionId: id,
});
export const livePublishSchedulePreviewSchema = z.object({
  phase: z.enum(["upcoming", "live", "finished", "confirmed"]),
  publishedAt: z.string().optional(),
  divisions: z.array(
    z.object({
      id,
      name: z.string(),
      matches: z.number().int().nonnegative(),
      scheduled: z.number().int().nonnegative(),
      withCourt: z.number().int().nonnegative(),
    }),
  ),
  /** Each a short sentence naming what is missing, in the server's words. */
  blockers: z.array(z.string()),
  /** Entered players (and verified guardians of juniors) who would be told. */
  peopleTold: z.number().int().nonnegative(),
  canPublish: z.boolean(),
  previewHash: z.string(),
});
export const livePublishScheduleInputSchema = z.object({
  sessionId: id,
  previewHash: z.string().min(8).max(128),
  confirmed: z.literal(true),
  idempotencyKey,
});
export const livePublishScheduleSchema = z.object({
  publishedAt: z.string(),
  alreadyPublished: z.boolean(),
  notices: z.object({
    sent: z.number().int().nonnegative(),
    notConfigured: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
  }),
});

export const liveCallInputSchema = z.object({
  matchId: id,
  confirmed: z.literal(true),
  idempotencyKey,
});
export const liveNoticeSummarySchema = z.object({
  sent: z.number().int().nonnegative(),
  notConfigured: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
});
export const liveCallSchema = z.object({
  callId: id,
  court: liveCourtSchema,
  called: z.number().int().nonnegative(),
  notices: liveNoticeSummarySchema,
});
export const liveOpenCallInputSchema = z.object({ callId: id });
export const liveOpenCallSchema = z.object({ opened: z.boolean() });

// --- Following and privacy ------------------------------------------------

export const liveFollowInputSchema = z.object({ sessionId: id, teamId: id });
export const liveFollowsInputSchema = z.object({ sessionId: id });
export const liveFollowsSchema = z.object({ teamIds: z.array(id) });

export const liveSettingsInputSchema = z.object({
  /** A junior the caller is a verified guardian of. Omit for yourself. */
  personId: id.optional(),
});
export const liveSettingsSchema = z.object({
  hideFromEventSearch: z.boolean(),
});
export const liveSetHiddenInputSchema = z.object({
  hidden: z.boolean(),
  personId: id.optional(),
});

// --- The three HQ procedures ----------------------------------------------

export const liveMessageEntrantsInputSchema = z.object({
  sessionId: id,
  /** One division only; omit for everyone entered in the event. */
  divisionId: id.optional(),
  /**
   * LIVE-FINISH. Only these teams of the event (for example the teams not
   * checked in). The Send review then reaches their players alone.
   */
  teamIds: z.array(id).min(1).max(64).optional(),
  text: z.string().trim().min(1).max(4000),
  /** A court or time change is `operational`: not held by quiet hours. */
  kind: z.enum(["conversation", "operational"]).default("conversation"),
});
/** A Send review. Nothing was sent: a person confirms it in Concierge. */
export const liveMessageEntrantsSchema = z.object({
  sent: z.literal(false),
  conversationId: id,
  review: conciergeSendProposalSchema.optional(),
});

export const liveFeePreviewInputSchema = z.object({
  divisionId: id,
  entryFeeMinor: z.number().int().min(0).max(10_000_000),
});
export const liveFeePreviewSchema = z.object({
  divisionId: id,
  currency: z.string().length(3),
  currentFeeMinor: z.number().int().nonnegative(),
  newFeeMinor: z.number().int().nonnegative(),
  entrants: z.array(
    z.object({
      teamName: z.string(),
      payerName: z.string(),
      paidMinor: z.number().int().nonnegative(),
      refundedMinor: z.number().int().nonnegative(),
      /** Positive: they paid more than the new fee. Negative: less. */
      differenceMinor: z.number().int(),
      state: z.enum(["paid", "unpaid", "complimentary", "refunded"]),
    }),
  ),
  totals: z.object({
    paidEntrants: z.number().int().nonnegative(),
    overpaidMinor: z.number().int().nonnegative(),
    underpaidMinor: z.number().int().nonnegative(),
  }),
  previewHash: z.string(),
});
export const liveChangeFeeInputSchema = z.object({
  divisionId: id,
  entryFeeMinor: z.number().int().min(0).max(10_000_000),
  previewHash: z.string().min(8).max(128),
  reason,
  confirmed: z.literal(true),
  idempotencyKey,
});
/**
 * The fee is changed for entries from now on. Nobody was charged or
 * refunded: `toSettle` lists what a person may now refund or collect.
 */
export const liveChangeFeeSchema = z.object({
  divisionId: id,
  entryFeeMinor: z.number().int().nonnegative(),
  currency: z.string().length(3),
  moneyMoved: z.literal(false),
  toSettle: z.object({
    overpaidEntrants: z.number().int().nonnegative(),
    overpaidMinor: z.number().int().nonnegative(),
    underpaidEntrants: z.number().int().nonnegative(),
    underpaidMinor: z.number().int().nonnegative(),
  }),
});

/** The inferred answers, for the screens that render them. */
export type LiveSnapshotAnswer = z.infer<typeof liveSnapshotSchema>;
export type LiveEventDay = z.infer<typeof liveEventDaySchema>;
export type LivePlayerEventDay = z.infer<typeof livePlayerEventDaySchema>;
export type LiveEventPlayers = z.infer<typeof liveEventPlayersSchema>;
