/**
 * Router seam: platform secrets (owner: VAULT). Today one integration, the
 * video generation service, mounted in ../router.ts as `admin.videoService`.
 *
 *   status      platform admins (admin or super-admin): connected or not,
 *               and nothing else.
 *   detail      Super Admin only: source, who and when, "ending in".
 *   save        Super Admin only; confirmed, with a reason, audited (who,
 *               when, which fields; never a value), rate limited.
 *   test        Super Admin only; one read-only call, rate limited.
 *   disconnect  Super Admin only; confirmed, with a reason, audited.
 *
 * No procedure returns a credential, and no input is logged (the base
 * procedure logs the path and outcome only). The idempotency record is
 * keyed on the field names and the reason, never on a pasted value.
 */
import { videoServiceSaveResultOutput } from "../router-outputs";
import { TRPCError } from "@trpc/server";
import {
  adminProcedure,
  rateLimitMiddleware,
  router,
  superAdminProcedure,
} from "../auth";
import type { ApiActor } from "../context";
import {
  videoServiceDetailSchema,
  videoServiceDisconnectInputSchema,
  videoServiceDisconnectResultSchema,
  videoServiceSaveInputSchema,
  videoServiceStatusSchema,
  videoServiceTestInputSchema,
  videoServiceTestResultSchema,
  type VideoServiceField,
} from "../contracts/platform-secrets";
import { checkHiggsfieldCredentials } from "../higgsfield";
import {
  executeIdempotent,
  IdempotencyConflictError,
  IdempotencyInProgressError,
} from "../idempotency";
import { withProviderCall } from "../observability";
import { usesDemoData } from "../services/data-source";
import {
  describeVideoService,
  fakeVideoServiceChecker,
  hasVideoServiceServerSettings,
  removePlatformIntegration,
  savePlatformSecrets,
  testVideoServiceConnection,
  type PlatformSecretName,
  type PlatformSecretWriter,
  type VideoServiceChecker,
} from "../services/platform-secrets";

const change = superAdminProcedure.use(
  rateLimitMiddleware({
    id: "super-admin-video-service",
    capacity: 10,
    refillPerMinute: 5,
  }),
);

/** Each test is an outbound call with a credential: kept few. */
const test = superAdminProcedure.use(
  rateLimitMiddleware({
    id: "super-admin-video-service-test",
    capacity: 6,
    refillPerMinute: 3,
  }),
);

interface Ctx {
  readonly actor: ApiActor;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}

function writer(ctx: Ctx): PlatformSecretWriter {
  return {
    personId: ctx.actor.personId,
    displayName: ctx.actor.displayName,
    requestId: ctx.requestId,
    ipAddress: ctx.ipAddress,
    now: ctx.now,
  };
}

const fieldOf: Record<PlatformSecretName, VideoServiceField> = {
  "videoService.apiToken": "apiToken",
  "videoService.workspaceId": "workspaceId",
  "videoService.model": "model",
};

async function once<T extends object>(
  ctx: Ctx,
  procedure: string,
  /** Never a pasted value: field names, the reason and the key. */
  request: Record<string, unknown> & { readonly idempotencyKey: string },
  execute: () => Promise<T>,
): Promise<T> {
  try {
    const { result } = await executeIdempotent({
      key: request.idempotencyKey,
      procedure,
      personId: ctx.actor.personId,
      request,
      now: ctx.now,
      execute,
    });
    return result;
  } catch (error) {
    if (
      error instanceof IdempotencyConflictError ||
      error instanceof IdempotencyInProgressError
    ) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "This change is already in progress.",
      });
    }
    throw error;
  }
}

/** The real check, observed (ids and timings only); the fake with no database. */
const checker = (): VideoServiceChecker =>
  usesDemoData()
    ? fakeVideoServiceChecker
    : (credentials) =>
        withProviderCall("imageGeneration", "connection.check", () =>
          checkHiggsfieldCredentials(credentials),
        );

export const videoServiceAdminRouter = router({
  /** Connected or not. Nothing else, whoever asks. */
  status: adminProcedure.output(videoServiceStatusSchema).query(async () => ({
    connected: (await describeVideoService()).connected,
  })),

  /** Where the connection comes from, who saved it and when. No values. */
  detail: superAdminProcedure
    .output(videoServiceDetailSchema)
    .query(() => describeVideoService()),

  /** Saves or replaces pasted values, sealed. Returns the field names changed. */
  save: change
    .input(videoServiceSaveInputSchema)
    .output(videoServiceSaveResultOutput)
    .mutation(({ input, ctx }) => {
      const apiToken = input.apiToken?.trim() || undefined;
      const workspaceId = input.workspaceId?.trim() || undefined;
      const model =
        input.model === undefined ? undefined : input.model.trim() || null;
      const fields = [
        ...(apiToken ? ["apiToken"] : []),
        ...(workspaceId ? ["workspaceId"] : []),
        ...(model === undefined ? [] : ["model"]),
      ];
      return once(
        ctx,
        "admin.videoService.save",
        {
          idempotencyKey: input.idempotencyKey,
          fields,
          reason: input.reason,
        },
        async () => {
          const { changed } = await savePlatformSecrets(writer(ctx), {
            integration: "videoService",
            values: {
              ...(apiToken ? { "videoService.apiToken": apiToken } : {}),
              ...(workspaceId
                ? { "videoService.workspaceId": workspaceId }
                : {}),
              ...(model === undefined ? {} : { "videoService.model": model }),
            },
            reason: input.reason,
          });
          return { changed: changed.map((name) => fieldOf[name]) };
        },
      );
    }),

  /** One read-only call with the pasted values, or with the ones in use. */
  test: test
    .input(videoServiceTestInputSchema)
    .output(videoServiceTestResultSchema)
    .mutation(({ input, ctx }) =>
      testVideoServiceConnection({
        pasted: input,
        checker: checker(),
        now: ctx.now,
      }),
    ),

  /** Deletes the saved values. The server settings, if any, take over. */
  disconnect: change
    .input(videoServiceDisconnectInputSchema)
    .output(videoServiceDisconnectResultSchema)
    .mutation(({ input, ctx }) =>
      once(ctx, "admin.videoService.disconnect", input, async () => {
        const { removed } = await removePlatformIntegration(writer(ctx), {
          integration: "videoService",
          reason: input.reason,
        });
        return {
          removed: removed.map((name) => fieldOf[name]),
          fallsBackToServerSetting: hasVideoServiceServerSettings(),
        };
      }),
    ),
});
