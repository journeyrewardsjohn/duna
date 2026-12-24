/**
 * Router seam: guest coaches. Mounted once in ../router.ts as
 * `operator.guestCoaches`. Shapes: ../contracts/guest-coaches.ts. Rules:
 * docs/product/team.md. Whoever may change the team ("members:write"); every
 * write is idempotent. Nothing here sends a message or gives anyone access.
 */
import { TRPCError } from "@trpc/server";
import { organizationProcedure, rateLimitMiddleware, router } from "../auth";
import type { ApiContext } from "../context";
import {
  type GuestCoach,
  guestCoachAddInputSchema,
  guestCoachRemoveInputSchema,
  guestCoachRenameInputSchema,
  guestCoachSchema,
} from "../contracts/guest-coaches";
import {
  executeIdempotent,
  IdempotencyConflictError,
  IdempotencyInProgressError,
} from "../idempotency";
import { usesDemoData } from "../services/data-source";
import {
  addGuestCoach,
  GuestCoachError,
  type GuestCoachContext,
  removeGuestCoach,
  renameGuestCoach,
} from "../services/guest-coaches";

const write = organizationProcedure("members:write").use(
  rateLimitMiddleware({
    id: "guest-coaches",
    capacity: 40,
    refillPerMinute: 20,
    scope: "organization",
  }),
);

async function change(
  ctx: ApiContext,
  procedure: "add" | "rename" | "remove",
  input: { readonly idempotencyKey: string } & Record<string, unknown>,
  execute: (context: GuestCoachContext) => Promise<GuestCoach>,
): Promise<GuestCoach> {
  if (usesDemoData()) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message:
        "Guest coaches can be changed once the club's own data is connected.",
    });
  }
  const { idempotencyKey, ...request } = input;
  try {
    return (
      await executeIdempotent({
        key: idempotencyKey,
        procedure: `operator.guestCoaches.${procedure}`,
        personId: ctx.actor?.personId,
        organizationId: ctx.actor?.organizationId,
        request: JSON.parse(JSON.stringify(request)),
        now: ctx.now,
        execute: () =>
          execute({
            actor: ctx.actor!,
            organizationId: ctx.actor!.organizationId!,
            now: ctx.now,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
          }),
      })
    ).result;
  } catch (error) {
    if (error instanceof GuestCoachError) {
      throw new TRPCError({
        code: error.code,
        message: error.message,
        cause: error,
      });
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

export const guestCoachesRouter = router({
  /** Adds a coach by name, or brings back one removed before. */
  add: write
    .input(guestCoachAddInputSchema)
    .output(guestCoachSchema)
    .mutation(({ input, ctx }) =>
      change(ctx, "add", input, (context) => addGuestCoach(context, input)),
    ),

  rename: write
    .input(guestCoachRenameInputSchema)
    .output(guestCoachSchema)
    .mutation(({ input, ctx }) =>
      change(ctx, "rename", input, (context) =>
        renameGuestCoach(context, input),
      ),
    ),

  /** Refused while an offering or a booked session still names them. */
  remove: write
    .input(guestCoachRemoveInputSchema)
    .output(guestCoachSchema)
    .mutation(({ input, ctx }) =>
      change(ctx, "remove", input, (context) =>
        removeGuestCoach(context, input),
      ),
    ),
});
