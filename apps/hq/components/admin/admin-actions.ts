"use server";

import { log } from "@duna/observability";
import { revalidatePath } from "next/cache";
import { getServerCaller, getServerContext } from "@/lib/api";
import { isPermissionDenied } from "@/lib/permission-denied";
import type { SetupResult } from "../setup/setup-result";

/**
 * Duna Admin's changes on the new shell (H-LAST). Each is a Duna staff
 * member's explicit action; the API checks the role on every call (Super
 * Admin for message safety and Duna Support). Logs carry the action and
 * outcome only: never a message body.
 */

async function run<T>(
  action: string,
  path: string,
  perform: (caller: Awaited<ReturnType<typeof getServerCaller>>) => Promise<T>,
): Promise<SetupResult<T>> {
  const { requestId } = await getServerContext();
  try {
    const data = await perform(await getServerCaller());
    revalidatePath(path);
    log.info("hq.admin.action_succeeded", { action });
    return { ok: true, data };
  } catch (error) {
    if (isPermissionDenied(error)) {
      log.info("hq.admin.action_denied", { action });
      return {
        ok: false,
        code: "denied",
        message:
          "Only a Duna super administrator can do this. Nothing was changed.",
        reference: requestId,
      };
    }
    const code =
      typeof (error as { code?: unknown })?.code === "string"
        ? (error as { code: string }).code
        : "unknown";
    log.warn("hq.admin.action_failed", { action, code });
    return {
      ok: false,
      code: code === "BAD_REQUEST" ? "invalid" : "failed",
      message:
        code === "BAD_REQUEST" && error instanceof Error && error.message
          ? error.message
          : "Something went wrong on our side. Nothing was changed; try again.",
      reference: requestId,
    };
  }
}

export type SafetyDecision = "cleared" | "restricted" | "escalated";

/** Decides a held message: deliver it, keep it blocked, or escalate it. */
export async function reviewSafetyCaseAction(input: {
  readonly caseId: string;
  readonly decision: SafetyDecision;
  readonly note: string;
}): Promise<SetupResult<{ readonly caseId: string }>> {
  return run("reviewModeration", "/admin/messaging-safety", async (caller) => {
    await caller.messaging.reviewModeration({
      caseId: input.caseId,
      decision: input.decision,
      note: input.note.trim(),
    });
    return { caseId: input.caseId };
  });
}

/** Replies to a member as Duna Support. */
export async function replyAsSupportAction(input: {
  readonly conversationId: string;
  readonly body: string;
  readonly clientMessageId: string;
}): Promise<SetupResult<{ readonly conversationId: string }>> {
  return run("supportReply", "/admin/support", async (caller) => {
    await caller.messaging.supportReply({
      conversationId: input.conversationId,
      body: input.body.trim(),
      clientMessageId: input.clientMessageId,
    });
    return { conversationId: input.conversationId };
  });
}

/** Verifies or rejects a guardian's relationship to a minor, with the reason. */
export async function reviewGuardianAction(input: {
  readonly guardianId: string;
  readonly minorId: string;
  readonly decision: "verified" | "rejected";
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<SetupResult<{ readonly minorId: string }>> {
  return run("reviewGuardianship", "/admin/trust", async (caller) => {
    await caller.admin.reviewGuardianship({
      guardianId: input.guardianId,
      minorId: input.minorId,
      decision: input.decision,
      reason: input.reason.trim(),
      idempotencyKey: /^[0-9a-f-]{36}$/i.test(input.idempotencyKey)
        ? input.idempotencyKey
        : crypto.randomUUID(),
    });
    return { minorId: input.minorId };
  });
}
