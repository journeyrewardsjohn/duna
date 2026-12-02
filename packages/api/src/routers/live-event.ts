/**
 * Router seam: live, second package (owner: LIVE-API-2). Procedure records
 * spread into the three Duna Live routers in ./live.ts:
 *
 *   operator.live       takeOverScoring, removeScorekeeper,
 *                       lockScoringToStaff, overrideScore: `matches:score`
 *                       AND `sessions:write` (the scope that records
 *                       results); setScoreAccess, assignOfficiatingTeam:
 *                       `sessions:write`.
 *   player.live.scoring any signed-in person; the event's "Who may keep
 *                       score" decides who is let in.
 *   public.live         matchScoring: point by point, pollable.
 *
 * Shapes in ../contracts/live-event.ts; services in ../services/live/.
 * Every write is idempotent and audited. docs/product/duna-live.md.
 */
import {
  liveCorrectionPreviewOutput,
  liveEndMatchPreviewOutput,
  liveScoringWriteOutput,
} from "../router-outputs";
import { TRPCError } from "@trpc/server";
import {
  organizationProcedure,
  protectedProcedure,
  publicProcedure,
  rateLimitMiddleware,
  router,
} from "../auth";
import type { ApiActor } from "../context";
import {
  liveAssignOfficiatingInputSchema,
  liveAssignOfficiatingSchema,
  liveClaimScoringInputSchema,
  liveClaimScoringSchema,
  liveConfirmPreviewSchema,
  liveConfirmResultsInputSchema,
  liveConfirmResultsSchema,
  liveDivisionPrizeSchema,
  liveEditPrizeSplitInputSchema,
  liveEditPrizeSplitSchema,
  liveFinalResultsInputSchema,
  liveFinalResultsSchema,
  liveFinishEventInputSchema,
  liveFinishEventSchema,
  liveFinishPreviewInputSchema,
  liveFinishPreviewSchema,
  liveMarkPrizeAwardInputSchema,
  liveMarkPrizeAwardSchema,
  liveOperatorPrizesInputSchema,
  liveOperatorPrizesSchema,
  livePublicPrizesInputSchema,
  livePublicPrizesSchema,
  liveReopenResultsInputSchema,
  liveReopenResultsSchema,
  liveSetDivisionPrizesInputSchema,
  liveUnpublishEventInputSchema,
  liveUnpublishEventSchema,
  liveCorrectMatchResultInputSchema,
  liveCorrectMatchResultSchema,
  liveCorrectionPreviewInputSchema,
  liveCorrectionsInputSchema,
  liveCorrectionsSchema,
  liveEndMatchInputSchema,
  liveEndMatchPreviewInputSchema,
  liveEndSetInputSchema,
  liveEntryExceptionInputSchema,
  liveEntryExceptionSchema,
  liveMyEntryAccessInputSchema,
  liveMyEntryAccessSchema,
  liveOperatorEntryAccessInputSchema,
  liveOperatorEntryAccessSchema,
  livePublicEntryAccessInputSchema,
  livePublicEntryAccessSchema,
  liveSetEntryAccessInputSchema,
  liveLockScoringInputSchema,
  liveLockScoringSchema,
  liveMatchScoringInputSchema,
  liveMatchScoringSchema,
  liveOverrideScoreInputSchema,
  liveOverrideScoreSchema,
  liveRecordPointInputSchema,
  liveReleaseScoringInputSchema,
  liveReleaseScoringSchema,
  liveRemoveScorekeeperInputSchema,
  liveRemoveScorekeeperSchema,
  liveScoreAccessAnswerSchema,
  liveScoringHeartbeatInputSchema,
  liveScoringHeartbeatSchema,
  liveScoringStateInputSchema,
  liveScoringStateSchema,
  liveSetScoreAccessInputSchema,
  liveTakeOverScoringInputSchema,
  liveUndoPointInputSchema,
} from "../contracts/live-event";
import { executeIdempotent } from "../idempotency";
import { usesDemoData } from "../services/data-source";
import {
  LiveError,
  deskViewer,
  guardedLive,
  ownedEvent,
  writeContext,
} from "../services/live";
import {
  applyCorrection,
  loadCorrectionLog,
  previewCorrection,
} from "../services/live/corrections";
import { liveEventDemo } from "../services/live/demo-event";
import {
  confirmResults,
  finishEvent,
  loadFinalResults,
  mayReopenResults,
  previewConfirmResults,
  previewFinishEvent,
  reopenResults,
  unpublishEvent,
} from "../services/live/finish";
import {
  editPrizeSplit,
  loadOperatorPrizes,
  loadPublicPrizes,
  markPrizeAward,
  setDivisionPrizes,
} from "../services/live/prizes";
import {
  loadMyEntryAccess,
  loadOperatorEntryAccess,
  loadPublicEntryAccess,
  setEntryAccess,
  setEntryException,
} from "../services/live/entry-access";
import {
  assignOfficiatingTeam,
  loadScoreAccess,
  setScoreAccess,
} from "../services/live/scorekeeper";
import {
  claimMatchScoring,
  endMatch,
  endSet,
  heartbeat,
  loadPublicMatchScoring,
  loadScoringState,
  lockMatchScoring,
  overrideScore,
  previewEndMatch,
  recordPoints,
  releaseMatchScoring,
  removeMatchScorekeeper,
  takeOverScoring,
  undoPoint,
} from "../services/live/scoring";

