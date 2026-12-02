/**
 * Router seam: streams on a Duna Live match (STREAMS). Spread into the three
 * Duna Live routers in ./live.ts:
 *
 *   public.live.matchStreams     a match's streams, pollable (they also ride
 *                                on `public.live.matchScoring`).
 *   player.live.streams.*        any signed-in person; the server decides
 *                                the relation and who may add.
 *   operator.live.streams,       `sessions:read` to see the desk's list;
 *     addClubStream, removeStream, setCommunityStreams,
 *     resolveStreamReports       `sessions:write` to change anything.
 *
 * Shapes in ../contracts/live-streams.ts; services in
 * ../services/live/streams.ts. Every write is idempotent and audited.
 * docs/design/duna-live-streams.md.
 */
import { liveOperatorStreamsOutput } from "../router-outputs";
import {
  organizationProcedure,
  protectedProcedure,
  publicProcedure,
  rateLimitMiddleware,
  router,
} from "../auth";
import {
  liveCommunityStreamsSchema,
  liveJoinTokensInputSchema,
  liveJoinTokensSchema,
  liveMatchStreamsAnswerSchema,
  liveMatchStreamsInputSchema,
  liveMintJoinTokenInputSchema,
  liveMintJoinTokenSchema,
  liveOperatorStreamAddInputSchema,
  liveOperatorStreamRemoveInputSchema,
  liveOperatorStreamsInputSchema,
  liveResolveStreamReportsInputSchema,
  liveResolveStreamReportsSchema,
  liveRevokeJoinTokenInputSchema,
  liveRevokeJoinTokenSchema,
  liveSetCommunityStreamsInputSchema,
  liveStreamAddInputSchema,
  liveStreamAddSchema,
  liveStreamCheckInputSchema,
  liveStreamCheckSchema,
  liveStreamEndSchema,
  liveStreamOptionsInputSchema,
  liveStreamOptionsSchema,
  liveStreamRemoveSchema,
  liveStreamReportInputSchema,
  liveStreamReportSchema,
  liveStreamTargetInputSchema,
} from "../contracts/live-streams";
import { executeIdempotent } from "../idempotency";
import { usesDemoData } from "../services/data-source";
import { guardedLive, ownedEvent, ownedMatch } from "../services/live";
import { liveStreamsDemo } from "../services/live/demo-streams";
import {
  attachStream,
  checkStreamLink,
  endStream,
  listJoinTokens,
  loadEventStreams,
  loadPublicMatchStreams,
  loadStreamOptions,
  mintJoinToken,
  removeStream,
  reportStream,
  resolveStreamReports,
  revokeJoinToken,
  setCommunityStreams,
} from "../services/live/streams";
import { LiveError } from "../services/live/types";
import { idempotent, manage, meta } from "./live-event";

/** Reading a link as it is typed, and the few writes a viewer makes. */
const viewer = protectedProcedure.use(
  rateLimitMiddleware({
    id: "live-streams",
    capacity: 60,
    refillPerMinute: 60,
  }),
);
const read = organizationProcedure("sessions:read");

