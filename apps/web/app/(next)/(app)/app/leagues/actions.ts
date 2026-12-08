"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { getServerCaller } from "@/lib/api";

/**
 * "My league" actions: report, confirm or dispute this week's result, ask
 * for a sub, and pay for a place that is waiting on payment. Each answers
 * a result in words instead of throwing.
 */
type Result<T = undefined> =
  | { readonly ok: true; readonly data?: T }
  | { readonly ok: false; readonly message: string };

const plainCodes = new Set([
  "BAD_REQUEST",
  "CONFLICT",
  "PRECONDITION_FAILED",
  "NOT_FOUND",
  "FORBIDDEN",
  "TOO_MANY_REQUESTS",
]);

async function run<T>(
  seasonId: string,
  perform: () => Promise<T>,
): Promise<Result<T>> {
  try {
    const data = await perform();
    revalidatePath(`/app/leagues/${seasonId}`);
    return { ok: true, data };
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    return {
      ok: false,
      message:
        typeof code === "string" &&
        plainCodes.has(code) &&
        error instanceof Error
          ? error.message
          : "Something went wrong on our side. Nothing was changed; try again.",
    };
  }
}

export async function reportResultAction(
  seasonId: string,
  fixtureId: string,
  sets: { a: number; b: number }[],
) {
  return run(seasonId, async () => {
    const caller = await getServerCaller();
    return caller.player.leagues.reportResult({ fixtureId, sets });
  });
}

export async function confirmResultAction(seasonId: string, fixtureId: string) {
  return run(seasonId, async () => {
    const caller = await getServerCaller();
    return caller.player.leagues.confirmResult({ fixtureId });
  });
}

export async function disputeResultAction(
  seasonId: string,
  fixtureId: string,
  reason: string,
) {
  return run(seasonId, async () => {
    const caller = await getServerCaller();
    return caller.player.leagues.disputeResult({ fixtureId, reason });
  });
}

export async function requestSubAction(input: {
  readonly seasonId: string;
  readonly weekId: string;
  readonly teamId: string;
  readonly subPersonId: string;
}) {
  return run(input.seasonId, async () => {
    const caller = await getServerCaller();
    return caller.player.leagues.requestSub(input);
  });
}

export async function payRegistrationAction(
  seasonId: string,
  registrationId: string,
  idempotencyKey: string,
): Promise<Result<{ checkoutUrl?: string }>> {
  return run(seasonId, async () => {
    const incoming = await headers();
    const protocol = incoming.get("x-forwarded-proto") ?? "https";
    const host =
      incoming.get("x-forwarded-host") ??
      incoming.get("host") ??
      "localhost:3000";
    const page = `${protocol}://${host}/app/leagues/${seasonId}`;
    const caller = await getServerCaller();
    const result = await caller.player.leagues.pay({
      registrationId,
      successUrl: `${page}?checkout=success`,
      cancelUrl: `${page}?checkout=cancelled`,
      idempotencyKey,
    });
    return result.checkout?.checkoutUrl
      ? { checkoutUrl: result.checkout.checkoutUrl }
      : {};
  });
}
