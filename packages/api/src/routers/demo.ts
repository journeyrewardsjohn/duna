/**
 * Router seam: demo clubs (PR 2), mounted at the root as `demo`. Any
 * signed-in person may open their own demo club (one each), reset it, and
 * read its state; the club is a real organization the caller owns, built in
 * the background (see ../demo/jobs.ts).
 *
 *   status    the caller's demo club, or null.
 *   open      creates or reuses it: makes the caller its active Owner, pushes
 *             the 30-day idle expiry out and starts the build when needed.
 *             HQ switches to `organizationId` (the club-context cookie).
 *   reset     throws its data away and builds it again.
 *   personas  the demo people PR 3 presents, by stable persona key.
 */
import { isDatabaseConfigured } from "@duna/db";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, rateLimitMiddleware, router } from "../auth";
import type { ApiContext } from "../context";
import {
  demoClubStatus,
  demoPersonaKeys,
  listDemoPersonas,
  openDemoClub,
  resetDemoClub,
} from "../demo";

const demoClubSchema = z.object({
  organizationId: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  state: z.enum(["building", "ready", "failed"]),
  expiresAt: z.string(),
  seededAt: z.string().optional(),
});

const openedSchema = z.object({
  club: demoClubSchema,
  jobId: z.string().uuid().optional(),
});

function requireConnected(ctx: ApiContext) {
  if (!isDatabaseConfigured() || ctx.actor?.isDemo) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "A demo club needs a signed-in account on the connected Duna.",
    });
  }
  return ctx.actor!;
}

const demoWrite = protectedProcedure.use(
  rateLimitMiddleware({
    id: "demo-club-write",
    capacity: 6,
    refillPerMinute: 2,
    scope: "actor",
  }),
);

export const demoRouter = router({
  status: protectedProcedure
    .output(demoClubSchema.nullable())
    .query(async ({ ctx }) => {
      if (!isDatabaseConfigured() || ctx.actor.isDemo) return null;
      return (
        (await demoClubStatus({
          personId: ctx.actor.personId,
          now: ctx.now,
        })) ?? null
      );
    }),
  open: demoWrite.output(openedSchema).mutation(async ({ ctx }) => {
    const actor = requireConnected(ctx);
    return openDemoClub({ personId: actor.personId, now: ctx.now });
  }),
  reset: demoWrite
    .input(z.object({ confirmed: z.literal(true) }))
    .output(openedSchema)
    .mutation(async ({ ctx }) => {
      const actor = requireConnected(ctx);
      const reset = await resetDemoClub({
        personId: actor.personId,
        now: ctx.now,
      });
      if (!reset) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Open a demo club first.",
        });
      }
      return reset;
    }),
  personas: protectedProcedure
    .output(
      z.array(
        z.object({
          key: z.enum(demoPersonaKeys),
          label: z.string(),
          personId: z.string().uuid(),
        }),
      ),
    )
    .query(async ({ ctx }) => {
      if (!isDatabaseConfigured() || ctx.actor.isDemo) return [];
      const club = await demoClubStatus({
        personId: ctx.actor.personId,
        now: ctx.now,
      });
      return club ? [...(await listDemoPersonas(club.organizationId))] : [];
    }),
});