export const manage = organizationProcedure("sessions:write").use(
  rateLimitMiddleware({
    id: "live-manage",
    capacity: 120,
    refillPerMinute: 120,
    scope: "organization",
  }),
);
/**
 * Results change who plays next: the two scopes of the people who record
 * results (owner, director, manager), never a scorer's one.
 */
export const results = organizationProcedure("matches:score").use(
  ({ ctx, next }) => {
    if (
      !ctx.actor.scopes.includes("*") &&
      !ctx.actor.scopes.includes("sessions:write")
    ) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Missing required scope: sessions:write",
      });
    }
    return next();
  },
);
/** Points arrive one at a time from a whole event's courts. */
const scorer = protectedProcedure.use(
  rateLimitMiddleware({
    id: "live-scoring",
    capacity: 240,
    refillPerMinute: 240,
  }),
);

export interface Ctx {
  readonly actor: ApiActor;
  readonly organizationId?: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}

export function idempotent<T extends object>(
  ctx: Ctx,
  procedure: string,
  key: string,
  request: Record<string, unknown>,
  execute: () => Promise<T>,
): Promise<T> {
  return guardedLive(async () => {
    const { result } = await executeIdempotent({
      key,
      procedure,
      personId: ctx.actor.personId,
      ...(ctx.organizationId ? { organizationId: ctx.organizationId } : {}),
      request: JSON.parse(JSON.stringify(request)) as Record<string, never>,
      now: ctx.now,
      execute,
    });
    return result;
  });
}

export const meta = (ctx: Ctx) => ({
  requestId: ctx.requestId,
  ...(ctx.ipAddress ? { ipAddress: ctx.ipAddress } : {}),
  now: ctx.now,
});

// --- 1. Scorekeeper and point-by-point scoring -----------------------------

