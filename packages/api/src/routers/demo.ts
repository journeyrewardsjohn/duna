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
 *   showcase  the demo copy of a real club (../demo/showcase.ts): status and
 *             open (a fresh build with the supplied names and prices). Only
 *             the real club's Owner or a Super Admin.
 */
import {
  getDatabase,
  isDatabaseConfigured,
  organizationMemberships,
} from "@duna/db";
import { and, eq } from "drizzle-orm";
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
import { demoProfileInputSchema } from "../demo/profile";
import { openShowcase, showcaseStatus } from "../demo/showcase";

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

const showcaseSchema = demoClubSchema.extend({
  sourceOrganizationId: z.string().uuid(),
});

/** The real club's active Owner, or a Super Admin. */
async function requireShowcaseAccess(
  ctx: ApiContext,
  sourceOrganizationId: string,
) {
  const actor = requireConnected(ctx);
  if (actor.roles.includes("super-admin")) return actor;
  const [owner] = await getDatabase()
    .select({ personId: organizationMemberships.personId })
    .from(organizationMemberships)
    .where(
      and(
        eq(organizationMemberships.organizationId, sourceOrganizationId),
        eq(organizationMemberships.personId, actor.personId),
        eq(organizationMemberships.role, "owner"),
        eq(organizationMemberships.active, true),
      ),
    )
    .limit(1);
  if (!owner) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Only the club's Owner can open its showcase demo.",
    });
  }
  return actor;
}

const showcaseRouter = router({
  status: protectedProcedure
    .input(z.object({ sourceOrganizationId: z.string().uuid() }))
    .output(showcaseSchema.nullable())
    .query(async ({ ctx, input }) => {
      await requireShowcaseAccess(ctx, input.sourceOrganizationId);
      return (
        (await showcaseStatus({
          sourceOrganizationId: input.sourceOrganizationId,
          now: ctx.now,
        })) ?? null
      );
    }),
  open: demoWrite
    .input(
      z.object({
        sourceOrganizationId: z.string().uuid(),
        profile: demoProfileInputSchema.optional(),
        confirmed: z.literal(true),
      }),
    )
    .output(z.object({ club: showcaseSchema, jobId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const actor = await requireShowcaseAccess(
        ctx,
        input.sourceOrganizationId,
      );
      try {
        return await openShowcase({
          sourceOrganizationId: input.sourceOrganizationId,
          personId: actor.personId,
          ...(input.profile ? { profile: input.profile } : {}),
          now: ctx.now,
        });
      } catch (error) {
        if (
          error instanceof Error &&
          error.message === "Only a real club can have a showcase demo."
        ) {
          throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
        }
        throw error;
      }
    }),
});

export const demoRouter = router({
  showcase: showcaseRouter,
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
