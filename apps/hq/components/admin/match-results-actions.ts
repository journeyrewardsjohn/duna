"use server";

import { revalidatePath } from "next/cache";
import { getServerCaller } from "@/lib/api";
import type { MatchChange, SetScore } from "./match-results-form";

type Caller = Awaited<ReturnType<typeof getServerCaller>>;

export type MatchPreview = Awaited<
  ReturnType<Caller["admin"]["matches"]["previewEdit"]>
>;
export type MatchOutcome = Awaited<
  ReturnType<Caller["admin"]["matches"]["editResult"]>
>;

/** Plain-words answers: a thrown error would be hidden from the screen. */
export type MatchActionResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string };

function refusal(
  error: unknown,
  fallback: string,
): { ok: false; message: string } {
  return {
    ok: false,
    message:
      error instanceof Error && error.message.trim() ? error.message : fallback,
  };
}

export async function previewMatchResultAction(input: {
  readonly matchId: string;
  readonly change: MatchChange;
}): Promise<MatchActionResult<MatchPreview>> {
  try {
    const caller = await getServerCaller();
    const value = await caller.admin.matches.previewEdit({
      matchId: input.matchId,
      change:
        input.change.kind === "void"
          ? { kind: "void" }
          : {
              kind: "edit",
              sets: input.change.sets.map((set: SetScore) => ({ ...set })),
              ...(input.change.winner ? { winner: input.change.winner } : {}),
            },
    });
    return { ok: true, value };
  } catch (error) {
    return refusal(error, "The Duna Rating preview could not be worked out.");
  }
}

export async function saveMatchResultAction(
  input:
    | {
        readonly kind: "edit";
        readonly matchId: string;
        readonly sets: readonly SetScore[];
        readonly winner?: "A" | "B";
        readonly reason: string;
        readonly notify: boolean;
        readonly idempotencyKey: string;
      }
    | {
        readonly kind: "void";
        readonly matchId: string;
        readonly reason: string;
        readonly notify: boolean;
        readonly idempotencyKey: string;
      },
): Promise<MatchActionResult<MatchOutcome>> {
  try {
    const caller = await getServerCaller();
    const value =
      input.kind === "void"
        ? await caller.admin.matches.voidResult({
            matchId: input.matchId,
            reason: input.reason,
            notify: input.notify,
            idempotencyKey: input.idempotencyKey,
          })
        : await caller.admin.matches.editResult({
            matchId: input.matchId,
            sets: input.sets.map((set) => ({ ...set })),
            ...(input.winner ? { winner: input.winner } : {}),
            reason: input.reason,
            notify: input.notify,
            idempotencyKey: input.idempotencyKey,
          });
    revalidatePath("/admin/match-results");
    revalidatePath("/admin/ratings");
    return { ok: true, value };
  } catch (error) {
    return refusal(error, "The result could not be saved. Nothing changed.");
  }
}
