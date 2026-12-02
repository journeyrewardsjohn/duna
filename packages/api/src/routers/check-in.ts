/**
 * Router seam: smart check-in (CHECKIN). One scan of a member's pass checks
 * them in to the right thing. Shapes in ../contracts/check-in.ts; rules in
 * ../services/check-in/; the reference is docs/product/check-in.md.
 *
 * Mounted once in ../router.ts:
 *   operator.checkIn  organizationProcedure("sessions:read"). The service
 *     narrows it: staff who manage sessions (`sessions:write`) check anyone
 *     in; a coach (`sessions:read` + `members:read`) checks people in to the
 *     sessions the coach runs, and themselves; everyone else is refused.
 *     Money follows docs/product/money-visibility.md.
 *   player.checkIn    protectedProcedure: `self`, the seam a later arrival
 *     package calls from the member's own phone.
 *
 * Every procedure answers from @duna/core/demo/check-in in demo mode. Every
 * write carries an idempotency key and is audited.
 */
import { checkInSearchOutput, checkInSettingsOutput } from "../router-outputs";
import {
  demoCheckInConfirm,
  demoCheckInResolve,
  demoCheckInSearch,
  demoCheckInSettings,
  demoCheckInToday,
} from "@duna/core/demo/check-in";
import { TRPCError } from "@trpc/server";
import {
  organizationProcedure,
  protectedProcedure,
  rateLimitMiddleware,
  router,
} from "../auth";
import type { ApiActor, ApiContext } from "../context";
import {
  checkInConfirmInputSchema,
  checkInConfirmSchema,
  checkInReplacePassInputSchema,
  checkInReplacePassSchema,
  checkInResolveInputSchema,
  checkInResolveSchema,
  checkInSearchInputSchema,
  checkInSelfInputSchema,
  checkInSelfSchema,
  checkInSetSettingsInputSchema,
  checkInTodayInputSchema,
  checkInTodaySchema,
} from "../contracts/check-in";
import {
  IdempotencyConflictError,
  IdempotencyInProgressError,
  executeIdempotent,
} from "../idempotency";
import { moneyVisibilityFor } from "../money-visibility";
import {
  CheckInError,
  confirmCheckIn,
  getCheckInSettings,
  loadCheckInsToday,
  resolveCheckIn,
  searchCheckInPeople,
  selfCheckIn,
  setCheckInSettings,
} from "../services/check-in";
import { pushArrivalActivity } from "../services/arrival";
import { replaceMemberPass } from "../services/check-in/pass";
import { usesDemoData } from "../services/data-source";

const staff = organizationProcedure("sessions:read");
const scans = rateLimitMiddleware({
  id: "check-in-scan",
  capacity: 600,
  refillPerMinute: 600,
  scope: "organization",
});

function toTrpcError(error: unknown): never {
  if (error instanceof CheckInError) {
    throw new TRPCError({ code: error.code, message: error.message });
  }
  if (error instanceof IdempotencyConflictError) {
    throw new TRPCError({ code: "CONFLICT", message: error.message });
  }
  if (error instanceof IdempotencyInProgressError) {
    throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: error.message });
  }
  throw error;
}

async function guarded<T>(execute: () => Promise<T>): Promise<T> {
  try {
    return await execute();
  } catch (error) {
    return toTrpcError(error);
  }
}

async function idempotent<T extends object>(input: {
  readonly ctx: ApiContext;
  readonly procedure: string;
  readonly key: string;
  readonly request: Readonly<Record<string, unknown>>;
  readonly execute: () => Promise<T>;
}): Promise<T> {
  return guarded(
    async () =>
      (
        await executeIdempotent({
          key: input.key,
          procedure: `checkIn.${input.procedure}`,
          personId: input.ctx.actor?.personId,
          organizationId: input.ctx.actor?.organizationId,
          request: JSON.parse(JSON.stringify(input.request)),
          now: input.ctx.now,
          execute: input.execute,
        })
      ).result,
  );
}

