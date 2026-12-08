/**
 * Router seam: Duna Rating onboarding (RATING-ONBOARDING). Mounted once in
 * ../router.ts as `player.ratingOnboarding` (protectedProcedure: signed in).
 * Shapes in ../contracts/rating-onboarding.ts; rules in
 * ../services/rating-onboarding.
 *
 *   state            the signed-in player and juniors they answer for
 *   universities     college search (prefix and typo-tolerant, US first)
 *   instagramLookup  the "That's me" card (never for a minor)
 *   playingHistory       "Is this your playing history?": unclaimed
 *                        imported profiles that may be the player's, with
 *                        a snapshot of their results (read-only)
 *   claimPlayingHistory  one reviewed claim for every profile picked;
 *                        never links
 *   saveIdentity     "About you": legal name and, once, date of birth
 *                    (recomputes is_minor / age_band)
 *   (pro claims answer `identity-required`, recorded
 *   `identityVerification: "unverified"`, until the player's ID check:
 *   ./profile-claim-identity.ts)
 *   save             writes the answers, queues `rating.profile-prior`
 *   skip             stops the flow opening by itself; saves nothing
 *
 * `public.ratingOnboarding.competition` is the background and Instagram a
 * public profile shows (adults with a public profile only).
 *
 * In demo mode (no database) the reads answer from the signed-in actor and
 * writes are acknowledged without storing anything.
 */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  protectedProcedure,
  publicProcedure,
  rateLimitMiddleware,
  requireScope,
  router,
} from "../auth";
import type { ApiActor } from "../context";
import {
  claimPlayingHistoryInputSchema,
  instagramLookupSchema,
  playingHistoryCandidateSchema,
  playingHistoryQuerySchema,
  publicCompetitionSchema,
  ratingOnboardingIdentityInputSchema,
  ratingOnboardingSaveInputSchema,
  ratingOnboardingStateSchema,
  universitySchema,
} from "../contracts/rating-onboarding";
import {
  IdempotencyConflictError,
  IdempotencyInProgressError,
  executeIdempotent,
} from "../idempotency";
import { IdentityError } from "../identity";
import { ProfileOnboardingError } from "../profile-onboarding";
import { SandDataServiceError } from "../sand-data/service";
import { usesDemoData } from "../services/data-source";
import { lookupInstagramProfile } from "../services/rating-onboarding/instagram";
import {
  claimPlayingHistory,
  findPlayingHistory,
} from "../services/rating-onboarding/playing-history";
import {
  RatingOnboardingError,
  loadPublicCompetition,
  loadRatingOnboardingState,
  saveDunaRatingProfile,
  saveOwnIdentity,
  skipDunaRatingOnboarding,
} from "../services/rating-onboarding/service";
import { searchUniversities } from "../services/rating-onboarding/universities";

async function guarded<T>(execute: () => Promise<T>): Promise<T> {
  try {
    return await execute();
  } catch (error) {
    if (error instanceof RatingOnboardingError) {
      throw new TRPCError({ code: error.code, message: error.message });
    }
    if (error instanceof ProfileOnboardingError) {
      throw new TRPCError({
        code:
          error.code === "SUBJECT_NOT_ALLOWED"
            ? "FORBIDDEN"
            : error.code === "PERSON_NOT_FOUND"
              ? "NOT_FOUND"
              : "BAD_REQUEST",
        message: error.message,
      });
    }
    if (error instanceof SandDataServiceError) {
      throw new TRPCError({
        code:
          error.code === "PLAYER_NOT_FOUND"
            ? "NOT_FOUND"
            : error.code === "CLAIM_CONFLICT"
              ? "CONFLICT"
              : "BAD_REQUEST",
        message: error.message,
      });
    }
    if (error instanceof IdentityError) {
      throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
    }
    if (error instanceof IdempotencyConflictError) {
      throw new TRPCError({ code: "CONFLICT", message: error.message });
    }
    if (error instanceof IdempotencyInProgressError) {
      throw new TRPCError({
        code: "TOO_MANY_REQUESTS",
        message: error.message,
      });
    }
    throw error;
  }
}

function demoState(actor: ApiActor) {
  return {
    subjects: [
      {
        personId: actor.personId,
        displayName: actor.displayName ?? "You",
        self: true,
        isMinor: actor.ageBand !== "adult" && actor.ageBand !== "unknown",
        level: null,
        yearsPlaying: null,
        playedIndoorPrior: null,
        collegeId: null,
        collegeName: null,
        proTours: [],
        instagram: null,
        experienceSummary: null,
        onboardingStatus: "not-started",
        profileClaimStatus: "claimed",
        legalGivenName: null,
        legalFamilyName: null,
        hasBirthDate: false,
        birthDate: null,
      },
    ],
  };
}

const writes = rateLimitMiddleware({
  id: "duna-rating-onboarding",
  capacity: 12,
  refillPerMinute: 6,
});

