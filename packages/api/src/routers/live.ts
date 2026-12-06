/**
 * Router seam: live (owner: LIVE-API). Duna Live: tournament day across HQ,
 * the public site, Player and Pro. Shapes in ../contracts/live.ts; service in
 * ../services/live/ (docs/product/duna-live.md).
 *
 * Mounted once in ../router.ts:
 *   operator.live  organizationProcedure. Read the desk `sessions:read`;
 *                  courts, calls, delays `sessions:write`; results and
 *                  forfeits `matches:score` AND `sessions:write`; message
 *                  entrants `messages:propose`; change a fee `payments:write`.
 *   player.live    protectedProcedure: my day (or my junior's), follows,
 *                  opening a call, "hide me from event search".
 *   public.live    publicProcedure: the pollable snapshot, player search and
 *                  a player's or team's day.
 *
 * Every change is confirmed by a person, carries a reason where it alters
 * the day, and is idempotent. No output here carries money except the fee
 * change. Demo mode answers from @duna/core/demo/live and saves nothing.
 */
import {
  liveEventDayOutput,
  livePlayerEventDayOutput,
  liveSettingsOutput,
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
  liveApplyProposalsInputSchema,
  liveAssignCourtInputSchema,
  liveAutoAssignInputSchema,
  liveAutoAssignSchema,
  liveCallInputSchema,
  liveCallSchema,
  liveChangeFeeInputSchema,
  liveChangeFeeSchema,
  liveCourtProposalsSchema,
  liveDelayInputSchema,
  liveDeskInputSchema,
  liveDeskSchema,
  liveEventDayInputSchema,
  liveEventPlayerDayInputSchema,
  liveEventPlayersInputSchema,
  liveEventPlayersSchema,
  liveFeePreviewInputSchema,
  liveFeePreviewSchema,
  liveFollowInputSchema,
  liveFollowsInputSchema,
  liveFollowsSchema,
  liveForfeitInputSchema,
  liveMatchEventInputSchema,
  liveMatchEventSchema,
  liveMessageEntrantsInputSchema,
  liveMessageEntrantsSchema,
  livePublishScheduleInputSchema,
  livePublishSchedulePreviewInputSchema,
  livePublishSchedulePreviewSchema,
  livePublishScheduleSchema,
  liveSpectatorCourtsInputSchema,
  liveSpectatorCourtsSchema,
  liveOpenCallInputSchema,
  liveOpenCallSchema,
  liveOperatorPlayersInputSchema,
  liveOperatorPlayersSchema,
  liveRecordResultInputSchema,
  liveRecordResultSchema,
  liveResolveDivisionInputSchema,
  liveResolveDivisionSchema,
  liveResultPreviewInputSchema,
  liveResultPreviewSchema,
  liveScheduleResultSchema,
  liveSetHiddenInputSchema,
  liveSettingsInputSchema,
  liveSnapshotInputSchema,
  liveSnapshotSchema,
  type LiveResultInput,
} from "../contracts/live";
import { executeIdempotent } from "../idempotency";
import { guardedConcierge } from "../services/concierge";
import { usesDemoData } from "../services/data-source";
import {
  advanceDivision,
  applyCourtProposals,
  assignMatchToCourt,
  callTeamsToCourt,
  changeDivisionFee,
  delayMatch,
  deliverQuietly,
  followTeam,
  guardedLive,
  listFollows,
  loadCourtProposals,
  loadEventDesk,
  loadEventPlayerDay,
  loadLiveEvent,
  loadLiveSettings,
  loadLiveSnapshot,
  loadPlayerEventDay,
  messageEntrants,
  openCourtCall,
  ownedDivision,
  previewDivisionFee,
  previewMatchResult,
  publishSchedule,
  publishSchedulePreview,
  queueMatchNotice,
  queueScheduleNotices,
  queueUpSoon,
  recordMatchResult,
  searchEventPlayers,
  searchOperatorPlayers,
  setAutoAssign,
  setSpectatorCourts,
  setHideFromEventSearch,
  settleAfterResult,
  writeContext,
  type ScheduleChange,
  loadMatchEvent,
} from "../services/live";
import { liveDemo } from "../services/live/demo";
import {
  liveCorrectionProcedures,
  liveEntryAccessProcedures,
  liveEventPlayerProcedures,
  liveFinishProcedures,
  livePrizeProcedures,
  liveEventOperatorProcedures,
  liveEventPublicProcedures,
  liveScoringRouter,
} from "./live-event";
import {
  liveStreamsOperatorProcedures,
  liveStreamsPlayerRouter,
  liveStreamsPublicProcedures,
} from "./live-streams";
import { streamServicesPublicProcedure } from "./stream-hosts";

