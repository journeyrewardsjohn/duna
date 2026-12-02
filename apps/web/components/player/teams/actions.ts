"use server";

/**
 * Tryouts and teams actions (TEAMS-WEB), each one procedure of
 * `player.trainingTeams.*` as the signed-in person. The API checks that a
 * `personId` is the caller or a junior they are the verified guardian of; a
 * page never grants that itself.
 */
import { revalidatePath } from "next/cache";
import { getAppSession } from "@/components/app-shell/session";
import { getServerCaller } from "@/lib/api";
import type { ActionResult } from "../action-result";
import { runAction } from "../server-action";
import { openResult } from "./teams-data";
import { TEAMS_PATH, type OpenTryout, type Reveal } from "./teams-model";

/** Sign a person (the caller or a junior) up for a tryout. */
export async function signUpAction(input: {
  readonly tryoutId: string;
  readonly personId: string;
}): Promise<ActionResult<OpenTryout>> {
  return runAction("web.teams.sign_up_failed", async () => {
    const caller = await getServerCaller();
    const tryout = await caller.player.trainingTeams.signUp(input);
    revalidatePath(TEAMS_PATH);
    return tryout;
  });
}

/** Withdraw a person from a tryout (until attendance is marked). */
export async function withdrawAction(input: {
  readonly tryoutId: string;
  readonly personId: string;
}): Promise<ActionResult<OpenTryout>> {
  return runAction("web.teams.withdraw_failed", async () => {
    const caller = await getServerCaller();
    const tryout = await caller.player.trainingTeams.withdraw(input);
    revalidatePath(TEAMS_PATH);
    return tryout;
  });
}

/** Open a sealed result: the reveal. The first open is recorded by the API. */
export async function openResultAction(input: {
  readonly resultId: string;
}): Promise<ActionResult<Reveal>> {
  return runAction("web.teams.open_result_failed", async () => {
    const reveal = await openResult(await getAppSession(), input);
    revalidatePath(TEAMS_PATH);
    return reveal;
  });
}

/** Mark an in-app notice read (when the person follows it). */
export async function readNoticeAction(input: {
  readonly noticeId: string;
}): Promise<ActionResult<{ readonly read: boolean }>> {
  return runAction("web.teams.read_notice_failed", async () => {
    const caller = await getServerCaller();
    return caller.player.trainingTeams.readNotice(input);
  });
}