/** `player.live.scoring`: any signed-in person, by the event's rule. */
export const liveScoringRouter = router({
  /** The score sheet: the log, the score, who keeps it, may I. Pollable. */
  state: protectedProcedure
    .input(liveScoringStateInputSchema)
    .output(liveScoringStateSchema)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveEventDemo.scoringState(input)
          : loadScoringState({ actor: ctx.actor, ...input, now: ctx.now }),
      ),
    ),
  /** Become the scorekeeper. Refused, with the name, while another person is. */
  claim: scorer
    .input(liveClaimScoringInputSchema)
    .output(liveClaimScoringSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return guardedLive(async () => liveEventDemo.claim(input));
      return idempotent(
        ctx,
        "player.live.scoring.claim",
        input.idempotencyKey,
        input,
        () =>
          claimMatchScoring({
            ...meta(ctx),
            actor: ctx.actor,
            matchId: input.matchId,
            deviceId: input.deviceId,
            surface: input.surface,
            ...(input.initialServer
              ? { initialServer: input.initialServer }
              : {}),
          }),
      );
    }),
  release: scorer
    .input(liveReleaseScoringInputSchema)
    .output(liveReleaseScoringSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) return { released: true };
      return idempotent(
        ctx,
        "player.live.scoring.release",
        input.idempotencyKey,
        input,
        () =>
          releaseMatchScoring({
            ...meta(ctx),
            actor: ctx.actor,
            matchId: input.matchId,
          }),
      );
    }),
  /** "Still here", every 30 seconds while the score sheet is open. */
  heartbeat: scorer
    .input(liveScoringHeartbeatInputSchema)
    .output(liveScoringHeartbeatSchema)
    .mutation(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveEventDemo.heartbeat()
          : heartbeat({ actor: ctx.actor, ...input, now: ctx.now }),
      ),
    ),
  /** Points, timeouts and undos from the device's queue, oldest first. */
  recordPoint: scorer
    .input(liveRecordPointInputSchema)
    .output(liveScoringWriteOutput)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return guardedLive(async () => liveEventDemo.write(input.matchId));
      return idempotent(
        ctx,
        "player.live.scoring.recordPoint",
        input.idempotencyKey,
        input,
        () =>
          recordPoints({
            ...meta(ctx),
            actor: ctx.actor,
            matchId: input.matchId,
            deviceId: input.deviceId,
            surface: input.surface,
            entries: input.entries,
          }),
      );
    }),
  undo: scorer
    .input(liveUndoPointInputSchema)
    .output(liveScoringWriteOutput)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return guardedLive(async () => liveEventDemo.write(input.matchId));
      return idempotent(
        ctx,
        "player.live.scoring.undo",
        input.idempotencyKey,
        input,
        () => undoPoint({ ...meta(ctx), actor: ctx.actor, ...input }),
      );
    }),
  /** Close the set in play at its score (a time cap). */
  endSet: scorer
    .input(liveEndSetInputSchema)
    .output(liveScoringWriteOutput)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return guardedLive(async () => liveEventDemo.write(input.matchId));
      return idempotent(
        ctx,
        "player.live.scoring.endSet",
        input.idempotencyKey,
        input,
        () => endSet({ ...meta(ctx), actor: ctx.actor, ...input }),
      );
    }),
  /** Before the entry that ends the match: the final score, what advances. */
  endMatchPreview: protectedProcedure
    .input(liveEndMatchPreviewInputSchema)
    .output(liveEndMatchPreviewOutput)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveEventDemo.endMatchPreview(input.matchId)
          : previewEndMatch({ actor: ctx.actor, ...input, now: ctx.now }),
      ),
    ),
  /** A retirement, or closing the last set at its score. */
  endMatch: scorer
    .input(liveEndMatchInputSchema)
    .output(liveScoringWriteOutput)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return guardedLive(async () => liveEventDemo.write(input.matchId));
      return idempotent(
        ctx,
        "player.live.scoring.endMatch",
        input.idempotencyKey,
        input,
        () => endMatch({ ...meta(ctx), actor: ctx.actor, ...input }),
      );
    }),
});

