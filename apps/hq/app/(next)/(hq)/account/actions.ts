"use server";

import { log } from "@duna/observability";
import { revalidatePath } from "next/cache";
import { getServerCaller, getServerContext } from "@/lib/api";
import { isPermissionDenied } from "@/lib/permission-denied";
import type { SettingsResult } from "@/components/settings/settings-result";

/**
 * The personal account's requests (H-SETTINGS). Deletion is a request that
 * Duna reviews, never an instant erase; it can be taken back until the review
 * finishes. Logs carry the outcome only: never the reason a person typed.
 */

function codeOf(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
}

const plainCodes = new Set([
  "BAD_REQUEST",
  "CONFLICT",
  "PRECONDITION_FAILED",
  "TOO_MANY_REQUESTS",
]);

const uuid = (value: string | undefined) =>
  value &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
    ? value
    : crypto.randomUUID();

async function run<T>(
  action: string,
  perform: () => Promise<T>,
): Promise<SettingsResult<T>> {
  const { requestId } = await getServerContext();
  try {
    const data = await perform();
    revalidatePath("/account");
    log.info("hq.account.action_succeeded", { action });
    return { ok: true, data };
  } catch (error) {
    const code = codeOf(error);
    if (isPermissionDenied(error)) {
      log.info("hq.account.action_denied", { action });
      return {
        ok: false,
        code: "denied",
        message: "Sign in again to do this. Nothing was changed.",
        reference: requestId,
      };
    }
    log.warn("hq.account.action_failed", { action, code: code ?? "unknown" });
    return {
      ok: false,
      code: "failed",
      message:
        code && plainCodes.has(code) && error instanceof Error && error.message
          ? `${error.message} Nothing was changed.`
          : "Something went wrong on our side. Nothing was changed; try again.",
      reference: requestId,
    };
  }
}

export async function requestAccountDeletionAction(input: {
  readonly reason?: string;
  readonly forfeitOrganizationCredits: boolean;
  readonly idempotencyKey?: string;
}) {
  return run("requestAccountDeletion", async () => {
    const caller = await getServerCaller();
    return caller.player.requestAccountDeletion({
      reason: input.reason?.trim().slice(0, 1_000) || undefined,
      forfeitOrganizationCredits: input.forfeitOrganizationCredits,
      idempotencyKey: uuid(input.idempotencyKey),
    });
  });
}

export async function cancelAccountDeletionAction(input: {
  readonly idempotencyKey?: string;
}) {
  return run("cancelAccountDeletion", async () => {
    const caller = await getServerCaller();
    return caller.player.cancelAccountDeletion({
      idempotencyKey: uuid(input.idempotencyKey),
    });
  });
}

/** A copy of everything Duna holds about the person, as JSON text. */
export async function exportMyDataAction() {
  return run("exportMyData", async () => {
    const caller = await getServerCaller();
    const data = await caller.player.dataExport();
    return { json: JSON.stringify(data, null, 2) };
  });
}