export const ratingOnboardingPlayerRouter = router({
  state: protectedProcedure
    .output(ratingOnboardingStateSchema)
    .query(({ ctx }) =>
      usesDemoData()
        ? demoState(ctx.actor)
        : guarded(() => loadRatingOnboardingState({ actor: ctx.actor })),
    ),

  universities: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "duna-rating-universities",
        capacity: 60,
        refillPerMinute: 60,
      }),
    )
    .input(
      z.object({
        query: z.string().trim().max(120),
        limit: z.number().int().min(1).max(20).optional(),
      }),
    )
    .output(z.array(universitySchema))
    .query(({ input }) => searchUniversities(input)),

  // About 20 lookups per 10 minutes per player, as on Journey.com.
  instagramLookup: protectedProcedure
    .use(requireScope("profile:write"))
    .use(
      rateLimitMiddleware({
        id: "duna-rating-instagram",
        capacity: 20,
        refillPerMinute: 2,
      }),
    )
    .input(
      z.object({
        handle: z.string().trim().min(1).max(31),
        subjectPersonId: z.string().uuid().optional(),
      }),
    )
    .output(instagramLookupSchema)
    .mutation(async ({ input, ctx }) => {
      if (
        input.subjectPersonId &&
        input.subjectPersonId !== ctx.actor.personId
      ) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Instagram is only looked up for your own profile.",
        });
      }
      if (ctx.actor.ageBand === "under-13" || ctx.actor.ageBand === "teen") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Instagram isn’t shown on junior profiles.",
        });
      }
      const result = await lookupInstagramProfile(input.handle);
      if (result.status === "invalid") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "That doesn’t look like an Instagram handle. Use letters, numbers, dots and underscores.",
        });
      }
      return result;
    }),

  playingHistory: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "duna-rating-playing-history",
        capacity: 20,
        refillPerMinute: 10,
      }),
    )
    .input(playingHistoryQuerySchema)
    .output(z.object({ candidates: z.array(playingHistoryCandidateSchema) }))
    .query(({ input, ctx }) => {
      if (usesDemoData()) return { candidates: [] };
      const { name, handle, ...answers } = input;
      return guarded(() =>
        findPlayingHistory({
          actor: ctx.actor,
          ...(name ? { name } : {}),
          ...(handle ? { handle } : {}),
          answers,
          now: ctx.now,
        }),
      );
    }),

  claimPlayingHistory: protectedProcedure
    .use(requireScope("profile:write"))
    .use(
      rateLimitMiddleware({
        id: "duna-rating-history-claim",
        capacity: 4,
        refillPerMinute: 0.5,
      }),
    )
    .input(claimPlayingHistoryInputSchema)
    .output(
      z.object({
        // identity-required: a professional claim waits for the player's
        // ID check (player.profileClaimIdentity) or their choice to send it
        // unverified; its record is identityVerification "unverified".
        status: z.enum(["review-required", "identity-required"]),
        jobId: z.string(),
        targetHandles: z.array(z.string()),
        identityVerification: z.enum([
          "unverified",
          "verified",
          "not-required",
        ]),
      }),
    )
    .mutation(({ input, ctx }) =>
      guarded(async () => {
        if (usesDemoData()) {
          return {
            status: "review-required" as const,
            jobId: input.idempotencyKey,
            targetHandles: input.targetHandles,
            identityVerification: "not-required" as const,
          };
        }
        const { result } = await executeIdempotent({
          key: input.idempotencyKey,
          procedure: "ratingOnboarding.claimPlayingHistory",
          personId: ctx.actor.personId,
          organizationId: ctx.actor.organizationId,
          request: JSON.parse(JSON.stringify(input)),
          now: ctx.now,
          execute: () =>
            claimPlayingHistory({
              actor: ctx.actor,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            }),
        });
        return {
          status: result.status,
          jobId: result.jobId,
          targetHandles: result.targetHandles,
          identityVerification: result.identityVerification,
        };
      }),
    ),

  saveIdentity: protectedProcedure
    .use(requireScope("profile:write"))
    .use(writes)
    .input(ratingOnboardingIdentityInputSchema)
    .output(
      z.object({
        personId: z.string().uuid(),
        isMinor: z.boolean(),
        ageBand: z.string(),
        birthDate: z.string().nullable(),
      }),
    )
    .mutation(({ input, ctx }) =>
      guarded(async () => {
        if (usesDemoData()) {
          return {
            personId: ctx.actor.personId,
            isMinor: false,
            ageBand: "adult",
            birthDate: input.birthDate ?? null,
          };
        }
        return saveOwnIdentity({
          actor: ctx.actor,
          ...input,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
          now: ctx.now,
        });
      }),
    ),

  save: protectedProcedure
    .use(requireScope("profile:write"))
    .use(writes)
    .input(ratingOnboardingSaveInputSchema)
    .output(
      z.object({
        personId: z.string().uuid(),
        status: z.enum(["complete", "guardian-required"]),
      }),
    )
    .mutation(({ input, ctx }) =>
      guarded(async () => {
        if (usesDemoData()) {
          return {
            personId: input.subjectPersonId ?? ctx.actor.personId,
            status: "complete" as const,
          };
        }
        const { idempotencyKey, subjectPersonId, ...answers } = input;
        const { result } = await executeIdempotent({
          key: idempotencyKey,
          procedure: "ratingOnboarding.save",
          personId: ctx.actor.personId,
          organizationId: ctx.actor.organizationId,
          request: JSON.parse(JSON.stringify(input)),
          now: ctx.now,
          execute: () =>
            saveDunaRatingProfile({
              actor: ctx.actor,
              subjectPersonId,
              answers,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            }),
        });
        return { personId: result.personId, status: result.status };
      }),
    ),

  skip: protectedProcedure
    .use(requireScope("profile:write"))
    .use(writes)
    .input(z.object({ subjectPersonId: z.string().uuid().optional() }))
    .output(z.object({ personId: z.string().uuid() }))
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? { personId: input.subjectPersonId ?? ctx.actor.personId }
        : guarded(() =>
            skipDunaRatingOnboarding({
              actor: ctx.actor,
              subjectPersonId: input.subjectPersonId,
              now: ctx.now,
            }),
          ),
    ),
});

/** Mounted as `public.ratingOnboarding`: what a public profile shows. */
export const ratingOnboardingPublicRouter = router({
  competition: publicProcedure
    .input(z.object({ handle: z.string().trim().min(1).max(48) }))
    .output(publicCompetitionSchema.nullable())
    .query(({ input }) =>
      usesDemoData() ? null : loadPublicCompetition(input.handle),
    ),
});
