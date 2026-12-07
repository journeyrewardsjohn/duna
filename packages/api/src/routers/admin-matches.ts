/**
 * Router seam: Super Admin match results, mounted in ../router.ts as
 * `admin.matches`. Rules in ../services/duna-rating/result-edits.ts.
 *
 *   find          Super Admin: matches by id or player name.
 *   previewEdit   Super Admin: the Duna Rating effect of an edit or a void,
 *                 replayed in memory; nothing is written.
 *   editResult    Super Admin: change the score of any match, even a
 *                 confirmed one. Audited with the before and after,
 *                 replays the ratings and tells everyone involved.
 *   voidResult    Super Admin: the match did not happen.
 *
 * The same procedures back the `edit_match_result` and `void_match_result`
 * MCP tools for support agents; a person confirms in the agent before it
 * calls them (risk tier confirm-always).
 */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { rateLimitMiddleware, router, superAdminProcedure } from "../auth";
import {
  MatchResultEditError,
  editMatchResult,
  findMatchesForAdmin,
  previewMatchResultEdit,
  voidMatchResult,
} from "../services/duna-rating/result-edits";
import { LiveError } from "../services/live/types";

const setScoresSchema = z
  .array(
    z.object({
      a: z.number().int().min(0).max(99),
      b: z.number().int().min(0).max(99),
    }),
  )
  .min(1)
  .max(5);

const reasonSchema = z.string().trim().min(8).max(1_000);

const liveChoicesSchema = z
  .array(
    z.object({
      matchId: z.string().uuid(),
      choice: z.enum(["replay", "stand"]),
    }),
  )
  .max(32)
  .optional();

export const adminMatchEditInputSchema = z.object({
  matchId: z.string().uuid(),
  /** Team A's points first, set by set. */
  sets: setScoresSchema,
  /** Optional check: refused when the sets say otherwise. */
  winner: z.enum(["A", "B"]).optional(),
  reason: reasonSchema,
  idempotencyKey: z.string().trim().min(8).max(128),
  notify: z.boolean().default(true),
  /** Duna Live only: what happens to later matches the correction affects. */
  liveChoices: liveChoicesSchema,
});

export const adminMatchVoidInputSchema = z.object({
  matchId: z.string().uuid(),
  reason: reasonSchema,
  idempotencyKey: z.string().trim().min(8).max(128),
  notify: z.boolean().default(true),
});

const edits = superAdminProcedure.use(
  rateLimitMiddleware({
    id: "admin-match-result-edit",
    capacity: 20,
    refillPerMinute: 20,
    scope: "actor",
  }),
);

function domainError(error: unknown): never {
  if (error instanceof MatchResultEditError) {
    throw new TRPCError({
      code:
        error.code === "NOT_FOUND"
          ? "NOT_FOUND"
          : error.code === "INVALID_SCORE" || error.code === "NOT_DOUBLES"
            ? "BAD_REQUEST"
            : "PRECONDITION_FAILED",
      message: error.message,
      cause: error,
    });
  }
  if (error instanceof LiveError) {
    throw new TRPCError({
      code:
        error.code === "NOT_FOUND"
          ? "NOT_FOUND"
          : error.code === "CONFLICT"
            ? "CONFLICT"
            : "PRECONDITION_FAILED",
      message: error.message,
      cause: error,
    });
  }
  throw error;
}

export const adminMatchesRouter = router({
  find: superAdminProcedure
    .input(
      z.object({
        query: z.string().trim().min(2).max(100),
        limit: z.number().int().min(1).max(50).default(20),
      }),
    )
    .query(({ input }) => findMatchesForAdmin(input).catch(domainError)),
  previewEdit: superAdminProcedure
    .input(
      z.object({
        matchId: z.string().uuid(),
        change: z.discriminatedUnion("kind", [
          z.object({
            kind: z.literal("edit"),
            sets: setScoresSchema,
            winner: z.enum(["A", "B"]).optional(),
          }),
          z.object({ kind: z.literal("void") }),
        ]),
      }),
    )
    .query(({ input, ctx }) =>
      previewMatchResultEdit({ ...input, now: ctx.now }).catch(domainError),
    ),
  editResult: edits
    .input(adminMatchEditInputSchema)
    .mutation(({ input, ctx }) =>
      editMatchResult({
        actorPersonId: ctx.actor.personId,
        matchId: input.matchId,
        sets: input.sets,
        ...(input.winner ? { winner: input.winner } : {}),
        reason: input.reason,
        idempotencyKey: input.idempotencyKey,
        notify: input.notify,
        ...(input.liveChoices ? { liveChoices: input.liveChoices } : {}),
        requestId: ctx.requestId,
        ...(ctx.ipAddress ? { ipAddress: ctx.ipAddress } : {}),
        now: ctx.now,
      }).catch(domainError),
    ),
  voidResult: edits
    .input(adminMatchVoidInputSchema)
    .mutation(({ input, ctx }) =>
      voidMatchResult({
        actorPersonId: ctx.actor.personId,
        matchId: input.matchId,
        reason: input.reason,
        idempotencyKey: input.idempotencyKey,
        notify: input.notify,
        requestId: ctx.requestId,
        ...(ctx.ipAddress ? { ipAddress: ctx.ipAddress } : {}),
        now: ctx.now,
      }).catch(domainError),
    ),
});
