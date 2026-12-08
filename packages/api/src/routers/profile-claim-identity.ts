/**
 * Router seam: Stripe Identity checks on profile claims. Mounted in
 * ../router.ts as `player.profileClaimIdentity` and
 * `admin.profileClaimIdentity`. Rules in
 * ../services/profile-claim-identity; docs/product/identity-verification.md.
 *
 *   player.status                the four-state status of one claim's check
 *   player.start                 opens the Stripe-hosted check (web or app)
 *   player.sendWithoutVerifying  sends the claim to review marked unverified
 *   admin.requestCheck           Super Admin: ask the player for a check
 *                                (in-app message and push)
 */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  protectedProcedure,
  rateLimitMiddleware,
  requireScope,
  router,
  superAdminProcedure,
} from "../auth";
import {
  ProfileClaimIdentityError,
  loadProfileClaimIdentity,
  requestProfileClaimIdentityCheck,
  sendProfileClaimWithoutIdentity,
  startProfileClaimIdentityCheck,
} from "../services/profile-claim-identity/service";

const playerStatusSchema = z.enum([
  "not-started",
  "in-progress",
  "verified",
  "needs-another-try",
]);

export const profileClaimIdentityViewSchema = z.object({
  claimId: z.string().uuid(),
  claimStatus: z.enum(["identity-required", "review-required", "decided"]),
  configured: z.boolean(),
  required: z.boolean(),
  requested: z.boolean(),
  reasons: z.array(z.enum(["pro-history", "duna-rating"])),
  status: playerStatusSchema,
  sentWithoutVerifying: z.boolean(),
});

function domainError(error: unknown): never {
  if (error instanceof ProfileClaimIdentityError) {
    throw new TRPCError({
      code:
        error.code === "NOT_FOUND"
          ? "NOT_FOUND"
          : error.code === "FORBIDDEN" || error.code === "MINOR"
            ? "FORBIDDEN"
            : error.code === "CONFLICT"
              ? "CONFLICT"
              : "PRECONDITION_FAILED",
      message: error.message,
      cause: error,
    });
  }
  throw error;
}

const claimInput = z.object({ claimId: z.string().uuid() });

export const profileClaimIdentityPlayerRouter = router({
  status: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "profile-claim-identity-status",
        capacity: 60,
        refillPerMinute: 60,
      }),
    )
    .input(claimInput)
    .output(profileClaimIdentityViewSchema)
    .query(({ input, ctx }) =>
      loadProfileClaimIdentity({
        actor: ctx.actor,
        claimId: input.claimId,
        now: ctx.now,
      }).catch(domainError),
    ),

  start: protectedProcedure
    .use(requireScope("profile:write"))
    .use(
      rateLimitMiddleware({
        id: "profile-claim-identity-start",
        capacity: 6,
        refillPerMinute: 1,
      }),
    )
    .input(
      claimInput.extend({
        platform: z.enum(["web", "app"]),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        verificationId: z.string().uuid(),
        status: playerStatusSchema,
        url: z.url().optional(),
      }),
    )
    .mutation(({ input, ctx }) =>
      startProfileClaimIdentityCheck({
        actor: ctx.actor,
        ...input,
        requestId: ctx.requestId,
        ipAddress: ctx.ipAddress,
        now: ctx.now,
      }).catch(domainError),
    ),

  sendWithoutVerifying: protectedProcedure
    .use(requireScope("profile:write"))
    .input(claimInput)
    .output(profileClaimIdentityViewSchema)
    .mutation(({ input, ctx }) =>
      sendProfileClaimWithoutIdentity({
        actor: ctx.actor,
        claimId: input.claimId,
        requestId: ctx.requestId,
        ipAddress: ctx.ipAddress,
        now: ctx.now,
      }).catch(domainError),
    ),
});

export const profileClaimIdentityAdminRouter = router({
  requestCheck: superAdminProcedure
    .input(claimInput)
    .output(z.object({ claimId: z.string().uuid(), notified: z.boolean() }))
    .mutation(({ input, ctx }) =>
      requestProfileClaimIdentityCheck({
        actor: ctx.actor,
        claimId: input.claimId,
        requestId: ctx.requestId,
        ipAddress: ctx.ipAddress,
        now: ctx.now,
      }).catch(domainError),
    ),
});
