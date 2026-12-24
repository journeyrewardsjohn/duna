"use server";

/**
 * Tryouts and teams actions (TEAMS-WEB), each one procedure of
 * `player.trainingTeams.*` as the signed-in person. The API checks that a
 * `personId` is the caller or a junior they are the verified guardian of; a
 * page never grants that itself.
 */
import { revalidatePath } from "next/cache";
import { getServerCaller } from "@/lib/api";
import type { ActionResult } from "../action-result";
import { runAction } from "../server-action";
import type { SessionOutReason } from "@duna/core";
import type {
  TrainingTeamsRegistration,
  TrainingTeamsStepDown,
  WaiverRequirement,
} from "@duna/api";
import { headers } from "next/headers";
import { openResult } from "./teams-data";
import {
  type ComingSession,
  type DeclineReason,
  type OpenTryout,
  registerPath,
  type Reveal,
  TEAMS_PATH,
} from "./teams-model";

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

/** The waiver a tryout asks for, as this person has to sign it. */
export async function tryoutWaiverAction(input: {
  readonly organizationId: string;
  readonly waiverDocumentId: string;
  readonly personId: string;
}): Promise<ActionResult<readonly WaiverRequirement[]>> {
  return runAction("web.teams.waiver_failed", async () => {
    const caller = await getServerCaller();
    return caller.player.waiverRequirements({
      organizationId: input.organizationId,
      waiverDocumentIds: [input.waiverDocumentId],
      subjectPersonId: input.personId,
    });
  });
}

async function applicationOrigin(): Promise<string> {
  const list = await headers();
  const host =
    list.get("x-forwarded-host") ?? list.get("host") ?? "localhost:3000";
  return `${list.get("x-forwarded-proto") ?? "https"}://${host}`;
}

/**
 * Register for a tryout. With a fee, the place is held and the answer names
 * the page that takes the payment; that page comes back to the registration.
 */
export async function registerAction(input: {
  readonly tryoutId: string;
  readonly programId: string;
  readonly personId: string;
  readonly interestProgramId?: string;
  readonly idempotencyKey: string;
}): Promise<ActionResult<TrainingTeamsRegistration>> {
  return runAction("web.teams.register_failed", async () => {
    const [caller, origin] = await Promise.all([
      getServerCaller(),
      applicationOrigin(),
    ]);
    const { programId, ...registration } = input;
    const back = `${origin}${registerPath({ id: input.tryoutId, programId }, input.personId)}`;
    const answer = await caller.player.trainingTeams.register({
      ...registration,
      successUrl: `${back}&payment=done`,
      cancelUrl: `${back}&payment=stopped`,
    });
    revalidatePath(TEAMS_PATH);
    return answer;
  });
}

/** Say yes to a place on a team. */
export async function acceptInvitationAction(input: {
  readonly resultId: string;
}): Promise<ActionResult<Reveal>> {
  return runAction("web.teams.accept_failed", async () => {
    const caller = await getServerCaller();
    const reveal = await caller.player.trainingTeams.acceptInvitation(input);
    revalidatePath(TEAMS_PATH);
    return reveal;
  });
}

/** The lower team the club would offer for this reason, while it has room. */
export async function stepDownAction(input: {
  readonly resultId: string;
  readonly reason: DeclineReason;
}): Promise<ActionResult<TrainingTeamsStepDown>> {
  return runAction("web.teams.step_down_failed", async () => {
    const caller = await getServerCaller();
    return caller.player.trainingTeams.stepDown(input);
  });
}

/** Say no, with the reason, and take the lower team's place if chosen. */
export async function declineInvitationAction(input: {
  readonly resultId: string;
  readonly reason: DeclineReason;
  readonly note?: string;
  readonly takeTeamId?: string;
}): Promise<ActionResult<Reveal>> {
  return runAction("web.teams.decline_failed", async () => {
    const caller = await getServerCaller();
    const reveal = await caller.player.trainingTeams.declineInvitation(input);
    revalidatePath(TEAMS_PATH);
    return reveal;
  });
}

/** Open a sealed result: the reveal. The first open is recorded by the API. */
export async function openResultAction(input: {
  readonly resultId: string;
}): Promise<ActionResult<Reveal>> {
  return runAction("web.teams.open_result_failed", async () => {
    const reveal = await openResult(input);
    revalidatePath(TEAMS_PATH);
    return reveal;
  });
}

/** "I'm in" or "Can't make it" for a practice or a match. */
export async function answerSessionAction(input: {
  readonly sessionId: string;
  readonly personId: string;
  readonly startsAt: string;
  readonly answer: "in" | "out";
  readonly reason?: SessionOutReason;
  readonly note?: string;
}): Promise<ActionResult<ComingSession>> {
  return runAction("web.teams.answer_session_failed", async () => {
    const caller = await getServerCaller();
    const session = await caller.player.trainingPrograms.answerSession(input);
    revalidatePath(TEAMS_PATH);
    return session;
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