const read = organizationProcedure("sessions:read");
const manage = organizationProcedure("sessions:write").use(
  rateLimitMiddleware({
    id: "live-manage",
    capacity: 120,
    refillPerMinute: 120,
    scope: "organization",
  }),
);
/** Results change who plays next: a director's two scopes, never a scorer's one. */
const results = organizationProcedure("matches:score").use(({ ctx, next }) => {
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
});
const propose = organizationProcedure("messages:propose");
const money = organizationProcedure("payments:write");
const playerWrite = protectedProcedure.use(
  rateLimitMiddleware({
    id: "live-player-write",
    capacity: 60,
    refillPerMinute: 30,
  }),
);
/**
 * Not limited beyond the public default: a whole venue polls from one
 * network address.
 */
const publicRead = publicProcedure;

interface Ctx {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}

function idempotent<T extends object>(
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
      organizationId: ctx.organizationId,
      request: JSON.parse(JSON.stringify(request)) as Record<string, never>,
      now: ctx.now,
      execute,
    });
    return result;
  });
}

async function scheduleResult(
  ctx: Ctx,
  sessionId: string,
  changes: readonly ScheduleChange[],
) {
  const context = writeContext(ctx);
  await queueScheduleNotices(context, sessionId, changes);
  await queueUpSoon({
    organizationId: ctx.organizationId,
    sessionId,
    now: ctx.now,
  });
  await deliverQuietly(sessionId, ctx.now);
  const event = await loadLiveEvent({ sessionId }, "operator");
  const courtOf = new Map(
    event?.courts.map((court) => [court.id, court]) ?? [],
  );
  return {
    changed: changes.map((change) => ({
      matchId: change.matchId,
      ...(change.courtId && courtOf.get(change.courtId)
        ? { court: courtOf.get(change.courtId)! }
        : {}),
      ...(change.scheduledAt ? { scheduledAt: change.scheduledAt } : {}),
    })),
  };
}

async function record(
  ctx: Ctx,
  input: {
    matchId: string;
    result: LiveResultInput;
    previewHash: string;
    reason: string;
  },
) {
  const context = writeContext(ctx);
  const recorded = await recordMatchResult({ ...context, ...input });
  const settled = await settleAfterResult(context, {
    sessionId: recorded.sessionId,
    matchId: recorded.matchId,
    winnerTeamId: recorded.winnerTeamId,
  });
  return {
    match: recorded.match,
    revision: recorded.revision,
    downstream: recorded.downstream,
    autoAssigned: settled.autoAssigned,
  };
}

