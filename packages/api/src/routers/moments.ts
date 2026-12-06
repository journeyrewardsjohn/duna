/**
 * Router seam: Moments (MOMENTS). What a person is shown once when something
 * good (or quietly not) happened, the medal shelf and share links. Shapes in
 * ../contracts/moments.ts; rules in ../services/moments/; the reference is
 * docs/product/moments.md.
 *
 * Mounted once in ../router.ts:
 *   player.moments    protectedProcedure: the caller's own moments. A share
 *     link may also be made, listed and turned off by a junior's verified
 *     guardian (`personId`).
 *   operator.moments  organizationProcedure("sessions:read"): staff moments
 *     for `ctx.organizationId`. A coach hears only about the sessions and
 *     events they run; no amount of money is ever returned
 *     (docs/product/money-visibility.md).
 *   public.moments    publicProcedure, rate limited: a share link's stored
 *     card, by its token, and nothing else.
 *
 * Every procedure answers from @duna/core/demo/moments in demo mode, where
 * nothing is saved.
 */
import { momentsDemo } from "@duna/core/demo/moments";
import { TRPCError } from "@trpc/server";
import {
  organizationProcedure,
  protectedProcedure,
  publicProcedure,
  rateLimitMiddleware,
  router,
} from "../auth";
import {
  momentsMarkSeenInputSchema,
  momentsMarkSeenSchema,
  momentsMomentSchema,
  momentsOperatorPendingInputSchema,
  momentsPendingInputSchema,
  momentsPendingOutput,
  momentsPublicShareOutput,
  momentsShareCreateInputSchema,
  momentsShareLinkOutput,
  momentsShareListInputSchema,
  momentsShareListOutput,
  momentsShareRevokeSchema,
  momentsShareTokenInputSchema,
  momentsShelfInputSchema,
  momentsShelfOutput,
  type MomentsMoment,
} from "../contracts/moments";
import { usesDemoData } from "../services/data-source";
import {
  MomentsError,
  createShare,
  listShares,
  loadPlayerPending,
  loadPublicShare,
  loadShelf,
  loadStaffPending,
  markMomentsSeen,
  momentsBuildCard,
  momentsSelectPending,
  momentsShareOptions,
  momentsShareRefusal,
  momentsStaffViewer,
  revokeShare,
  type MomentsCardFacts,
} from "../services/moments";

const staff = organizationProcedure("sessions:read");
const shareWrites = rateLimitMiddleware({
  id: "moments-share-write",
  capacity: 30,
  refillPerMinute: 30,
});
/** A share link is opened by anyone: a tighter budget per address than `public`. */
const shareReads = rateLimitMiddleware({
  id: "moments-share-read",
  capacity: 60,
  refillPerMinute: 60,
  scope: "ip",
});

async function guarded<T>(execute: () => Promise<T>): Promise<T> {
  try {
    return await execute();
  } catch (error) {
    if (error instanceof MomentsError) {
      throw new TRPCError({ code: error.code, message: error.message });
    }
    throw error;
  }
}

const NONE = new Set<string>();
const demoMoments = (now: Date): MomentsMoment[] =>
  momentsDemo.moments(now).map((item) => momentsMomentSchema.parse(item));

function demoShare(
  input: { key: string; showRating?: boolean; hideOpponents?: boolean },
  now: Date,
) {
  const moment = demoMoments(now).find((item) => item.key === input.key);
  const facts = momentsDemo.facts(input.key) as MomentsCardFacts | undefined;
  if (!moment || !facts) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "This moment was not found.",
    });
  }
  if (momentsShareRefusal({ moment, facts, actor: "owner" })) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "This moment does not have a share card.",
    });
  }
  const options = momentsShareOptions(input);
  const token = momentsDemo.token(input.key, options);
  return {
    token,
    path: `/s/${token}`,
    card: momentsBuildCard(moment, facts, options),
    options,
    moment,
  };
}

