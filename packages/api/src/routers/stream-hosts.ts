/**
 * Router seam: allowed stream hosts (owner: STREAM-ALLOW). The services a
 * pasted live-stream link may come from (docs/design/duna-live-streams.md).
 *
 * Mounted in ../router.ts:
 *   admin.streamHosts          Super Admin only, on every call. Each change
 *                              is confirmed by a person, carries a reason,
 *                              is idempotent and is written to the audit log.
 *   public.live.streamServices (./live.ts) the accepted services' display
 *                              names, for the message a refused link shows.
 *
 * No procedure here takes or fetches a link. To judge one, give
 * `loadStreamHostRules()` (../services/stream-hosts) to the pure
 * `isAllowedStreamHost` from @duna/core.
 */
import { streamHostChangeOutput } from "../router-outputs";
import { TRPCError } from "@trpc/server";
import {
  publicProcedure,
  rateLimitMiddleware,
  router,
  superAdminProcedure,
} from "../auth";
import type { ApiActor } from "../context";
import {
  streamHostAddInputSchema,
  streamHostListSchema,
  streamHostRemoveInputSchema,
  streamHostSetActiveInputSchema,
  streamServicesSchema,
} from "../contracts/stream-hosts";
import {
  executeIdempotent,
  IdempotencyConflictError,
  IdempotencyInProgressError,
} from "../idempotency";
import {
  addStreamHost,
  changeStreamHost,
  listStreamHosts,
  loadStreamServiceNames,
  type StreamHostWriter,
} from "../services/stream-hosts";

const change = superAdminProcedure.use(
  rateLimitMiddleware({
    id: "super-admin-stream-hosts",
    capacity: 20,
    refillPerMinute: 10,
  }),
);

interface Ctx {
  readonly actor: ApiActor;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}

function writer(ctx: Ctx): StreamHostWriter {
  return {
    personId: ctx.actor.personId,
    displayName: ctx.actor.displayName,
    requestId: ctx.requestId,
    ipAddress: ctx.ipAddress,
    now: ctx.now,
  };
}

async function once<T extends object>(
  ctx: Ctx,
  procedure: string,
  input: { readonly idempotencyKey: string },
  execute: () => Promise<T>,
): Promise<T> {
  try {
    const { result } = await executeIdempotent({
      key: input.idempotencyKey,
      procedure,
      personId: ctx.actor.personId,
      request: input as Record<string, unknown>,
      now: ctx.now,
      execute,
    });
    return result;
  } catch (error) {
    if (error instanceof IdempotencyConflictError) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "This request was already used for something else.",
      });
    }
    if (error instanceof IdempotencyInProgressError) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "This change is already in progress.",
      });
    }
    throw error;
  }
}

export const streamHostsAdminRouter = router({
  /** The allow-list: hosts, how each plays, who added it, whether it is on. */
  list: superAdminProcedure
    .output(streamHostListSchema)
    .query(() => listStreamHosts()),

  /** Links from this host become attachable, shown to players and guardians. */
  add: change
    .input(streamHostAddInputSchema)
    .output(streamHostChangeOutput)
    .mutation(({ input, ctx }) =>
      once(ctx, "admin.streamHosts.add", input, () =>
        addStreamHost(writer(ctx), input),
      ),
    ),

  /** Takes the host off the list; its row and who removed it are kept. */
  remove: change
    .input(streamHostRemoveInputSchema)
    .output(streamHostChangeOutput)
    .mutation(({ input, ctx }) =>
      once(ctx, "admin.streamHosts.remove", input, () =>
        changeStreamHost(writer(ctx), {
          id: input.id,
          reason: input.reason,
          to: "removed",
        }),
      ),
    ),

  /** Turns a host off (its links stop being accepted and shown) or back on. */
  setActive: change
    .input(streamHostSetActiveInputSchema)
    .output(streamHostChangeOutput)
    .mutation(({ input, ctx }) =>
      once(ctx, "admin.streamHosts.setActive", input, () =>
        changeStreamHost(writer(ctx), {
          id: input.id,
          reason: input.reason,
          to: { active: input.active },
        }),
      ),
    ),
});

/** `public.live.streamServices`: display names only. */
export const streamServicesPublicProcedure = publicProcedure
  .use(
    rateLimitMiddleware({
      id: "live-stream-services",
      capacity: 600,
      refillPerMinute: 600,
      scope: "ip",
    }),
  )
  .output(streamServicesSchema)
  .query(async () => ({ services: await loadStreamServiceNames() }));
