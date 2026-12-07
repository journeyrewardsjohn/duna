"use server";

import { headers } from "next/headers";
import { getServerCaller } from "@/lib/api";

function origin(incoming: Headers): string {
  const protocol = incoming.get("x-forwarded-proto") ?? "https";
  const host =
    incoming.get("x-forwarded-host") ??
    incoming.get("host") ??
    "localhost:3000";
  return `${protocol}://${host}`;
}

const plainCodes = new Set([
  "BAD_REQUEST",
  "CONFLICT",
  "PRECONDITION_FAILED",
  "NOT_FOUND",
  "FORBIDDEN",
  "TOO_MANY_REQUESTS",
]);

/** Join a league season; answers where to go next instead of throwing. */
export async function joinLeagueAction(input: {
  readonly organizationSlug: string;
  readonly seasonSlug: string;
  readonly seasonId: string;
  readonly divisionId: string;
  readonly mode: "team" | "join-team" | "individual" | "sub";
  readonly teamName?: string;
  readonly joinCode?: string;
  readonly idempotencyKey: string;
}): Promise<
  | { readonly ok: true; readonly checkoutUrl?: string }
  | { readonly ok: false; readonly message: string }
> {
  try {
    const base = origin(await headers());
    const page = `${base}/clubs/${input.organizationSlug}/leagues/${input.seasonSlug}`;
    const caller = await getServerCaller();
    const result = await caller.player.leagues.join({
      seasonId: input.seasonId,
      divisionId: input.divisionId,
      mode: input.mode,
      ...(input.teamName ? { teamName: input.teamName } : {}),
      ...(input.joinCode ? { joinCode: input.joinCode } : {}),
      successUrl: `${base}/app/leagues/${input.seasonId}?checkout=success`,
      cancelUrl: `${page}?checkout=cancelled`,
      idempotencyKey: input.idempotencyKey,
    });
    return {
      ok: true,
      ...(result.checkout?.checkoutUrl
        ? { checkoutUrl: result.checkout.checkoutUrl }
        : {}),
    };
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (code === "UNAUTHORIZED") {
      return { ok: false, message: "Sign in to join this league." };
    }
    return {
      ok: false,
      message:
        typeof code === "string" &&
        plainCodes.has(code) &&
        error instanceof Error
          ? error.message
          : "Something went wrong on our side. Nothing was charged; try again.",
    };
  }
}