const shareRouter = router({
  /** Make (or return) the link for a moment. Same options: the same link. */
  create: protectedProcedure
    .use(shareWrites)
    .input(momentsShareCreateInputSchema)
    .output(momentsShareLinkOutput)
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) {
        const { token, path, card } = demoShare(input, ctx.now);
        return { token, path, card };
      }
      return guarded(() =>
        createShare({
          actor: ctx.actor,
          ...input,
          now: ctx.now,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
        }),
      );
    }),

  /** Turn a link off: the owner, or the junior's verified guardian. */
  revoke: protectedProcedure
    .use(shareWrites)
    .input(momentsShareTokenInputSchema)
    .output(momentsShareRevokeSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) {
        if (
          input.token !== momentsDemo.revokedToken &&
          !momentsDemo.shareFromToken(input.token, ctx.now)
        ) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "This share link was not found.",
          });
        }
        return { revoked: true };
      }
      return guarded(() =>
        revokeShare({
          actor: ctx.actor,
          token: input.token,
          now: ctx.now,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
        }),
      );
    }),

  /** The caller's active links (or a junior's, for their guardian). */
  list: protectedProcedure
    .input(momentsShareListInputSchema)
    .output(momentsShareListOutput)
    .query(({ input, ctx }) => {
      if (usesDemoData()) {
        const share = demoShare(
          { key: `division-won:${momentsDemo.ids.openDivision}` },
          ctx.now,
        );
        return {
          shares: [
            {
              token: share.token,
              path: share.path,
              key: share.moment.key,
              kind: share.moment.kind,
              headline: share.card.headline,
              options: share.options,
              createdAt: share.moment.occurredAt,
            },
          ],
        };
      }
      return guarded(() =>
        listShares({ actor: ctx.actor, personId: input?.personId }),
      );
    }),
});

export const momentsPlayerRouter = router({
  /** Unseen moments, newest first, at most five, from the last 14 days. */
  pending: protectedProcedure
    .input(momentsPendingInputSchema)
    .output(momentsPendingOutput)
    .query(({ input, ctx }) => {
      if (usesDemoData()) {
        return {
          moments: momentsSelectPending(demoMoments(ctx.now), {
            seen: NONE,
            now: ctx.now,
            subject: input.subject,
          }),
        };
      }
      return guarded(() =>
        loadPlayerPending({
          personId: ctx.actor.personId,
          now: ctx.now,
          subject: input.subject,
        }),
      );
    }),

  /** Seen once is seen for good. Safe to repeat. */
  markSeen: protectedProcedure
    .input(momentsMarkSeenInputSchema)
    .output(momentsMarkSeenSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) return { seen: new Set(input.keys).size };
      return guarded(() =>
        markMomentsSeen({
          personId: ctx.actor.personId,
          keys: input.keys,
          surface: input.surface ?? "player",
          now: ctx.now,
        }),
      );
    }),

  /** Medals, most recent first, and a count per metal. */
  shelf: protectedProcedure
    .input(momentsShelfInputSchema)
    .output(momentsShelfOutput)
    .query(({ input, ctx }) => {
      if (usesDemoData()) {
        return !input?.personId || input.personId === ctx.actor.personId
          ? momentsDemo.shelf(ctx.now)
          : {
              visible: false,
              medals: [],
              counts: { gold: 0, silver: 0, bronze: 0 },
            };
      }
      return guarded(() =>
        loadShelf({
          actor: ctx.actor,
          personId: input?.personId,
          now: ctx.now,
        }),
      );
    }),

  share: shareRouter,
});

export const momentsOperatorRouter = router({
  /** Staff moments for this club, as this role may hear them. */
  pending: staff
    .input(momentsOperatorPendingInputSchema)
    .output(momentsPendingOutput)
    .query(({ ctx }) => {
      if (usesDemoData()) {
        const moments = momentsDemo
          .staffMoments(ctx.now, momentsStaffViewer(ctx.actor))
          .map((item) => momentsMomentSchema.parse(item));
        return {
          moments: momentsSelectPending(moments, { seen: NONE, now: ctx.now }),
        };
      }
      return guarded(() =>
        loadStaffPending({
          actor: ctx.actor,
          organizationId: ctx.organizationId,
          now: ctx.now,
        }),
      );
    }),

  markSeen: staff
    .input(momentsMarkSeenInputSchema)
    .output(momentsMarkSeenSchema)
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) return { seen: new Set(input.keys).size };
      return guarded(() =>
        markMomentsSeen({
          personId: ctx.actor.personId,
          keys: input.keys,
          surface: input.surface ?? "hq",
          now: ctx.now,
        }),
      );
    }),
});

export const momentsPublicRouter = router({
  /** A share link's stored card. Only the snapshot ever leaves. */
  share: publicProcedure
    .use(shareReads)
    .input(momentsShareTokenInputSchema)
    .output(momentsPublicShareOutput)
    .query(({ input, ctx }) => {
      if (usesDemoData()) {
        if (input.token === momentsDemo.revokedToken) {
          return { state: "revoked" as const };
        }
        const share = momentsDemo.shareFromToken(input.token, ctx.now);
        if (!share) return { state: "not-found" as const };
        return {
          state: "active" as const,
          card: demoShare({ key: share.moment.key, ...share.options }, ctx.now)
            .card,
        };
      }
      return guarded(() => loadPublicShare({ token: input.token }));
    }),
});