/** A check-in changes "who's here": bring the coach's Lock Screen up to date. */
async function afterCheckIn<
  T extends {
    readonly status: string;
    readonly target?: { readonly kind: string; readonly id: string };
  },
>(organizationId: string, now: Date, result: T): Promise<T> {
  const target = result.target;
  if (
    result.status === "checked-in" &&
    target &&
    (target.kind === "session" || target.kind === "catalog-session")
  ) {
    await pushArrivalActivity({
      organizationId,
      target: { kind: target.kind, id: target.id },
      now,
    }).catch(() => undefined);
  }
  return result;
}

const holds = (actor: ApiActor, scope: string) =>
  actor.scopes.includes("*") || actor.scopes.includes(scope);

/** The same narrowing the service applies, for demo answers. */
function demoViewer(actor: ApiActor) {
  if (
    !holds(actor, "sessions:write") &&
    !(holds(actor, "sessions:read") && holds(actor, "members:read"))
  ) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message:
        "Your role can't check people in. The front desk or the session's coach can.",
    });
  }
  const money = moneyVisibilityFor(actor);
  const desk = holds(actor, "sessions:write");
  return {
    paidState: money.paidState,
    amounts: money.amounts,
    takesPayment: desk && holds(actor, "payments:collect"),
    staffActions: desk,
  };
}

function requireDesk(actor: ApiActor, what: string): void {
  if (!holds(actor, "sessions:write")) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: `Your role can't ${what}. Nothing was changed.`,
    });
  }
}