/** `player.live.streams`: any signed-in person. */
export const liveStreamsPlayerRouter = router({
  /** May I add a stream here, as what, and which are mine. */
  options: protectedProcedure
    .input(liveStreamOptionsInputSchema)
    .output(liveStreamOptionsSchema)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveStreamsDemo.options({ actor: ctx.actor, ...input })
          : loadStreamOptions({ actor: ctx.actor, ...input, now: ctx.now }),
      ),
    ),
  /** "Is this link accepted?", as it is pasted. Nothing is fetched. */
  checkLink: viewer
    .input(liveStreamCheckInputSchema)
    .output(liveStreamCheckSchema)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveStreamsDemo.check({ actor: ctx.actor, ...input })
          : checkStreamLink({ actor: ctx.actor, ...input, now: ctx.now }),
      ),
    ),
  /**
   * Attach a stream. The relation is the server's. `duna_capture` is
   * refused here (`capture_not_available`): the capture path calls the
   * service with `trustedCapture`.
   */
  add: viewer
    .input(liveStreamAddInputSchema)
    .output(liveStreamAddSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) {
        return guardedLive(async () =>
          liveStreamsDemo.add({
            actor: ctx.actor,
            matchId: input.matchId,
            source: input.source,
            ...(input.label ? { label: input.label } : {}),
            now: ctx.now,
          }),
        );
      }
      return idempotent(
        ctx,
        "player.live.streams.add",
        input.idempotencyKey,
        input,
        () =>
          attachStream({
            ...meta(ctx),
            actor: ctx.actor,
            matchId: input.matchId,
            source: input.source,
            ...(input.label ? { label: input.label } : {}),
          }),
      );
    }),
  /** "This stream has ended": mine, or any for club staff. */
  end: viewer
    .input(liveStreamTargetInputSchema)
    .output(liveStreamEndSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) return liveStreamsDemo.end();
      return idempotent(
        ctx,
        "player.live.streams.end",
        input.idempotencyKey,
        input,
        () =>
          endStream({
            ...meta(ctx),
            actor: ctx.actor,
            streamId: input.streamId,
          }),
      );
    }),
  /** Remove my stream (club staff: any stream of their event). */
  remove: viewer
    .input(liveStreamTargetInputSchema)
    .output(liveStreamRemoveSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) return liveStreamsDemo.remove();
      return idempotent(
        ctx,
        "player.live.streams.remove",
        input.idempotencyKey,
        input,
        () =>
          removeStream({
            ...meta(ctx),
            actor: ctx.actor,
            streamId: input.streamId,
          }),
      );
    }),
  /** "Report this stream": to the club's desk. */
  report: viewer
    .input(liveStreamReportInputSchema)
    .output(liveStreamReportSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return guardedLive(async () => liveStreamsDemo.report(input));
      return idempotent(
        ctx,
        "player.live.streams.report",
        input.idempotencyKey,
        input,
        () =>
          reportStream({
            ...meta(ctx),
            actor: ctx.actor,
            streamId: input.streamId,
            reason: input.reason,
          }),
      );
    }),
  /**
   * A second-camera code for one match (the capture work shows it as a QR
   * code). The secret is in the first answer only: a repeat of the same
   * request answers without it.
   */
  mintJoinToken: viewer
    .input(liveMintJoinTokenInputSchema)
    .output(liveMintJoinTokenSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) {
        return {
          minted: false as const,
          refusal: "not_allowed" as const,
          message: "Second cameras are not part of the demo.",
        };
      }
      return guardedLive(async () => {
        const { result } = await executeIdempotent({
          key: input.idempotencyKey,
          procedure: "player.live.streams.mintJoinToken",
          personId: ctx.actor.personId,
          request: { matchId: input.matchId },
          now: ctx.now,
          execute: () =>
            mintJoinToken({
              ...meta(ctx),
              actor: ctx.actor,
              matchId: input.matchId,
            }),
          // The secret is never stored: a replay answers without it.
          serializeResult: (answer) => {
            const stored = JSON.parse(JSON.stringify(answer)) as Record<
              string,
              unknown
            >;
            delete stored.token;
            return stored;
          },
        });
        return result;
      });
    }),
  revokeJoinToken: viewer
    .input(liveRevokeJoinTokenInputSchema)
    .output(liveRevokeJoinTokenSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) return { revoked: true };
      return idempotent(
        ctx,
        "player.live.streams.revokeJoinToken",
        input.idempotencyKey,
        input,
        () =>
          revokeJoinToken({
            ...meta(ctx),
            actor: ctx.actor,
            tokenId: input.tokenId,
          }),
      );
    }),
  /** My codes for a match (the club: every code). Never the secret. */
  joinTokens: protectedProcedure
    .input(liveJoinTokensInputSchema)
    .output(liveJoinTokensSchema)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveStreamsDemo.joinTokens()
          : listJoinTokens({ actor: ctx.actor, ...input, now: ctx.now }),
      ),
    ),
});