export const liveOperatorRouter = router({
  // LIVE-API-2 (./live-event.ts): scorekeepers, corrections, members-only
  // entry, finishing an event, prize money.
  ...liveEventOperatorProcedures,
  ...liveCorrectionProcedures,
  ...liveEntryAccessProcedures,
  ...liveFinishProcedures,
  ...livePrizeProcedures,
  // STREAMS (./live-streams.ts): streams on a match, the event's setting,
  // the reports queue.
  ...liveStreamsOperatorProcedures,
  /** The event-day desk. A scorer gets only their own court. No money. */
  eventDesk: read
    .input(liveDeskInputSchema)
    .output(liveDeskSchema)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveDemo.desk({ ...input, actor: ctx.actor, now: ctx.now })
          : loadEventDesk({
              actor: ctx.actor,
              organizationId: ctx.organizationId,
              sessionId: input.sessionId,
              now: ctx.now,
            }),
      ),
    ),
  /** Find anyone in the event, with their court, check-in and call. */
  eventPlayers: read
    .input(liveOperatorPlayersInputSchema)
    .output(liveOperatorPlayersSchema)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveDemo.operatorPlayers(input)
          : searchOperatorPlayers({
              organizationId: ctx.organizationId,
              ...input,
            }),
      ),
    ),
  recordMatchResultPreview: results
    .input(liveResultPreviewInputSchema)
    .output(liveResultPreviewSchema)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveDemo.resultPreview({ ...input, now: ctx.now })
          : previewMatchResult({
              organizationId: ctx.organizationId,
              matchId: input.matchId,
              result: input.result,
              now: ctx.now,
            }),
      ),
    ),
  /** A director enters or corrects a result; the bracket advances with it. */
  recordMatchResult: results
    .input(liveRecordResultInputSchema)
    .output(liveRecordResultSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return guardedLive(async () =>
          liveDemo.recordResult({ ...input, now: ctx.now }),
        );
      return idempotent(
        ctx,
        "operator.live.recordMatchResult",
        input.idempotencyKey,
        input,
        () => record(ctx, input),
      );
    }),
  forfeitMatch: results
    .input(liveForfeitInputSchema)
    .output(liveRecordResultSchema)
    .mutation(({ input, ctx }) => {
      const result = {
        kind: "forfeit" as const,
        forfeitTeamId: input.forfeitTeamId,
      };
      if (usesDemoData())
        return guardedLive(async () =>
          liveDemo.recordResult({
            matchId: input.matchId,
            result,
            now: ctx.now,
          }),
        );
      return idempotent(
        ctx,
        "operator.live.forfeitMatch",
        input.idempotencyKey,
        input,
        () =>
          record(ctx, {
            matchId: input.matchId,
            result,
            previewHash: input.previewHash,
            reason: input.reason,
          }),
      );
    }),
  /** Run the resolution again (a repair): writes nothing when up to date. */
  resolveDivision: manage
    .input(liveResolveDivisionInputSchema)
    .output(liveResolveDivisionSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return {
          divisionId: input.divisionId,
          written: 0,
          playoffAdded: 0,
          blocked: 0,
        };
      return idempotent(
        ctx,
        "operator.live.resolveDivision",
        input.idempotencyKey,
        input,
        async () => {
          const owned = await ownedDivision(
            ctx.organizationId,
            input.divisionId,
          );
          const advanced = await advanceDivision({
            ...writeContext(ctx),
            sessionId: owned.session.id,
            divisionId: input.divisionId,
            reason: "A person asked Duna to resolve this division again.",
          });
          return {
            divisionId: input.divisionId,
            written: advanced.written.length,
            playoffAdded: advanced.playoffAdded,
            blocked: advanced.blocked.length,
          };
        },
      );
    }),
  delayMatch: manage
    .input(liveDelayInputSchema)
    .output(liveScheduleResultSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return guardedLive(async () =>
          liveDemo.delay({ ...input, now: ctx.now }),
        );
      return idempotent(
        ctx,
        "operator.live.delayMatch",
        input.idempotencyKey,
        input,
        async () => {
          const delayed = await delayMatch({
            ...writeContext(ctx),
            matchId: input.matchId,
            minutes: input.minutes,
            cascade: input.cascade,
            reason: input.reason,
          });
          return scheduleResult(
            ctx,
            delayed.sessionId,
            delayed.changed.map((change) => ({
              matchId: change.matchId,
              changeIds: [{ id: change.changeId, kind: "time" as const }],
              ...(change.courtId ? { courtId: change.courtId } : {}),
              scheduledAt: change.scheduledAt,
            })),
          );
        },
      );
    }),
  /** Put a match on a court. Refuses a court or a team in two places at once. */
  assignMatchToCourt: manage
    .input(liveAssignCourtInputSchema)
    .output(liveScheduleResultSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return guardedLive(async () => liveDemo.schedule(input));
      return idempotent(
        ctx,
        "operator.live.assignMatchToCourt",
        input.idempotencyKey,
        input,
        async () => {
          const assigned = await assignMatchToCourt({
            ...writeContext(ctx),
            matchId: input.matchId,
            courtId: input.courtId,
            ...(input.scheduledAt
              ? { scheduledAt: new Date(input.scheduledAt) }
              : {}),
            reason: input.reason,
          });
          return scheduleResult(ctx, assigned.sessionId, assigned.changes);
        },
      );
    }),
  /** "Next free court": suggestions only. Nothing is applied by reading. */
  courtProposals: read
    .input(liveDeskInputSchema)
    .output(liveCourtProposalsSchema)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveDemo.proposals({ ...input, now: ctx.now })
          : loadCourtProposals({
              organizationId: ctx.organizationId,
              sessionId: input.sessionId,
              now: ctx.now,
            }),
      ),
    ),
  applyCourtProposals: manage
    .input(liveApplyProposalsInputSchema)
    .output(liveScheduleResultSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return guardedLive(async () => ({
          changed: input.proposals.flatMap(
            (proposal) => liveDemo.schedule(proposal).changed,
          ),
        }));
      return idempotent(
        ctx,
        "operator.live.applyCourtProposals",
        input.idempotencyKey,
        input,
        async () => {
          const applied = await applyCourtProposals({
            ...writeContext(ctx),
            sessionId: input.sessionId,
            source: "director",
            proposals: input.proposals,
          });
          return scheduleResult(ctx, applied.sessionId, applied.changes);
        },
      );
    }),
  /** Let Duna send the next match to a free court without asking (default off). */
  setAutoAssignCourts: manage
    .input(liveAutoAssignInputSchema)
    .output(liveAutoAssignSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) return { autoAssignCourts: input.enabled };
      return idempotent(
        ctx,
        "operator.live.setAutoAssignCourts",
        input.idempotencyKey,
        input,
        () =>
          setAutoAssign({
            ...writeContext(ctx),
            sessionId: input.sessionId,
            enabled: input.enabled,
          }),
      );
    }),
  /** Whether signed-out visitors see court numbers at this event. */
  setSpectatorCourts: manage
    .input(liveSpectatorCourtsInputSchema)
    .output(liveSpectatorCourtsSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) return { spectatorsSeeCourts: input.visible };
      return idempotent(
        ctx,
        "operator.live.setSpectatorCourts",
        input.idempotencyKey,
        input,
        () =>
          setSpectatorCourts({
            ...writeContext(ctx),
            sessionId: input.sessionId,
            visible: input.visible,
          }),
      );
    }),
  /** What publishing the schedule would show, who is told, what blocks it. */
  publishSchedulePreview: read
    .input(livePublishSchedulePreviewInputSchema)
    .output(livePublishSchedulePreviewSchema)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveDemo.publishSchedulePreview(input)
          : publishSchedulePreview({
              organizationId: ctx.organizationId,
              sessionId: input.sessionId,
            }),
      ),
    ),
  /** Show courts and times to players before going live; tells each once. */
  publishSchedule: manage
    .input(livePublishScheduleInputSchema)
    .output(livePublishScheduleSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return guardedLive(async () => liveDemo.publishSchedule(input));
      return idempotent(
        ctx,
        "operator.live.publishSchedule",
        input.idempotencyKey,
        input,
        () =>
          publishSchedule({
            ...writeContext(ctx),
            sessionId: input.sessionId,
            previewHash: input.previewHash,
          }),
      );
    }),
  /** A person calls both teams to the court; records who was called. */
  callTeamsToCourt: manage
    .input(liveCallInputSchema)
    .output(liveCallSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) return guardedLive(async () => liveDemo.call(input));
      return idempotent(
        ctx,
        "operator.live.callTeamsToCourt",
        input.idempotencyKey,
        input,
        async () => {
          const call = await callTeamsToCourt({
            ...writeContext(ctx),
            matchId: input.matchId,
          });
          const key = `called:${call.callId}`;
          await queueMatchNotice({
            organizationId: ctx.organizationId,
            sessionId: call.sessionId,
            matchId: call.matchId,
            trigger: "called-to-court",
            dedupeKey: key,
            followers: false,
            now: ctx.now,
          });
          const delivered = await deliverQuietly(call.sessionId, ctx.now);
          return {
            callId: call.callId,
            court: call.court,
            called: call.called,
            notices: delivered.byKey.get(key) ?? {
              sent: 0,
              notConfigured: 0,
              skipped: 0,
            },
          };
        },
      );
    }),
  /**
   * HQ "Message entrants": a Concierge Send review for everyone entered.
   * Never sends: a person confirms the review in Concierge.
   */
  messageEntrants: propose
    .use(
      rateLimitMiddleware({
        id: "live-message-entrants",
        capacity: 20,
        refillPerMinute: 10,
        scope: "organization",
      }),
    )
    .input(liveMessageEntrantsInputSchema)
    .output(liveMessageEntrantsSchema)
    .mutation(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveDemo.messageEntrants(input)
          : // Concierge's own refusals (a junior with no verified guardian,
            // a block) keep their code and words.
            guardedConcierge(() =>
              messageEntrants({
                actor: ctx.actor,
                organizationId: ctx.organizationId,
                sessionId: input.sessionId,
                ...(input.divisionId ? { divisionId: input.divisionId } : {}),
                ...(input.teamIds ? { teamIds: input.teamIds } : {}),
                text: input.text,
                kind: input.kind,
                requestId: ctx.requestId,
                now: ctx.now,
              }),
            ),
      ),
    ),
  changeDivisionFeePreview: money
    .input(liveFeePreviewInputSchema)
    .output(liveFeePreviewSchema)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveDemo.feePreview(input)
          : previewDivisionFee({
              organizationId: ctx.organizationId,
              ...input,
            }),
      ),
    ),
  /** Changes the fee for entries from now on. Moves no money. */
  changeDivisionFee: money
    .input(liveChangeFeeInputSchema)
    .output(liveChangeFeeSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return guardedLive(async () => liveDemo.changeFee(input));
      return idempotent(
        ctx,
        "operator.live.changeDivisionFee",
        input.idempotencyKey,
        input,
        () =>
          changeDivisionFee({
            ...writeContext(ctx),
            divisionId: input.divisionId,
            entryFeeMinor: input.entryFeeMinor,
            previewHash: input.previewHash,
            reason: input.reason,
          }),
      );
    }),
});

