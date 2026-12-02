/**
 * Router seam: Duna Connect (owner: CONNECT). "Sign in with Duna" for a
 * club's own website (docs/product/connect.md).
 *
 * Mounted in ../router.ts:
 *   operator.connect   the club's allowed website origins. The same scope
 *                      as the club's profile settings (`members:write`:
 *                      owner and manager); each change is idempotent and
 *                      written to the audit log.
 *   player.connect     the member's own signed-in club websites, and
 *                      "Sign out of this site". Never callable with a site
 *                      token (not on the list in ../services/connect/site-gate.ts).
 *   player.siteProfile what a club website may read about its member.
 *
 * The authorize page and the token / revoke endpoints live in apps/web
 * (`/connect/authorize`, `/api/connect/token`, `/api/connect/revoke`) and
 * call ../services/connect/service.ts directly.
 */
import {
  CONNECT_MAX_ORIGINS_PER_ORGANIZATION,
  getDatabase,
  people,
} from "@duna/db";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import {
  organizationProcedure,
  protectedProcedure,
  rateLimitMiddleware,
  router,
} from "../auth";
import type { ApiActor } from "../context";
import {
  connectAddOriginInputSchema,
  connectOriginChangeSchema,
  connectRemoveOriginInputSchema,
  connectSiteOriginsSchema,
  memberSiteConnectionsSchema,
  signOutSiteInputSchema,
  siteProfileSchema,
} from "../contracts/connect";
import {
  executeIdempotent,
  IdempotencyConflictError,
  IdempotencyInProgressError,
} from "../idempotency";
import { PROVIDER_NOT_CONFIGURED_MESSAGE } from "../observability/trpc";
import { getRepository } from "../repository";
import {
  addSiteOrigin,
  ConnectOriginError,
  listMemberSiteConnections,
  listSiteOrigins,
  removeSiteOrigin,
  revokeMemberSiteConnection,
} from "../services/connect/service";

function requireConnectedDatabase(): void {
  if (!process.env.DATABASE_URL) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: PROVIDER_NOT_CONFIGURED_MESSAGE,
    });
  }
}

function originError(error: unknown): never {
  if (error instanceof ConnectOriginError) {
    throw new TRPCError({
      code:
        error.code === "ORIGIN_NOT_FOUND"
          ? "NOT_FOUND"
          : error.code === "ORIGIN_DUPLICATE"
            ? "CONFLICT"
            : "BAD_REQUEST",
      message: error.message,
      cause: error,
    });
  }
  throw error;
}

interface WriteCtx {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}

async function once<T extends object>(
  ctx: WriteCtx,
  procedure: string,
  input: { readonly idempotencyKey: string },
  execute: () => Promise<T>,
): Promise<T> {
  try {
    const { result } = await executeIdempotent({
      key: input.idempotencyKey,
      procedure,
      personId: ctx.actor.personId,
      organizationId: ctx.organizationId,
      request: input as Record<string, unknown>,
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
        message: "This change was already made or is in progress.",
      });
    }
    return originError(error);
  }
}

const read = organizationProcedure("members:write");
const write = organizationProcedure("members:write").use(
  rateLimitMiddleware({
    id: "connect-origin-change",
    capacity: 20,
    refillPerMinute: 10,
  }),
);

export const connectOperatorRouter = router({
  /** The club's allowed website origins, with how many members are signed in. */
  origins: read.output(connectSiteOriginsSchema).query(async ({ ctx }) => {
    requireConnectedDatabase();
    return {
      origins: await listSiteOrigins(ctx.organizationId, ctx.now),
      limit: CONNECT_MAX_ORIGINS_PER_ORGANIZATION,
    };
  }),
  addOrigin: write
    .input(connectAddOriginInputSchema)
    .output(connectOriginChangeSchema)
    .mutation(({ ctx, input }) => {
      requireConnectedDatabase();
      return once(ctx, "operator.connect.addOrigin", input, () =>
        addSiteOrigin({ ...ctx, origin: input.origin }),
      );
    }),
  /** Removes the origin and signs every member out of it. */
  removeOrigin: write
    .input(connectRemoveOriginInputSchema)
    .output(connectOriginChangeSchema)
    .mutation(({ ctx, input }) => {
      requireConnectedDatabase();
      return once(ctx, "operator.connect.removeOrigin", input, () =>
        removeSiteOrigin({ ...ctx, originId: input.originId }),
      );
    }),
});

export const connectPlayerRouter = router({
  /** Club websites this person is signed in to with Duna. */
  sites: protectedProcedure
    .output(memberSiteConnectionsSchema)
    .query(async ({ ctx }) =>
      process.env.DATABASE_URL
        ? listMemberSiteConnections(ctx.actor.personId)
        : [],
    ),
  /** "Sign out of this site": ends its sessions and forgets the approval. */
  signOutSite: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "connect-member-sign-out",
        capacity: 20,
        refillPerMinute: 10,
      }),
    )
    .input(signOutSiteInputSchema)
    .mutation(async ({ ctx, input }) => {
      requireConnectedDatabase();
      const result = await revokeMemberSiteConnection({
        personId: ctx.actor.personId,
        grantId: input.grantId,
        requestId: ctx.requestId,
        now: ctx.now,
      });
      if (!result.revoked) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "You're not signed in to that website with Duna.",
        });
      }
      return result;
    }),
});

/** `player.siteProfile`: the member's own name and their household's names. */
export const siteProfileProcedure = protectedProcedure
  .output(siteProfileSchema)
  .query(async ({ ctx }) => {
    const settings = await getRepository().player.settings(ctx.actor.personId);
    const person = process.env.DATABASE_URL
      ? await getDatabase().query.people.findFirst({
          where: eq(people.id, ctx.actor.personId),
          columns: {
            id: true,
            displayName: true,
            email: true,
            givenName: true,
            familyName: true,
          },
        })
      : undefined;
    return {
      user: {
        id: ctx.actor.personId,
        displayName: person?.displayName ?? settings.profile.person.displayName,
        email: person?.email ?? settings.profile.email ?? null,
        firstName: person?.givenName ?? null,
        lastName: person?.familyName ?? null,
      },
      household: settings.household.map((member) => ({
        personId: member.person.id,
        displayName: member.person.displayName,
        initials: member.person.initials,
        relationship: member.relationship,
        role: member.role,
        verified: member.verified,
        ...(member.ageBand ? { ageBand: member.ageBand } : {}),
      })),
    };
  });