/** Spread into `operator.live`. */
export const liveStreamsOperatorProcedures = {
  /** Every stream of the event with who added it, and the reports queue. */
  streams: read
    .input(liveOperatorStreamsInputSchema)
    .output(liveOperatorStreamsOutput)
    .query(({ input, ctx }) =>
      guardedLive(async () => {
        if (usesDemoData()) return liveStreamsDemo.operatorStreams(input);
        await ownedEvent(ctx.organizationId, input.sessionId);
        return loadEventStreams({ ...input, now: ctx.now });
      }),
    ),
  /** The club's own stream on a match, by link. */
  addClubStream: manage
    .input(liveOperatorStreamAddInputSchema)
    .output(liveStreamAddSchema)
    .mutation(({ input, ctx }) => {
      const source = { kind: "link" as const, url: input.url };
      if (usesDemoData()) {
        return guardedLive(async () =>
          liveStreamsDemo.add({
            actor: ctx.actor,
            matchId: input.matchId,
            source,
            ...(input.label ? { label: input.label } : {}),
            now: ctx.now,
          }),
        );
      }
      return idempotent(
        ctx,
        "operator.live.addClubStream",
        input.idempotencyKey,
        input,
        async () => {
          await ownedMatch(ctx.organizationId, input.matchId);
          return attachStream({
            ...meta(ctx),
            actor: ctx.actor,
            matchId: input.matchId,
            source,
            ...(input.label ? { label: input.label } : {}),
          });
        },
      );
    }),
  /** Remove any stream of the club's event, at once. */
  removeStream: manage
    .input(liveOperatorStreamRemoveInputSchema)
    .output(liveStreamRemoveSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) return liveStreamsDemo.remove();
      return idempotent(
        ctx,
        "operator.live.removeStream",
        input.idempotencyKey,
        input,
        () =>
          removeStream({
            ...meta(ctx),
            actor: ctx.actor,
            streamId: input.streamId,
            organizationId: ctx.organizationId,
          }),
      );
    }),
  /** Community streams for the event: on, club only, or off. */
  setCommunityStreams: manage
    .input(liveSetCommunityStreamsInputSchema)
    .output(liveCommunityStreamsSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) return { setting: input.setting };
      return idempotent(
        ctx,
        "operator.live.setCommunityStreams",
        input.idempotencyKey,
        input,
        async () => {
          await ownedEvent(ctx.organizationId, input.sessionId);
          if (!ctx.actor.personId)
            throw new LiveError("FORBIDDEN", "Sign in to change this.");
          return setCommunityStreams({
            ...meta(ctx),
            organizationId: ctx.organizationId,
            actorPersonId: ctx.actor.personId,
            sessionId: input.sessionId,
            setting: input.setting,
          });
        },
      );
    }),
  /** The reports queue: keep the stream, or remove it. */
  resolveStreamReports: manage
    .input(liveResolveStreamReportsInputSchema)
    .output(liveResolveStreamReportsSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData())
        return guardedLive(async () => liveStreamsDemo.resolve(input));
      return idempotent(
        ctx,
        "operator.live.resolveStreamReports",
        input.idempotencyKey,
        input,
        () =>
          resolveStreamReports({
            ...meta(ctx),
            actor: ctx.actor,
            organizationId: ctx.organizationId,
            streamId: input.streamId,
            decision: input.decision,
          }),
      );
    }),
};

/** Spread into `public.live`. */
export const liveStreamsPublicProcedures = {
  /** A match's streams in display order. Unchanged costs one query. */
  matchStreams: publicProcedure
    .input(liveMatchStreamsInputSchema)
    .output(liveMatchStreamsAnswerSchema)
    .query(({ input, ctx }) =>
      guardedLive(async () =>
        usesDemoData()
          ? liveStreamsDemo.publicMatchStreams(input)
          : loadPublicMatchStreams({ ...input, now: ctx.now }),
      ),
    ),
};
