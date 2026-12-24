"use server";

import type {
  TrainingTeamsAttendee,
  TrainingTeamsChanges,
  TrainingTeamsDraftWrite,
  TrainingTeamsPublishCheck,
  TrainingTeamsRevealPreview,
  TrainingTeamsTryout,
  trainingTeamsCreateTryoutInputSchema,
  trainingTeamsNotPlacedSchema,
  trainingTeamsUpdateTryoutInputSchema,
} from "@duna/api";
import { log } from "@duna/observability";
import { revalidatePath } from "next/cache";
import type { z } from "zod";
import type { MoneyActionResult } from "@/components/money/money-action-result";
import type { DraftOp } from "@/components/training/teams-model";
import { isNotConfigured } from "@/components/training/training-data";
import { getServerCaller, getServerContext } from "@/lib/api";
import { isPermissionDenied } from "@/lib/permission-denied";
import { notSetUpMessage } from "@/lib/setup-message";

/**
 * Tryouts and the team builder's changes (TEAMS-HQ). Each answers a result
 * instead of throwing, so the screen says what happened with the reference
 * support needs. Every draft write carries the version the screen saw; a
 * stale write is an answer (`outcome: "stale"` with the draft as it is
 * now), not a failure. The publish and every change after it are confirmed
 * by the person on the screen before these run.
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
  "TOO_MANY_REQUESTS",
]);

async function run<T>(
  action: string,
  perform: () => Promise<T>,
  { revalidate = false }: { readonly revalidate?: boolean } = {},
): Promise<Result<T>> {
  const { requestId } = await getServerContext();
  try {
    const data = await perform();
    if (revalidate) revalidatePath("/training", "layout");
    log.info("hq.training_teams.action_succeeded", { action });
    return { ok: true, data };
  } catch (error) {
    const code = codeOf(error);
    if (isPermissionDenied(error)) {
      log.info("hq.training_teams.action_denied", { action });
      return {
        ok: false,
        code: "denied",
        message:
          "You don't have permission to do this here. Nothing was changed.",
        reference: requestId,
      };
    }
    if (isNotConfigured(error)) {
      log.info("hq.training_teams.action_not_configured", { action });
      return {
        ok: false,
        code: "not-configured",
        message: await notSetUpMessage({ needs: "Duna Database" }),
        reference: requestId,
      };
    }
    log.warn("hq.training_teams.action_failed", {
      action,
      code: code ?? "unknown",
    });
    return {
      ok: false,
      code: "failed",
      message:
        code && plainCodes.has(code) && error instanceof Error && error.message
          ? `${error.message.replace(/\.?$/, ".")} Nothing was changed.`
          : "Something went wrong on our side. Nothing was changed; try again.",
      reference: requestId,
    };
  }
}

async function teams() {
  return (await getServerCaller()).operator.trainingTeams;
}

/* --------------------------------------------------------------- tryouts */

export async function createTryoutAction(
  input: z.input<typeof trainingTeamsCreateTryoutInputSchema>,
): Promise<Result<TrainingTeamsTryout>> {
  return run("createTryout", async () => (await teams()).createTryout(input), {
    revalidate: true,
  });
}

export async function updateTryoutAction(
  input: z.input<typeof trainingTeamsUpdateTryoutInputSchema>,
): Promise<Result<TrainingTeamsTryout>> {
  return run("updateTryout", async () => (await teams()).updateTryout(input), {
    revalidate: true,
  });
}

export async function cancelTryoutAction(input: {
  readonly tryoutId: string;
  readonly reason: string;
}): Promise<Result<TrainingTeamsTryout>> {
  return run("cancelTryout", async () => (await teams()).cancelTryout(input), {
    revalidate: true,
  });
}

export async function addAttendeeAction(input: {
  readonly tryoutId: string;
  readonly personId: string;
}): Promise<Result<TrainingTeamsAttendee>> {
  return run("addAttendee", async () => (await teams()).addAttendee(input));
}

export async function removeAttendeeAction(input: {
  readonly tryoutId: string;
  readonly personId: string;
}): Promise<Result<{ removed: boolean }>> {
  return run("removeAttendee", async () =>
    (await teams()).removeAttendee(input),
  );
}

export async function markAttendanceAction(input: {
  readonly tryoutId: string;
  readonly personId: string;
  readonly attendance: TrainingTeamsAttendee["attendance"];
}): Promise<Result<TrainingTeamsAttendee>> {
  return run("markAttendance", async () =>
    (await teams()).markAttendance(input),
  );
}

/** A score (1–5, half steps) or a private note; `null` clears, absent keeps. */
export async function scoreAttendeeAction(input: {
  readonly tryoutId: string;
  readonly personId: string;
  readonly score?: number | null;
  readonly note?: string | null;
}): Promise<Result<TrainingTeamsAttendee>> {
  return run("scoreAttendee", async () => (await teams()).scoreAttendee(input));
}