/** Spread into `operator.live`. */
export const liveEventOperatorProcedures = {
  /** Club staff become the scorekeeper, whoever was. */
  takeOverScoring: results
    .input(liveTakeOverScoringInputSchema)
    .output(liveClaimScoringSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return guardedLive(async () => liveEventDemo.claim(input, true));
      return idempotent(
        ctx,
        "operator.live.takeOverScoring",
        input.idempotencyKey,
        input,
        () =>
          takeOverScoring({
            ...meta(ctx),
            actor: ctx.actor,
            organizationId: ctx.organizationId,
            matchId: input.matchId,
            deviceId: input.deviceId,
            surface: input.surface,
            ...(input.initialServer
              ? { initialServer: input.initialServer }
              : {}),
            ...(input.reason ? { reason: input.reason } : {}),
          }),
      );
    }),
  removeScorekeeper: results
    .input(liveRemoveScorekeeperInputSchema)
    .output(liveRemoveScorekeeperSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) return { removed: true };
      return idempotent(
        ctx,
        "operator.live.removeScorekeeper",
        input.idempotencyKey,
        input,
        () =>
          removeMatchScorekeeper({
            ...meta(ctx),
            actor: ctx.actor,
            organizationId: ctx.organizationId,
            matchId: input.matchId,
            reason: input.reason,
          }),
      );
    }),
  /** Only club staff keep this match's score (or lift that again). */
  lockScoringToStaff: results
    .input(liveLockScoringInputSchema)
    .output(liveLockScoringSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return { lockedToStaff: input.locked, scorekeeperRemoved: false };
      return idempotent(
        ctx,
        "operator.live.lockScoringToStaff",
        input.idempotencyKey,
        input,
        () =>
          lockMatchScoring({
            ...meta(ctx),
            actor: ctx.actor,
            organizationId: ctx.organizationId,
            matchId: input.matchId,
            locked: input.locked,
            reason: input.reason,
          }),
      );
    }),
  /** Set the points of the set in play, or the whole result, with a reason. */
  overrideScore: results
    .input(liveOverrideScoreInputSchema)
    .output(liveOverrideScoreSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return guardedLive(async () => liveEventDemo.override(input));
      return idempotent(
        ctx,
        "operator.live.overrideScore",
        input.idempotencyKey,
        input,
        () =>
          overrideScore({
            ...meta(ctx),
            actor: ctx.actor,
            organizationId: ctx.organizationId,
            matchId: input.matchId,
            target: input.target,
            reason: input.reason,
          }),
      );
    }),
  /** The event's "Who may keep score" as it stands. */
  scoreAccess: organizationProcedure("sessions:read")
    .input(liveOperatorEntryAccessInputSchema)
    .output(liveScoreAccessAnswerSchema)
    .query(({ input, ctx }) =>
      guardedLive(async () => {
        if (usesDemoData())
          return liveEventDemo.scoreAccess({ sessionId: input.sessionId });
        await ownedEvent(ctx.organizationId, input.sessionId);
        return loadScoreAccess({ sessionId: input.sessionId });
      }),
    ),
  /** The event's "Who may keep score". */
  setScoreAccess: manage
    .input(liveSetScoreAccessInputSchema)
    .output(liveScoreAccessAnswerSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) return { scoreAccess: input.access };
      return idempotent(
        ctx,
        "operator.live.setScoreAccess",
        input.idempotencyKey,
        input,
        async () => {
          await ownedEvent(ctx.organizationId, input.sessionId);
          return setScoreAccess({
            ...meta(ctx),
            organizationId: ctx.organizationId,
            actorPersonId: ctx.actor.personId,
            sessionId: input.sessionId,
            access: input.access,
          });
        },
      );
    }),
  /** The team that officiates a match (its players score as officials). */
  assignOfficiatingTeam: manage
    .input(liveAssignOfficiatingInputSchema)
    .output(liveAssignOfficiatingSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return {
          matchId: input.matchId,
          ...(input.teamId ? { officiatingTeamId: input.teamId } : {}),
        };
      return idempotent(
        ctx,
        "operator.live.assignOfficiatingTeam",
        input.idempotencyKey,
        input,
        () =>
          assignOfficiatingTeam({
            ...meta(ctx),
            organizationId: ctx.organizationId,
            actorPersonId: ctx.actor.personId,
            matchId: input.matchId,
            ...(input.teamId ? { teamId: input.teamId } : {}),
          }),
      );
    }),
};