export const livePlayerRouter = router({
  /** LIVE-API-2: keep score of a match, by the event's rule. */
  scoring: liveScoringRouter,
  /** STREAMS: add a stream by link, end or remove it, report one. */
  streams: liveStreamsPlayerRouter,
  ...liveEventPlayerProcedures,
  /** My matches in order with court, time, results and what happens next. */
  eventDay: protectedProcedure
    .input(liveEventDayInputSchema)
    .output(livePlayerEventDayOutput)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveDemo.eventDay({ sessionId: input.sessionId, actor: ctx.actor })
          : loadPlayerEventDay({ actor: ctx.actor, ...input }),
      ),
    ),
  openCourtCall: playerWrite
    .input(liveOpenCallInputSchema)
    .output(liveOpenCallSchema)
    .mutation(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? { opened: true }
          : openCourtCall({
              personId: ctx.actor.personId,
              callId: input.callId,
              now: ctx.now,
            }),
      ),
    ),
  follows: protectedProcedure
    .input(liveFollowsInputSchema)
    .output(liveFollowsSchema)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? { teamIds: [] }
          : listFollows({ personId: ctx.actor.personId, ...input }),
      ),
    ),
  /** Follow a team in an event: its notices come to this person. */
  followTeam: playerWrite
    .input(liveFollowInputSchema)
    .output(liveFollowsSchema)
    .mutation(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? { teamIds: [input.teamId] }
          : followTeam({
              personId: ctx.actor.personId,
              ...input,
              follow: true,
              now: ctx.now,
            }),
      ),
    ),
  unfollowTeam: playerWrite
    .input(liveFollowInputSchema)
    .output(liveFollowsSchema)
    .mutation(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? { teamIds: [] }
          : followTeam({
              personId: ctx.actor.personId,
              ...input,
              follow: false,
              now: ctx.now,
            }),
      ),
    ),
  settings: protectedProcedure
    .input(liveSettingsInputSchema)
    .output(liveSettingsOutput)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? { hideFromEventSearch: false }
          : loadLiveSettings({ actor: ctx.actor, ...input }),
      ),
    ),
  /** "Hide me from event search" (a guardian may set it for their junior). */
  setHideFromEventSearch: playerWrite
    .input(liveSetHiddenInputSchema)
    .output(liveSettingsOutput)
    .mutation(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? { hideFromEventSearch: input.hidden }
          : setHideFromEventSearch({
              actor: ctx.actor,
              ...(input.personId ? { personId: input.personId } : {}),
              hidden: input.hidden,
              now: ctx.now,
            }),
      ),
    ),
});