export const checkInOperatorRouter = router({
  /** Who this is and what they can be checked in to right now, best first. */
  resolve: staff
    .use(scans)
    .input(checkInResolveInputSchema)
    .output(checkInResolveSchema)
    .mutation(({ ctx, input }) => {
      if (usesDemoData()) {
        return demoCheckInResolve({
          code: input.code,
          personId: input.personId,
          now: ctx.now,
          viewer: demoViewer(ctx.actor),
        });
      }
      return guarded(() =>
        resolveCheckIn({
          actor: ctx.actor,
          organizationId: ctx.organizationId,
          code: input.code,
          personId: input.personId,
          placeId: input.placeId,
          at: new Date(input.at),
          now: ctx.now,
        }),
      );
    }),

  /** Records the check-in through the writer that owns that kind of thing. */
  confirm: staff
    .use(scans)
    .input(checkInConfirmInputSchema)
    .output(checkInConfirmSchema)
    .mutation(({ ctx, input }) => {
      if (usesDemoData()) {
        return demoCheckInConfirm({
          personId: input.personId,
          target: input.target,
          override: input.override,
          now: ctx.now,
          at: new Date(input.at),
          viewer: demoViewer(ctx.actor),
        });
      }
      return idempotent({
        ctx,
        procedure: "confirm",
        key: input.idempotencyKey,
        request: input,
        execute: async () =>
          afterCheckIn(
            ctx.organizationId,
            ctx.now,
            await confirmCheckIn({
              actor: ctx.actor,
              organizationId: ctx.organizationId,
              personId: input.personId,
              target: input.target,
              override: input.override,
              placeId: input.placeId,
              at: new Date(input.at),
              surface: input.surface,
              method: input.method,
              idempotencyKey: input.idempotencyKey,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            }),
          ),
      });
    }),

  /** Today's check-ins at the club, newest first. */
  today: staff
    .input(checkInTodayInputSchema)
    .output(checkInTodaySchema)
    .query(({ ctx, input }) => {
      if (usesDemoData()) {
        demoViewer(ctx.actor);
        return demoCheckInToday(ctx.now);
      }
      return guarded(() =>
        loadCheckInsToday({
          actor: ctx.actor,
          organizationId: ctx.organizationId,
          at: new Date(input.at),
          limit: input.limit,
        }),
      );
    }),

  /** Find someone at this club by name (the desk only). */
  search: staff
    .use(scans)
    .input(checkInSearchInputSchema)
    .output(checkInSearchOutput)
    .query(({ ctx, input }) => {
      if (usesDemoData()) {
        if (
          !holds(ctx.actor, "sessions:write") ||
          !holds(ctx.actor, "members:read")
        ) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message:
              "Your role can't look people up here. Scan their pass instead.",
          });
        }
        return demoCheckInSearch(input.query);
      }
      return guarded(() =>
        searchCheckInPeople({
          actor: ctx.actor,
          organizationId: ctx.organizationId,
          query: input.query,
        }),
      );
    }),

  /** The club's window, auto-confirm and self check-in. */
  settings: staff.output(checkInSettingsOutput).query(({ ctx }) => {
    if (usesDemoData()) {
      demoViewer(ctx.actor);
      return { ...demoCheckInSettings };
    }
    return guarded(() =>
      getCheckInSettings({
        actor: ctx.actor,
        organizationId: ctx.organizationId,
      }),
    );
  }),

  setSettings: staff
    .input(checkInSetSettingsInputSchema)
    .output(checkInSettingsOutput)
    .mutation(({ ctx, input }) => {
      const { idempotencyKey, ...patch } = input;
      if (usesDemoData()) {
        requireDesk(ctx.actor, "change check-in settings");
        return { ...demoCheckInSettings, ...patch };
      }
      return idempotent({
        ctx,
        procedure: "setSettings",
        key: idempotencyKey,
        request: input,
        execute: () =>
          setCheckInSettings({
            actor: ctx.actor,
            organizationId: ctx.organizationId,
            patch,
            requestId: ctx.requestId,
            now: ctx.now,
          }),
      });
    }),

  /** A lost or stolen pass: the old code stops working, a new one is issued. */
  replacePass: staff
    .input(checkInReplacePassInputSchema)
    .output(checkInReplacePassSchema)
    .mutation(({ ctx, input }) => {
      requireDesk(ctx.actor, "replace a pass");
      if (usesDemoData()) {
        return {
          personId: input.personId,
          replacedAt: ctx.now.toISOString(),
        };
      }
      return idempotent({
        ctx,
        procedure: "replacePass",
        key: input.idempotencyKey,
        request: input,
        execute: () =>
          replaceMemberPass({
            organizationId: ctx.organizationId,
            actorPersonId: ctx.actor.personId,
            personId: input.personId,
            reason: input.reason,
            requestId: ctx.requestId,
            now: ctx.now,
          }),
      });
    }),
});

export const checkInPlayerRouter = router({
  /**
   * A member checks themselves in from their own phone (the arrival sheet
   * in the Player app). Refusals name what to do first (pay, sign, wait).
   */
  self: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "check-in-self",
        capacity: 20,
        refillPerMinute: 10,
      }),
    )
    .input(checkInSelfInputSchema)
    .output(checkInSelfSchema)
    .mutation(({ ctx, input }) => {
      if (usesDemoData()) {
        return {
          status: "refused" as const,
          matches: [],
          todo: [
            {
              code: "SELF_CHECK_IN_OFF" as const,
              message: "Check in at the front desk when you arrive.",
            },
          ],
        };
      }
      return idempotent({
        ctx,
        procedure: "self",
        key: input.idempotencyKey,
        // The position is compared and dropped: not even its hash is kept.
        request: { ...input, arrival: input.arrival ? "sent" : undefined },
        execute: async () =>
          afterCheckIn(
            input.organizationId,
            ctx.now,
            await selfCheckIn({
              actor: ctx.actor,
              organizationId: input.organizationId,
              target: input.target,
              placeId: input.placeId,
              arrival: input.arrival,
              forPersonId: input.forPersonId,
              at: new Date(input.at),
              idempotencyKey: input.idempotencyKey,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            }),
          ),
      });
    }),
});
