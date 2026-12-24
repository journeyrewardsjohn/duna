"use server";

import type {
  GoverningBody,
  NcaaDivision,
  RecruitingProgram,
} from "@duna/core/recruiting";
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

/** Refusals of the video service connection that are written for people. */
const videoServiceRefusals = [
  "CONFLICT",
  "PRECONDITION_FAILED",
  "TOO_MANY_REQUESTS",
] as const;

type VideoServiceField = "apiToken" | "workspaceId" | "model";
type VideoServiceCheck = {
  readonly outcome: "accepted" | "rejected" | "unreachable" | "nothing-to-test";
  readonly tested: "pasted" | "saved" | "server-setting" | null;
};

/**
 * Saves or replaces the video generation service's pasted values (sealed
 * by the API). The person has confirmed it. The values are passed straight
 * to the API: never logged, never returned. After a save the saved values
 * are tried once with a read-only call, so the page can say when they last
 * worked; a failed try does not undo the save.
 */
export async function saveVideoServiceAction(input: {
  readonly apiToken: string;
  readonly workspaceId: string;
  /** Undefined leaves the saved model alone; "" clears it. */
  readonly model?: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<
  SetupResult<{
    readonly changed: readonly VideoServiceField[];
    readonly check: VideoServiceCheck | null;
  }>
> {
  return run(
    "videoService.save",
    "/admin/video-service",
    async (caller) => {
      const { changed } = await caller.admin.videoService.save({
        apiToken: input.apiToken || undefined,
        workspaceId: input.workspaceId || undefined,
        model: input.model,
        reason: input.reason.trim(),
        confirmed: true,
        idempotencyKey: uuid(input.idempotencyKey),
      });
      const check =
        changed.includes("apiToken") || changed.includes("workspaceId")
          ? await caller.admin.videoService.test({}).catch(() => null)
          : null;
      return { changed, check };
    },
    videoServiceRefusals,
  );
}

/** One read-only call with the pasted values, or with the ones in use. */
export async function testVideoServiceAction(input: {
  readonly apiToken: string;
  readonly workspaceId: string;
}): Promise<SetupResult<VideoServiceCheck>> {
  return run(
    "videoService.test",
    "/admin/video-service",
    (caller) =>
      caller.admin.videoService.test({
        apiToken: input.apiToken || undefined,
        workspaceId: input.workspaceId || undefined,
      }),
    videoServiceRefusals,
  );
}

/** Deletes the saved values. The person has confirmed it. */
export async function disconnectVideoServiceAction(input: {
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<
  SetupResult<{
    readonly removed: readonly VideoServiceField[];
    readonly fallsBackToServerSetting: boolean;
  }>
> {
  return run(
    "videoService.disconnect",
    "/admin/video-service",
    (caller) =>
      caller.admin.videoService.disconnect({
        reason: input.reason.trim(),
        confirmed: true,
        idempotencyKey: uuid(input.idempotencyKey),
      }),
    videoServiceRefusals,
  );
}

/** A flag's settings as typed: a JSON object, or nothing if it is not one. */
function flagConfiguration(
  source: string,
): Readonly<Record<string, unknown>> | undefined {
  try {
    const parsed: unknown = JSON.parse(source.trim() || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Readonly<Record<string, unknown>>)
      : undefined;
  } catch {
    return undefined;
  }
}

const flagInputProblem = (reason: string, configuration: unknown) =>
  reason.trim().length < 10
    ? "Give a reason of at least 10 characters: it is written to the audit log."
    : configuration === undefined
      ? 'The settings must be a JSON object, like {} or {"limit": 5}.'
      : undefined;

const invalid = (message: string) =>
  ({ ok: false, code: "invalid", message }) as const;

/** Creates a feature flag for a scope (Super Admin; audited with its reason). */
export async function createFeatureFlagAction(input: {
  readonly key: string;
  readonly organizationId?: string;
  readonly market?: string;
  readonly enabled: boolean;
  readonly configuration: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<SetupResult<{ readonly key: string; readonly enabled: boolean }>> {
  const configuration = flagConfiguration(input.configuration);
  const problem = !input.key.trim()
    ? "Choose the flag's key."
    : flagInputProblem(input.reason, configuration);
  if (problem || !configuration) return invalid(problem ?? "");
  return run(
    "createFeatureFlag",
    "/admin/flags",
    async (caller) => {
      const result = await caller.admin.createFeatureFlag({
        key: input.key.trim(),
        organizationId: input.organizationId || undefined,
        market: input.market?.trim() || undefined,
        enabled: input.enabled,
        configuration,
        reason: input.reason.trim(),
        confirmed: true,
        idempotencyKey: input.idempotencyKey,
      });
      return { key: result.key, enabled: result.enabled };
    },
    ["CONFLICT", "PRECONDITION_FAILED"],
  );
}

/** Turns a flag on or off, or changes its settings (Super Admin; audited). */
export async function updateFeatureFlagAction(input: {
  readonly flagId: string;
  readonly enabled: boolean;
  readonly configuration: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<SetupResult<{ readonly key: string; readonly enabled: boolean }>> {
  const configuration = flagConfiguration(input.configuration);
  const problem = flagInputProblem(input.reason, configuration);
  if (problem || !configuration) return invalid(problem ?? "");
  return run(
    "updateFeatureFlag",
    "/admin/flags",
    async (caller) => {
      const result = await caller.admin.updateFeatureFlag({
        flagId: input.flagId,
        enabled: input.enabled,
        configuration,
        reason: input.reason.trim(),
        confirmed: true,
        idempotencyKey: input.idempotencyKey,
      });
      return { key: result.key, enabled: result.enabled };
    },
    ["CONFLICT", "PRECONDITION_FAILED"],
  );
}

/* Recruiting ---------------------------------------------------------------- */

const recruitingPath = "/admin/recruiting";
const answeredAlready = ["CONFLICT", "NOT_FOUND"] as const;

/** Lets a college account see player pages, or doesn't. */
export async function reviewCollegeAction(input: {
  readonly organizationId: string;
  readonly decision: "verified" | "declined";
  readonly note: string;
  readonly idempotencyKey: string;
}) {
  return run(
    "recruiting.reviewAccount",
    recruitingPath,
    (caller) =>
      caller.admin.recruiting.reviewAccount({ ...input, confirmed: true }),
    answeredAlready,
  );
}

/** Puts a proposed rulebook in force, or dismisses it. */
export async function reviewRulesAction(input: {
  readonly id: string;
  readonly decision: "approve" | "dismiss";
  readonly idempotencyKey: string;
}) {
  return run(
    "recruiting.reviewRules",
    recruitingPath,
    (caller) =>
      caller.admin.recruiting.reviewRules({ ...input, confirmed: true }),
    answeredAlready,
  );
}

export async function checkRecruitingRulesAction(input: {
  readonly key: string;
  readonly idempotencyKey: string;
}) {
  return run("recruiting.checkRules", recruitingPath, (caller) =>
    caller.admin.recruiting.checkRules(input),
  );
}

export async function confirmProgramAction(input: {
  readonly universityId: string;
  readonly program: RecruitingProgram;
  readonly offered: boolean;
  readonly body?: GoverningBody;
  readonly division?: NcaaDivision;
  readonly idempotencyKey: string;
}) {
  return run("recruiting.confirmProgram", recruitingPath, (caller) =>
    caller.admin.recruiting.confirmProgram(input),
  );
}
