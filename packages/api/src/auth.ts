import { TRPCError, initTRPC } from "@trpc/server";
import type { ApiContext } from "./context";
import {
  formatObservedErrorShape,
  observeProcedure,
} from "./observability/trpc";
import { consumeRateLimit, e2eRateLimitMultiplier } from "./rate-limit";
import { siteProcedureDecision } from "./services/connect/site-gate";
import { VIEW_AS_REFUSAL, viewAsDecision } from "./services/demo-view-as/gate";
import { log } from "@duna/observability";

export interface ProcedurePolicy {
  requiredScope?: string;
  organizationScoped?: boolean;
}

export const t = initTRPC
  .context<ApiContext>()
  .meta<ProcedurePolicy>()
  .create({
    errorFormatter({ shape, error, ctx }) {
      // Every error carries `data.requestId`; unexpected failures get a safe
      // message with the reference (observability/trpc.ts).
      const observed = formatObservedErrorShape(shape, error, ctx);
      // Duna Health refusals carry a typed reason the app can render
      // (services/health/policy.ts HealthRefusalReason). Nothing else is added.
      const cause = error.cause as { healthReason?: unknown } | undefined;
      const healthReason =
        typeof cause?.healthReason === "string"
          ? cause.healthReason
          : undefined;
      // A join refused only for Sand Rating can be asked for instead
      // (docs/product/shared-bookings.md, section B): one boolean, no detail.
      const canRequestToJoin =
        (
          error.cause as
            { details?: { canRequestToJoin?: unknown } } | undefined
        )?.details?.canRequestToJoin === true;
      return healthReason || canRequestToJoin
        ? {
            ...observed,
            data: {
              ...observed.data,
              ...(healthReason ? { healthReason } : {}),
              ...(canRequestToJoin ? { canRequestToJoin: true } : {}),
            },
          }
        : observed;
    },
  });

export const router = t.router;
export const createCallerFactory = t.createCallerFactory;

/**
 * Every procedure starts here: one log line per call with path, type,
 * duration, result code, request / actor / organisation ids (never input),
 * and unexpected failures reported once.
 */
/**
 * Duna Connect: a call made with a club website's site token
 * (`actor.siteSession`) may reach only the procedures listed in
 * ./services/connect/site-gate.ts, each limited to the token's organization. This is
 * the one place it is enforced; nothing is allowed by default.
 */
const siteSessionGate = t.middleware(
  async ({ ctx, path, type, getRawInput, next }) => {
    const session = ctx.actor?.siteSession;
    if (!session) return next();
    const decision = siteProcedureDecision(path, type);
    if (decision.kind === "public") {
      // Public reads run as anonymous: no member data rides along.
      return next({ ctx: { ...ctx, actor: undefined } });
    }
    const { policy } = decision;
    if (policy.before) {
      await policy.before({
        session,
        personId: ctx.actor!.personId,
        input: await getRawInput(),
      });
    }
    const result = await next();
    if (!result.ok || !policy.after) return result;
    return { ...result, data: policy.after(result.data, session) };
  },
);

/**
 * View as a demo member: while a real HQ user views duna.coach as one of
 * their demo club's sample people (`actor.viewAs`), every call is held to
 * that demo club and the person's own demo flows
 * (./services/demo-view-as/gate.ts). This is the one place it is enforced.
 */
const viewAsGate = t.middleware(
  async ({ ctx, path, type, getRawInput, next }) => {
    const actor = ctx.actor;
    if (!actor?.viewAs) return next();
    const decision = await viewAsDecision({
      actor,
      path,
      type,
      input: await getRawInput(),
    });
    if (!decision.allowed) {
      log.info("demo.view_as.refused", {
        requestId: ctx.requestId,
        path,
        reason: decision.reason,
      });
      throw new TRPCError({ code: "FORBIDDEN", message: VIEW_AS_REFUSAL });
    }
    return next();
  },
);

const observedProcedure = t.procedure
  .use((opts) => observeProcedure(opts))
  .use(siteSessionGate)
  .use(viewAsGate);

export interface RateLimitPolicy {
  readonly id: string;
  readonly capacity: number;
  readonly refillPerMinute: number;
  readonly cost?: number;
  readonly scope?: "actor" | "organization" | "ip";
}

async function consumePolicy(
  policy: RateLimitPolicy,
  ctx: ApiContext,
): Promise<{ readonly allowed: boolean; readonly retryAfterSeconds: number }> {
  const identity =
    policy.scope === "organization"
      ? (ctx.actor?.organizationId ?? ctx.actor?.personId)
      : policy.scope === "ip"
        ? ctx.ipAddress
        : (ctx.actor?.personId ?? ctx.ipAddress);
  // 1 everywhere except the Playwright web servers; always 1 in production.
  const multiplier = e2eRateLimitMultiplier();
  return consumeRateLimit({
    key: `${policy.id}:${identity ?? "anonymous"}`,
    capacity: policy.capacity * multiplier,
    refillPerMinute: policy.refillPerMinute * multiplier,
    cost: policy.cost,
    now: ctx.now,
  });
}