// --- 2. Correcting a past match ---------------------------------------------

/** Spread into `operator.live`. */
export const liveCorrectionProcedures = {
  /** Exactly what a correction changes, and which later matches need a choice. */
  correctMatchResultPreview: results
    .input(liveCorrectionPreviewInputSchema)
    .output(liveCorrectionPreviewOutput)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveEventDemo.correctionPreview({ ...input, now: ctx.now })
          : previewCorrection({
              organizationId: ctx.organizationId,
              matchId: input.matchId,
              result: input.result,
              choices: input.choices,
              now: ctx.now,
            }),
      ),
    ),
  /** Apply the reviewed correction with the director's choices. */
  correctMatchResult: results
    .input(liveCorrectMatchResultInputSchema)
    .output(liveCorrectMatchResultSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return guardedLive(async () =>
          liveEventDemo.correct({ ...input, now: ctx.now }),
        );
      return idempotent(
        ctx,
        "operator.live.correctMatchResult",
        input.idempotencyKey,
        input,
        async () => {
          const applied = await applyCorrection({
            ...writeContext(ctx),
            matchId: input.matchId,
            result: input.result,
            choices: input.choices,
            previewHash: input.previewHash,
            reason: input.reason,
          });
          return {
            correctionId: applied.correctionId,
            match: applied.match,
            revision: applied.revision,
            downstream: applied.downstream,
            replays: [...applied.replays],
            ratingRecomputed: applied.ratingRecomputed,
            predictionsResettled: applied.predictionsResettled,
            notices: applied.notices,
          };
        },
      );
    }),
  /** The correction log, with reasons: the people who run the day. */
  corrections: organizationProcedure("sessions:read")
    .input(liveCorrectionsInputSchema)
    .output(liveCorrectionsSchema)
    .query(({ input, ctx }) =>
      guardedLive(async () => {
        if (deskViewer(ctx.actor).scope !== "all") {
          throw new LiveError(
            "FORBIDDEN",
            "The correction log is for the people who run the event.",
          );
        }
        return usesDemoData()
          ? liveEventDemo.corrections(input)
          : loadCorrectionLog({
              organizationId: ctx.organizationId,
              sessionId: input.sessionId,
            });
      }),
    ),
};

// --- 3. Members-only entry ----------------------------------------------------

/** Spread into `operator.live`. */
export const liveEntryAccessProcedures = {
  /** The rules, the club's memberships to choose from, the desk exceptions. */
  entryAccess: organizationProcedure("sessions:read")
    .input(liveOperatorEntryAccessInputSchema)
    .output(liveOperatorEntryAccessSchema)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveEventDemo.operatorEntryAccess(input)
          : loadOperatorEntryAccess({
              organizationId: ctx.organizationId,
              sessionId: input.sessionId,
            }),
      ),
    ),
  /** Everyone or members only, for the event or for one division. */
  setEntryAccess: manage
    .input(liveSetEntryAccessInputSchema)
    .output(liveOperatorEntryAccessSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return guardedLive(async () =>
          liveEventDemo.operatorEntryAccess(input),
        );
      return idempotent(
        ctx,
        "operator.live.setEntryAccess",
        input.idempotencyKey,
        input,
        () =>
          setEntryAccess({
            ...meta(ctx),
            organizationId: ctx.organizationId,
            actorPersonId: ctx.actor.personId,
            sessionId: input.sessionId,
            ...(input.divisionId ? { divisionId: input.divisionId } : {}),
            rule: input.rule,
          }),
      );
    }),
  /** From the desk: let a named non-member enter this event. */
  allowNonMemberEntry: manage
    .input(liveEntryExceptionInputSchema)
    .output(liveEntryExceptionSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return { personId: input.personId, allowed: input.allowed };
      return idempotent(
        ctx,
        "operator.live.allowNonMemberEntry",
        input.idempotencyKey,
        input,
        () =>
          setEntryException({
            ...meta(ctx),
            organizationId: ctx.organizationId,
            actorPersonId: ctx.actor.personId,
            sessionId: input.sessionId,
            personId: input.personId,
            allowed: input.allowed,
            reason: input.reason,
          }),
      );
    }),
};

