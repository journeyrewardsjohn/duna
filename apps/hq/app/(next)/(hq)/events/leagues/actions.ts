"use server";

import type {
  leagueAddTeamInputSchema,
  leagueCreateInputSchema,
  leagueEnterResultInputSchema,
  leagueRainOutInputSchema,
  leagueRescheduleInputSchema,
  leagueTransitionInputSchema,
  leagueUpdateInputSchema,
} from "@duna/api";
import { log } from "@duna/observability";
import { revalidatePath } from "next/cache";
import type { z } from "zod";
import type { MoneyActionResult } from "@/components/money/money-action-result";
import { getServerCaller, getServerContext } from "@/lib/api";
import { isPermissionDenied } from "@/lib/permission-denied";

/**
 * League seasons' changes in HQ. Each is a person's confirmed action and
 * answers a result instead of throwing, so the screen says what happened
 * with the reference support needs. Publishing the schedule, starting the
 * playoffs, sending a reminder, a rainout and cancelling notify players;
 * the screen asks before each of those. Cancelling refunds paid entries.
 */
type Result<T> = MoneyActionResult<T>;

function codeOf(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
}

const plainCodes = new Set([
  "BAD_REQUEST",
  "CONFLICT",
  "PRECONDITION_FAILED",
  "NOT_FOUND",
  "FORBIDDEN",
  "TOO_MANY_REQUESTS",
]);

async function run<T>(
  action: string,
  perform: () => Promise<T>,
): Promise<Result<T>> {
  const { requestId } = await getServerContext();
  try {
    const data = await perform();
    revalidatePath("/events/leagues", "layout");
    log.info("hq.leagues.action_succeeded", { action });
    return { ok: true, data };
  } catch (error) {
    const code = codeOf(error);
    if (isPermissionDenied(error) && code !== "FORBIDDEN") {
      return {
        ok: false,
        code: "denied",
        message:
          "You don't have permission to do this here. Nothing was changed.",
        reference: requestId,
      };
    }
    log.warn("hq.leagues.action_failed", { action, code: code ?? "unknown" });
    return {
      ok: false,
      code: code === "FORBIDDEN" ? "denied" : "failed",
      message:
        code && plainCodes.has(code) && error instanceof Error && error.message
          ? `${error.message} Nothing was changed.`
          : "Something went wrong on our side. Nothing was changed; try again.",
      reference: requestId,
    };
  }
}

export async function createSeasonAction(
  input: z.infer<typeof leagueCreateInputSchema>,
) {
  return run("create", async () => {
    const caller = await getServerCaller();
    const season = await caller.operator.leagues.create(input);
    return { seasonId: season.id };
  });
}

export async function updateSeasonAction(
  input: z.infer<typeof leagueUpdateInputSchema>,
) {
  return run("update", async () => {
    const caller = await getServerCaller();
    const season = await caller.operator.leagues.update(input);
    return { seasonId: season.id, version: season.version };
  });
}

export async function transitionSeasonAction(
  input: z.infer<typeof leagueTransitionInputSchema>,
) {
  return run(`transition:${input.action}`, async () => {
    const caller = await getServerCaller();
    return caller.operator.leagues.transition(input);
  });
}

export async function previewScheduleAction(seasonId: string) {
  return run("preview", async () => {
    const caller = await getServerCaller();
    return caller.operator.leagues.previewSchedule({ seasonId });
  });
}

export async function addTeamAction(
  input: z.infer<typeof leagueAddTeamInputSchema>,
) {
  return run("addTeam", async () => {
    const caller = await getServerCaller();
    return caller.operator.leagues.addTeam(input);
  });
}

export async function withdrawTeamAction(teamId: string) {
  return run("withdrawTeam", async () => {
    const caller = await getServerCaller();
    return caller.operator.leagues.withdrawTeam({ teamId });
  });
}

export async function promoteTeamAction(teamId: string) {
  return run("promoteTeam", async () => {
    const caller = await getServerCaller();
    return caller.operator.leagues.promoteTeam({ teamId });
  });
}

export async function formTeamsAction(seasonId: string, divisionId: string) {
  return run("formTeams", async () => {
    const caller = await getServerCaller();
    return caller.operator.leagues.formTeams({ seasonId, divisionId });
  });
}

export async function enterResultAction(
  input: z.infer<typeof leagueEnterResultInputSchema>,
) {
  return run("enterResult", async () => {
    const caller = await getServerCaller();
    return caller.operator.leagues.enterResult(input);
  });
}

export async function rainOutAction(
  input: z.infer<typeof leagueRainOutInputSchema>,
) {
  return run("rainOut", async () => {
    const caller = await getServerCaller();
    return caller.operator.leagues.rainOut(input);
  });
}

export async function rescheduleAction(
  input: z.infer<typeof leagueRescheduleInputSchema>,
) {
  return run("reschedule", async () => {
    const caller = await getServerCaller();
    return caller.operator.leagues.reschedule(input);
  });
}

export async function sendReminderAction(seasonId: string, weekId: string) {
  return run("reminder", async () => {
    const caller = await getServerCaller();
    return caller.operator.leagues.sendWeekReminder({ seasonId, weekId });
  });
}

export async function decideSubAction(subId: string, approve: boolean) {
  return run("decideSub", async () => {
    const caller = await getServerCaller();
    return caller.operator.leagues.decideSub({ subId, approve });
  });
}
