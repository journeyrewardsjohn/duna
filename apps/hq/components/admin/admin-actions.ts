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
  /** Refusals whose message the API wrote for people, beyond BAD_REQUEST. */
  said?: readonly string[],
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
      code:
        code === "BAD_REQUEST"
          ? "invalid"
          : code === "CONFLICT"
            ? "conflict"
            : "failed",
      message:
        (code === "BAD_REQUEST" || (said && said.includes(code))) &&
        error instanceof Error &&
        error.message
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

const uuid = (value: string) =>
  /^[0-9a-f-]{36}$/i.test(value) ? value : crypto.randomUUID();
/** The stream list's refusals are written for the person reading them. */
const streamHostRefusals = ["CONFLICT", "NOT_FOUND"] as const;

/** Allows stream links from a host. The person has confirmed it. */
export async function addStreamHostAction(input: {
  readonly hostPattern: string;
  readonly service: string;
  readonly mode: "embed" | "open-outside";
  readonly embedTemplate?: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<
  SetupResult<{ readonly hostPattern: string; readonly changed: boolean }>
> {
  return run(
    "streamHosts.add",
    "/admin/stream-services",
    async (caller) => {
      const result = await caller.admin.streamHosts.add({
        hostPattern: input.hostPattern,
        service: input.service,
        mode: input.mode,
        embedTemplate: input.mode === "embed" ? input.embedTemplate : undefined,
        reason: input.reason.trim(),
        confirmed: true,
        idempotencyKey: uuid(input.idempotencyKey),
      });
      return { hostPattern: result.hostPattern, changed: result.changed };
    },
    streamHostRefusals,
  );
}

/** Turns a host off or on, or removes it. The person has confirmed it. */
export async function changeStreamHostAction(input: {
  readonly id: string;
  readonly to: "on" | "off" | "removed";
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<SetupResult<{ readonly hostPattern: string }>> {
  return run(
    `streamHosts.${input.to}`,
    "/admin/stream-services",
    async (caller) => {
      const base = {
        id: input.id,
        reason: input.reason.trim(),
        confirmed: true as const,
        idempotencyKey: uuid(input.idempotencyKey),
      };
      const result =
        input.to === "removed"
          ? await caller.admin.streamHosts.remove(base)
          : await caller.admin.streamHosts.setActive({
              ...base,
              active: input.to === "on",
            });
      return { hostPattern: result.hostPattern };
    },
    streamHostRefusals,
  );
}