// --- 4. Finishing an event and confirming results ------------------------------

/** Only the owner unlocks confirmed results. */
const owner = organizationProcedure("sessions:write").use(({ ctx, next }) => {
  if (!mayReopenResults(ctx.actor)) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Only the club's owner can reopen confirmed results.",
    });
  }
  return next();
});

/** Spread into `operator.live`. */
export const liveFinishProcedures = {
  /** What blocks finishing, and what needs a decision first. */
  finishEventPreview: manage
    .input(liveFinishPreviewInputSchema)
    .output(liveFinishPreviewSchema)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveEventDemo.finishPreview(input)
          : previewFinishEvent({
              organizationId: ctx.organizationId,
              sessionId: input.sessionId,
            }),
      ),
    ),
  /** Live to Finished: scoring claims and court calls stop. */
  finishEvent: results
    .input(liveFinishEventInputSchema)
    .output(liveFinishEventSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return guardedLive(async () => liveEventDemo.finish(input, ctx.now));
      return idempotent(
        ctx,
        "operator.live.finishEvent",
        input.idempotencyKey,
        input,
        () =>
          finishEvent({
            ...writeContext(ctx),
            sessionId: input.sessionId,
            previewHash: input.previewHash,
            leaveUndecided: input.leaveUndecided,
          }),
      );
    }),
  /** The placings that confirming would fix. */
  confirmResultsPreview: manage
    .input(liveFinishPreviewInputSchema)
    .output(liveConfirmPreviewSchema)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveEventDemo.confirmPreview(input)
          : previewConfirmResults({
              organizationId: ctx.organizationId,
              sessionId: input.sessionId,
            }),
      ),
    ),
  /** Finished to Confirmed: results lock, placings are stored, entrants are told. */
  confirmResults: results
    .input(liveConfirmResultsInputSchema)
    .output(liveConfirmResultsSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return guardedLive(async () => liveEventDemo.confirm(input, ctx.now));
      return idempotent(
        ctx,
        "operator.live.confirmResults",
        input.idempotencyKey,
        input,
        () =>
          confirmResults({
            ...writeContext(ctx),
            sessionId: input.sessionId,
            previewHash: input.previewHash,
          }),
      );
    }),
  /** Unlock confirmed results (the owner), with a reason. */
  reopenResults: owner
    .input(liveReopenResultsInputSchema)
    .output(liveReopenResultsSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return guardedLive(async () => liveEventDemo.reopen(input));
      return idempotent(
        ctx,
        "operator.live.reopenResults",
        input.idempotencyKey,
        input,
        () =>
          reopenResults({
            ...writeContext(ctx),
            sessionId: input.sessionId,
            reason: input.reason,
            resumePlay: input.resumePlay,
          }),
      );
    }),
  /** A published event nobody has entered goes back to draft. */
  unpublishEvent: manage
    .input(liveUnpublishEventInputSchema)
    .output(liveUnpublishEventSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return guardedLive(async () => liveEventDemo.unpublish(input));
      return idempotent(
        ctx,
        "operator.live.unpublishEvent",
        input.idempotencyKey,
        input,
        () =>
          unpublishEvent({
            ...writeContext(ctx),
            sessionId: input.sessionId,
            reason: input.reason,
          }),
      );
    }),
};

// --- 5. Prize money --------------------------------------------------------------

/** Prize money is the club's money decision: the people who set fees. */
const money = organizationProcedure("payments:write");