function rateLimitExceeded(retryAfterSeconds: number): TRPCError {
  return new TRPCError({
    code: "TOO_MANY_REQUESTS",
    message: `Rate limit exceeded. Retry in ${retryAfterSeconds} seconds.`,
  });
}

export function rateLimitMiddleware(policy: RateLimitPolicy) {
  return t.middleware(async ({ ctx, next }) => {
    const decision = await consumePolicy(policy, ctx);
    if (!decision.allowed) throw rateLimitExceeded(decision.retryAfterSeconds);
    return next();
  });
}

export const publicProcedure = observedProcedure.use(
  rateLimitMiddleware({
    id: "public",
    capacity: 300,
    refillPerMinute: 300,
    scope: "ip",
  }),
);

const requireActor = t.middleware(({ ctx, next }) => {
  if (!ctx.actor) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Sign in required" });
  }
  return next({ ctx: { ...ctx, actor: ctx.actor } });
});

const authenticatedPolicy: RateLimitPolicy = {
  id: "authenticated",
  capacity: 180,
  refillPerMinute: 180,
};

const organizationPolicy: RateLimitPolicy = {
  id: "organization",
  capacity: 1_200,
  refillPerMinute: 1_200,
  scope: "organization",
};

export const protectedProcedure = observedProcedure
  .use(requireActor)
  .use(rateLimitMiddleware(authenticatedPolicy));

export const adultProcedure = protectedProcedure.use(
  t.middleware(({ ctx, next }) => {
    if (ctx.actor?.ageBand !== "adult") {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message:
          "An adult identity is required. Minor activity must use a verified guardian flow.",
      });
    }
    return next({ ctx: { ...ctx, actor: ctx.actor } });
  }),
);

export function requireScope(scope: string) {
  return t.middleware(({ ctx, next }) => {
    if (!ctx.actor) {
      throw new TRPCError({
        code: "UNAUTHORIZED",
        message: "Sign in required",
      });
    }
    if (!ctx.actor.scopes.includes("*") && !ctx.actor.scopes.includes(scope)) {
      throw missingScope(scope);
    }
    return next({ ctx: { ...ctx, actor: ctx.actor } });
  });
}

function missingScope(scope: string): TRPCError {
  return new TRPCError({
    code: "FORBIDDEN",
    message: `Missing required scope: ${scope}`,
  });
}

export function organizationProcedure(scope: string) {
  return (
    observedProcedure
      .use(requireActor)
      .meta({ requiredScope: scope, organizationScoped: true })
      // The person's budget, the permission and the organisation's budget,
      // refused in that order as before. Each budget is a write to the
      // primary, and every HQ page makes several of these calls, so the two
      // travel together instead of one after the other. A call the person
      // may not make is never charged to the organisation.
      .use(async ({ ctx, next }) => {
        const permitted =
          ctx.actor.scopes.includes("*") || ctx.actor.scopes.includes(scope);
        const [person, organization] = await Promise.all([
          consumePolicy(authenticatedPolicy, ctx),
          permitted ? consumePolicy(organizationPolicy, ctx) : undefined,
        ]);
        if (!person.allowed) throw rateLimitExceeded(person.retryAfterSeconds);
        if (!permitted) throw missingScope(scope);
        if (organization && !organization.allowed) {
          throw rateLimitExceeded(organization.retryAfterSeconds);
        }
        return next({ ctx: { ...ctx, actor: ctx.actor } });
      })
      .use(({ ctx, next }) => {
        if (!ctx.actor.organizationId) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "An organization context is required",
          });
        }
        return next({
          ctx: {
            ...ctx,
            actor: ctx.actor,
            organizationId: ctx.actor.organizationId,
          },
        });
      })
  );
}

export const adminProcedure = protectedProcedure.use(
  t.middleware(({ ctx, next }) => {
    if (
      !ctx.actor ||
      (!ctx.actor.roles.includes("admin") &&
        !ctx.actor.roles.includes("super-admin"))
    ) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Platform administration access required",
      });
    }
    return next({ ctx: { ...ctx, actor: ctx.actor } });
  }),
);

export const superAdminProcedure = protectedProcedure.use(
  t.middleware(({ ctx, next }) => {
    if (!ctx.actor?.roles.includes("super-admin")) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Super Admin access required",
      });
    }
    return next({ ctx: { ...ctx, actor: ctx.actor } });
  }),
);