export const livePublicRouter = router({
  ...liveEventPublicProcedures,
  ...liveStreamsPublicProcedures,
  /** Poll with the version you hold: unchanged costs one query. */
  snapshot: publicRead
    .input(liveSnapshotInputSchema)
    .output(liveSnapshotSchema)
    .query(({ input }) =>
      guardedLive(async () =>
        usesDemoData() ? liveDemo.snapshot(input) : loadLiveSnapshot(input),
      ),
    ),
  /** "Where is Mara?": prefix search on a first name, a last name or a team. */
  eventPlayers: publicProcedure
    .use(
      rateLimitMiddleware({
        id: "live-player-search",
        capacity: 600,
        refillPerMinute: 600,
        scope: "ip",
      }),
    )
    .input(liveEventPlayersInputSchema)
    .output(liveEventPlayersSchema)
    .query(({ input }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveDemo.eventPlayers(input)
          : searchEventPlayers(input),
      ),
    ),
  /** The public event a match belongs to; "not found" outside one. */
  matchEvent: publicRead
    .input(liveMatchEventInputSchema)
    .output(liveMatchEventSchema)
    .query(({ input }) =>
      guardedLive(async () =>
        usesDemoData() ? liveDemo.matchEvent(input) : loadMatchEvent(input),
      ),
    ),
  eventPlayerDay: publicRead
    .input(liveEventPlayerDayInputSchema)
    .output(liveEventDayOutput)
    .query(({ input }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveDemo.eventPlayerDay(input)
          : loadEventPlayerDay(input),
      ),
    ),
  /** STREAM-ALLOW: the services a pasted stream link may come from (names only). */
  streamServices: streamServicesPublicProcedure,
});