/** Spread into `operator.live`. */
export const livePrizeProcedures = {
  /**
   * The prize tables and the total pool for anyone who runs the day; the
   * fee totals behind a percentage pool and the awards for `payments:read`.
   */
  prizes: organizationProcedure("sessions:read")
    .input(liveOperatorPrizesInputSchema)
    .output(liveOperatorPrizesSchema)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveEventDemo.operatorPrizes({ ...input, actor: ctx.actor })
          : loadOperatorPrizes({
              actor: ctx.actor,
              organizationId: ctx.organizationId,
              sessionId: input.sessionId,
              now: ctx.now,
            }),
      ),
    ),
  /** Set a division's prize money. Refused for a junior division. */
  setDivisionPrizes: money
    .input(liveSetDivisionPrizesInputSchema)
    .output(liveDivisionPrizeSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return guardedLive(async () => liveEventDemo.setPrizes(input));
      return idempotent(
        ctx,
        "operator.live.setDivisionPrizes",
        input.idempotencyKey,
        input,
        () =>
          setDivisionPrizes({
            ...writeContext(ctx),
            divisionId: input.divisionId,
            prize: input.prize,
          }),
      );
    }),
  /** Record that a prize was paid, and how. Moves no money. */
  markPrizeAward: money
    .input(liveMarkPrizeAwardInputSchema)
    .output(liveMarkPrizeAwardSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return {
          awardId: input.awardId,
          status: input.paid ? ("marked_paid" as const) : ("owed" as const),
          moneyMoved: false as const,
        };
      return idempotent(
        ctx,
        "operator.live.markPrizeAward",
        input.idempotencyKey,
        input,
        async () => ({
          ...(await markPrizeAward({
            ...writeContext(ctx),
            awardId: input.awardId,
            paid: input.paid,
            ...(input.how ? { how: input.how } : {}),
          })),
          moneyMoved: false as const,
        }),
      );
    }),
  /** Change how an award is split between the team's players. */
  editPrizeSplit: money
    .input(liveEditPrizeSplitInputSchema)
    .output(liveEditPrizeSplitSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) return { awardId: input.awardId, split: input.split };
      return idempotent(
        ctx,
        "operator.live.editPrizeSplit",
        input.idempotencyKey,
        input,
        () =>
          editPrizeSplit({
            ...writeContext(ctx),
            awardId: input.awardId,
            split: input.split,
          }),
      );
    }),
};

/** Spread into `player.live`. */
export const liveEventPlayerProcedures = {
  /** May I (or my junior) enter, and if not: which memberships, where to join. */
  entryAccess: protectedProcedure
    .input(liveMyEntryAccessInputSchema)
    .output(liveMyEntryAccessSchema)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveEventDemo.myEntryAccess(input)
          : loadMyEntryAccess({ actor: ctx.actor, ...input, now: ctx.now }),
      ),
    ),
};

/** Spread into `public.live`. */
export const liveEventPublicProcedures = {
  /** Final placings as the last confirmation stored them. Pollable. */
  finalResults: publicProcedure
    .input(liveFinalResultsInputSchema)
    .output(liveFinalResultsSchema)
    .query(({ input }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveEventDemo.finalResults(input)
          : loadFinalResults(input),
      ),
    ),
  /** Each division's prize table and the event's total prize pool. */
  prizes: publicProcedure
    .input(livePublicPrizesInputSchema)
    .output(livePublicPrizesSchema)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveEventDemo.publicPrizes(input)
          : loadPublicPrizes({ slug: input.slug, now: ctx.now }),
      ),
    ),
  /** "Members only", and which memberships qualify by name. */
  entryAccess: publicProcedure
    .input(livePublicEntryAccessInputSchema)
    .output(livePublicEntryAccessSchema)
    .query(({ input }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveEventDemo.publicEntryAccess(input)
          : loadPublicEntryAccess(input),
      ),
    ),
  /** Point by point for one match. Unchanged costs one query. */
  matchScoring: publicProcedure
    .input(liveMatchScoringInputSchema)
    .output(liveMatchScoringSchema)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveEventDemo.matchScoring(input)
          : loadPublicMatchScoring({ ...input, now: ctx.now }),
      ),
    ),
};