export interface ClubPersonMatch {
  readonly personId: string;
  readonly displayName: string;
  readonly isMinor: boolean;
  readonly line: string;
}

/** People in the club by name, for "Add a player" (the club's own list). */
export async function searchClubPeopleAction(
  query: string,
): Promise<Result<readonly ClubPersonMatch[]>> {
  return run("searchPeople", async () => {
    const needle = query.trim().toLowerCase();
    if (needle.length < 2) return [];
    const workspace = await (await getServerCaller()).operator.workspace();
    return workspace.people
      .filter(
        (person) =>
          person.status !== "inactive" &&
          person.displayName.toLowerCase().includes(needle.slice(0, 80)),
      )
      .slice(0, 8)
      .map((person) => ({
        personId: person.personId,
        displayName: person.displayName,
        isMinor: person.isMinor,
        line: [
          person.isMinor ? "Junior" : undefined,
          person.membershipName,
          person.roles.includes("player") ? undefined : person.roles[0],
        ]
          .filter(Boolean)
          .join(" · "),
      }));
  });
}

/* ------------------------------------------------------------ the builder */

/** One builder change, sent with the version the screen saw. */
export async function draftWriteAction(input: {
  readonly programId: string;
  readonly version: number;
  readonly op: DraftOp;
}): Promise<Result<TrainingTeamsDraftWrite>> {
  const { programId, version, op } = input;
  return run(`draft.${op.kind}`, async () => {
    const api = await teams();
    const base = { programId, version };
    switch (op.kind) {
      case "place":
        return api.placePlayer({
          ...base,
          teamId: op.teamId,
          personId: op.personId,
        });
      case "move":
        return api.movePlayer({
          ...base,
          personId: op.personId,
          toTeamId: op.teamId,
        });
      case "unplace":
        return api.unplacePlayer({
          ...base,
          personId: op.personId,
          ...(op.note ? { note: op.note } : {}),
        });
      case "set-coach":
        return api.setCoach({
          ...base,
          teamId: op.teamId,
          personId: op.person.personId,
          role: op.role,
        });
      case "remove-coach":
        return api.removeCoach({
          ...base,
          teamId: op.teamId,
          personId: op.personId,
        });
      case "create-team":
        return api.createTeam({
          ...base,
          name: op.name,
          colourKey: op.colourKey,
          ...(op.playerLimit ? { playerLimit: op.playerLimit } : {}),
        });
      case "rename":
        return api.renameTeam({ ...base, teamId: op.teamId, name: op.name });
      case "recolour":
        return api.recolourTeam({
          ...base,
          teamId: op.teamId,
          colourKey: op.colourKey,
        });
      case "limit":
        return api.setTeamLimit({
          ...base,
          teamId: op.teamId,
          playerLimit: op.playerLimit,
        });
      case "delete-team":
        return api.deleteTeam({ ...base, teamId: op.teamId });
      case "step-down":
        return api.setStepDownTeam({
          ...base,
          teamId: op.teamId,
          stepDownTeamId: op.stepDownTeamId,
        });
      case "invitation":
        return api.setInvitation({
          ...base,
          asksToAccept: op.asksToAccept,
          answerBy: op.answerBy,
        });
    }
  });
}

export async function publishCheckAction(
  programId: string,
): Promise<Result<TrainingTeamsPublishCheck>> {
  return run("publishCheck", async () =>
    (await teams()).publishCheck({ programId }),
  );
}

/** What one placed player would see from the saved draft (read-only). */
export async function revealPreviewAction(input: {
  readonly programId: string;
  readonly personId: string;
}): Promise<Result<TrainingTeamsRevealPreview>> {
  return run("previewReveal", async () => (await teams()).previewReveal(input));
}

type NotPlaced = z.input<typeof trainingTeamsNotPlacedSchema>;

/** Publishes now, or schedules the instant (picked in the program's zone). */
export async function publishAction(input: {
  readonly programId: string;
  readonly version: number;
  readonly publishAt?: string;
  readonly notPlaced?: NotPlaced;
}): Promise<Result<TrainingTeamsDraftWrite>> {
  const { publishAt, ...rest } = input;
  return run(
    publishAt ? "schedulePublish" : "publishNow",
    async () =>
      publishAt
        ? (await teams()).schedulePublish({ ...rest, publishAt })
        : (await teams()).publishNow(rest),
    { revalidate: true },
  );
}

export async function unschedulePublishAction(input: {
  readonly programId: string;
  readonly version: number;
}): Promise<Result<TrainingTeamsDraftWrite>> {
  return run("unschedulePublish", async () =>
    (await teams()).unschedulePublish(input),
  );
}

export async function teamChangesAction(
  programId: string,
): Promise<Result<TrainingTeamsChanges>> {
  return run("changes", async () => (await teams()).changes({ programId }));
}
