/**
 * View as a demo member (Demo club, PR 3), mounted at the root as
 * `demoViewAs`:
 *
 *   demoViewAs.personas  the sample people of the caller's current
 *     organization, when it is a demo club the caller owns.
 *   demoViewAs.start     starts viewing duna.coach as one of them and
 *     returns the address that opens it (a new tab, or HQ's phone preview).
 *
 * Both need the real person: a call made while viewing as someone is refused
 * here and by ../auth.ts. The rules are in ../services/demo-view-as.
 */
import { getDatabase, organizations, people } from "@duna/db";
import { TRPCError } from "@trpc/server";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure, rateLimitMiddleware, router } from "../auth";
import type { ApiActor } from "../context";
import { canonicalPublicWebOrigin } from "../public-web-url";
import { listDemoPersonas } from "../demo/workspace";
import { startViewAs, ViewAsError } from "../services/demo-view-as";

const personaSchema = z.object({
  key: z.string(),
  /** The persona ("Parent of two juniors"). */
  label: z.string(),
  /** The sample person's name. */
  name: z.string(),
  personId: z.string().uuid(),
});

/**
 * duna.coach's origin as HQ sees it. HQ's own app address is never the
 * answer (some HQ deployments name themselves in NEXT_PUBLIC_APP_URL).
 */
function playerWebOrigin(): string {
  const origin = canonicalPublicWebOrigin(process.env.NEXT_PUBLIC_WEB_URL);
  try {
    const hq = process.env.NEXT_PUBLIC_HQ_URL
      ? new URL(process.env.NEXT_PUBLIC_HQ_URL).origin
      : undefined;
    return origin === hq ? "https://duna.coach" : origin;
  } catch {
    return origin;
  }
}

function realActor(actor: ApiActor | undefined): ApiActor {
  if (!actor || actor.viewAs || actor.siteSession || actor.isDemo) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Sign in to Duna HQ as yourself to view your demo club.",
    });
  }
  return actor;
}

export const demoViewAsRouter = router({
  personas: protectedProcedure
    .output(
      z.object({
        organizationId: z.string().uuid().nullable(),
        personas: z.array(personaSchema),
      }),
    )
    .query(async ({ ctx }) => {
      const actor = realActor(ctx.actor);
      const organizationId = actor.organizationId;
      const club = organizationId
        ? await getDatabase().query.organizations.findFirst({
            where: eq(organizations.id, organizationId),
            columns: { demoKind: true, demoOwnerPersonId: true },
          })
        : undefined;
      if (!club?.demoKind || club.demoOwnerPersonId !== actor.personId) {
        return { organizationId: null, personas: [] };
      }
      // Empty until the seeder has built the club.
      const personas = await listDemoPersonas(organizationId!);
      const names = new Map(
        personas.length
          ? (
              await getDatabase()
                .select({ id: people.id, displayName: people.displayName })
                .from(people)
                .where(
                  inArray(
                    people.id,
                    personas.map((persona) => persona.personId),
                  ),
                )
            ).map((row) => [row.id, row.displayName])
          : [],
      );
      return {
        organizationId: organizationId!,
        personas: personas.map((persona) => ({
          ...persona,
          name: names.get(persona.personId) ?? persona.label,
        })),
      };
    }),

  start: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "demo-view-as-start",
        capacity: 30,
        refillPerMinute: 10,
      }),
    )
    .input(z.object({ personId: z.string().uuid() }))
    .output(
      z.object({
        url: z.url(),
        webOrigin: z.url(),
        expiresAt: z.iso.datetime(),
        displayName: z.string(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const actor = realActor(ctx.actor);
      try {
        const grant = await startViewAs({
          realPersonId: actor.personId,
          targetPersonId: input.personId,
          now: ctx.now,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
        });
        const webOrigin = playerWebOrigin();
        const url = new URL("/api/demo/view-as", `${webOrigin}/`);
        url.searchParams.set("token", grant.token);
        return {
          url: url.toString(),
          webOrigin,
          expiresAt: grant.expiresAt.toISOString(),
          displayName: grant.displayName,
        };
      } catch (error) {
        if (error instanceof ViewAsError) {
          throw new TRPCError({ code: error.code, message: error.message });
        }
        throw error;
      }
    }),
});
