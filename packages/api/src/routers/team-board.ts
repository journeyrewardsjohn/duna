/**
 * Router seam: the team board. Mounted once in ../router.ts as
 * `operator.teamBoard`. Shapes: ../contracts/team-board.ts. Rules:
 * docs/product/team-board.md. Owners, managers and directors
 * ("sessions:write"); every write is idempotent, and adding teams from a
 * list needs `confirmed: true`. Nothing here sends a message or moves money.
 */
import { TRPCError } from "@trpc/server";
import { organizationProcedure, rateLimitMiddleware, router } from "../auth";
import type { ApiContext } from "../context";
import {
  teamBoardMoveInputSchema,
  teamBoardMoveResultSchema,
  teamBoardRenameInputSchema,
  teamBoardRenameResultSchema,
  teamListImportInputSchema,
  teamListImportResultSchema,
  teamListPreviewInputSchema,
  teamListPreviewSchema,
} from "../contracts/team-board";
import {
  executeIdempotent,
  IdempotencyConflictError,
  IdempotencyInProgressError,
} from "../idempotency";
import { usesDemoData } from "../services/data-source";
import { importTeamList, previewTeamList } from "../services/team-board/import";
import { moveTeamPlayer } from "../services/team-board/move";
import { renameTeam } from "../services/team-board/rename";
import {
  TeamBoardError,
  type TeamBoardContext,
} from "../services/team-board/shared";

const write = organizationProcedure("sessions:write");

const listWrites = rateLimitMiddleware({
  id: "team-list",
  capacity: 20,
  refillPerMinute: 6,
  scope: "organization",
});

const context = (ctx: ApiContext): TeamBoardContext => ({
  actor: ctx.actor!,
  organizationId: ctx.actor!.organizationId!,
  now: ctx.now,
  requestId: ctx.requestId,
  ipAddress: ctx.ipAddress,
});

async function guarded<T>(run: () => Promise<T>): Promise<T> {
  if (usesDemoData()) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Teams can be changed once the club's own data is connected.",
    });
  }
  try {
    return await run();
  } catch (error) {
    if (error instanceof TeamBoardError) {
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

function idempotent<T extends object>(
  ctx: ApiContext,
  procedure: string,
  input: { readonly idempotencyKey: string } & Record<string, unknown>,
  execute: () => Promise<T>,
): Promise<T> {
  return guarded(async () => {
    const { idempotencyKey, ...request } = input;
    return (
      await executeIdempotent({
        key: idempotencyKey,
        procedure: `operator.teamBoard.${procedure}`,
        personId: ctx.actor?.personId,
        organizationId: ctx.actor?.organizationId,
        request: JSON.parse(JSON.stringify(request)),
        now: ctx.now,
        execute,
      })
    ).result;
  });
}

export const teamBoardRouter = router({
  /** Moves one player to another team, or swaps two. Reversible. */
  move: write
    .input(teamBoardMoveInputSchema)
    .output(teamBoardMoveResultSchema)
    .mutation(({ input, ctx }) =>
      idempotent(ctx, "move", input, () => moveTeamPlayer(context(ctx), input)),
    ),

  /** Gives a team its own name, or takes it away again. Reversible. */
  rename: write
    .input(teamBoardRenameInputSchema)
    .output(teamBoardRenameResultSchema)
    .mutation(({ input, ctx }) =>
      idempotent(ctx, "rename", input, () => renameTeam(context(ctx), input)),
    ),

  /** Looks the names up; writes nothing. */
  listPreview: write
    .use(listWrites)
    .input(teamListPreviewInputSchema)
    .output(teamListPreviewSchema)
    .mutation(({ input, ctx }) =>
      guarded(() => previewTeamList(context(ctx), input)),
    ),

  listImport: write
    .use(listWrites)
    .input(teamListImportInputSchema)
    .output(teamListImportResultSchema)
    .mutation(({ input, ctx }) =>
      idempotent(ctx, "listImport", input, () =>
        importTeamList(context(ctx), input),
      ),
    ),
});
