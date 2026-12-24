"use server";

import { log } from "@duna/observability";
import { revalidatePath } from "next/cache";
import { getServerCaller, getServerContext } from "@/lib/api";
import { isPermissionDenied } from "@/lib/permission-denied";
import type { SetupResult } from "../setup/setup-result";

/**
 * The pro results desk's changes. Each is a super admin's explicit action;
 * the API checks Super Admin on every call, and the service checks again.
 */

const deskPath = "/admin/sand-data";

/** Refusals the API words for people (a conflict, a match not ready). */
const said = [
  "CONFLICT",
  "NOT_FOUND",
  "PRECONDITION_FAILED",
  "TOO_MANY_REQUESTS",
];

async function run<T>(
  action: string,
  perform: (caller: Awaited<ReturnType<typeof getServerCaller>>) => Promise<T>,
): Promise<SetupResult<T>> {
  const { requestId } = await getServerContext();
  try {
    const data = await perform(await getServerCaller());
    revalidatePath(deskPath);
    revalidatePath("/admin/player-mapping");
    log.info("hq.admin.pro_results_succeeded", { action });
    return { ok: true, data };
  } catch (error) {
    if (isPermissionDenied(error)) {
      log.info("hq.admin.pro_results_denied", { action });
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
    log.warn("hq.admin.pro_results_failed", { action, code });
    return {
      ok: false,
      code:
        code === "BAD_REQUEST"
          ? "invalid"
          : code === "CONFLICT"
            ? "conflict"
            : code === "TOO_MANY_REQUESTS"
              ? "limit"
              : "failed",
      message:
        (code === "BAD_REQUEST" || said.includes(code)) &&
        error instanceof Error &&
        error.message
          ? error.message
          : "Something went wrong on our side. Nothing was changed; try again.",
      reference: requestId,
    };
  }
}

/** Links a source player to Duna's suggested (or a chosen) person. */
export async function acceptProSuggestionAction(input: {
  readonly externalProfileId: string;
  readonly personId: string;
}): Promise<SetupResult<{ readonly externalProfileId: string }>> {
  return run("acceptProPlayerSuggestion", async (caller) => {
    await caller.admin.acceptProPlayerSuggestion(input);
    return { externalProfileId: input.externalProfileId };
  });
}

/** Says the suggested person is not this source player. */
export async function rejectProSuggestionAction(input: {
  readonly externalProfileId: string;
  readonly personId: string;
}): Promise<SetupResult<{ readonly externalProfileId: string }>> {
  return run("rejectProPlayerSuggestion", async (caller) => {
    await caller.admin.rejectProPlayerSuggestion({
      ...input,
      reason: "Not the same player (pro results desk).",
    });
    return { externalProfileId: input.externalProfileId };
  });
}

/** Accepts every unclaimed suggestion at or above a score. */
export async function bulkAcceptProSuggestionsAction(input: {
  readonly minScoreBps: number;
}): Promise<
  SetupResult<{ readonly linked: number; readonly skipped: number }>
> {
  return run("bulkAcceptProPlayerSuggestions", async (caller) => {
    const result = await caller.admin.bulkAcceptProPlayerSuggestions({
      minScoreBps: input.minScoreBps,
      limit: 100,
    });
    return { linked: result.linked, skipped: result.skipped };
  });
}

/** Links one seat of an imported match and tries to admit the match. */
export async function linkProMatchSeatAction(input: {
  readonly importedMatchId: string;
  readonly externalPersonId: string;
  readonly personId: string;
}): Promise<
  SetupResult<{ readonly approved: boolean; readonly autoApprove: boolean }>
> {
  return run("linkProMatchSeat", async (caller) => {
    const result = await caller.admin.linkProMatchSeat(input);
    return { approved: result.approved, autoApprove: result.autoApprove };
  });
}

/** Undoes one automatic approval and holds the match for a person. */
export async function undoProAutoApprovalAction(input: {
  readonly importedMatchId: string;
  readonly reason: string;
}): Promise<SetupResult<{ readonly importedMatchId: string }>> {
  return run("undoProAutoApproval", async (caller) => {
    await caller.admin.undoProAutoApproval(input);
    return { importedMatchId: input.importedMatchId };
  });
}

/** Runs identity resolution and auto-approval over today's queues. */
export async function runProAutomationAction(): Promise<
  SetupResult<{
    readonly linked: number;
    readonly suggested: number;
    readonly approved: number;
    readonly considered: number;
    readonly autoApprove: boolean;
  }>
> {
  return run("runProAutomation", async (caller) => {
    const result = await caller.admin.runProAutomation({ approvalLimit: 400 });
    return {
      linked: result.identities.linked,
      suggested: result.identities.suggested,
      approved: result.approvals.approved,
      considered: result.approvals.considered,
      autoApprove: result.autoApprove,
    };
  });
}
