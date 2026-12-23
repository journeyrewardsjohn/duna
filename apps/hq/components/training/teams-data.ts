import type { TrainingProgramsProgram } from "@duna/api";
import { cache } from "react";
import { getServerCaller } from "@/lib/api";
import {
  canRunProgram,
  type Loaded,
  loadProgram,
  loadPrograms,
  settle,
  type TrainingContext,
  trainingContext,
} from "./training-data";
import type { ProgramStub } from "./training-screen";
import type { TryoutChoices } from "./tryout-model";

/**
 * Tryouts and teams' reads (TEAMS-HQ). Every read becomes an honest result
 * (see `Loaded`); nothing here invents a figure. Scores and notes come only
 * from the operator procedures, which need the program-manage permission.
 */

export const loadTryouts = cache(async (programId: string) => {
  const caller = await getServerCaller();
  return settle(
    () => caller.operator.trainingTeams.tryouts({ programId }),
    "tryouts",
  );
});

export const loadAttendees = cache(async (tryoutId: string) => {
  const caller = await getServerCaller();
  return settle(
    () => caller.operator.trainingTeams.attendees({ tryoutId }),
    "attendees",
  );
});

/**
 * What a tryout's terms can be chosen from: the club's active waivers, its
 * running programs and its currency. A list that cannot be read is empty;
 * the tryout can still be saved without it.
 */
export const loadTryoutChoices = cache(async (): Promise<TryoutChoices> => {
  const caller = await getServerCaller();
  const [workspace, waivers, programs] = await Promise.all([
    settle(() => caller.operator.workspace(), "tryoutCurrency"),
    settle(() => caller.operator.waiverWorkspace(), "tryoutWaivers"),
    loadPrograms(),
  ]);
  return {
    ...(workspace.state === "ok"
      ? { currency: workspace.data.organization.currency }
      : {}),
    waivers:
      waivers.state === "ok"
        ? waivers.data.documents
            .filter((waiver) => waiver.status === "active")
            .map((waiver) => ({ id: waiver.id, title: waiver.title }))
        : [],
    programs:
      programs.state === "ok"
        ? programs.data.items
            .filter(
              (item) =>
                item.status !== "cancelled" &&
                item.status !== "archived" &&
                item.status !== "completed",
            )
            .map((item) => ({ id: item.id, title: item.title }))
        : [],
  };
});

export const loadTeamDraft = cache(async (programId: string) => {
  const caller = await getServerCaller();
  return settle(
    () => caller.operator.trainingTeams.draft({ programId }),
    "teamDraft",
  );
});

export const loadTeamChanges = cache(async (programId: string) => {
  const caller = await getServerCaller();
  return settle(
    () => caller.operator.trainingTeams.changes({ programId }),
    "teamChanges",
  );
});

/**
 * The program a tryouts or teams tab belongs to. The program read gives
 * the full header; when it is not there but the tab's own read is (it
 * carries the title), the tab still opens with the title and the tabs.
 */
export async function programForTab<T extends { programTitle: string }>(
  programId: string,
  tabRead: Loaded<T>,
): Promise<{
  readonly context: TrainingContext;
  readonly program: TrainingProgramsProgram | ProgramStub;
  readonly full?: TrainingProgramsProgram;
  readonly canRun: boolean;
}> {
  const context = await trainingContext();
  const loaded = await loadProgram(programId);
  if (loaded.state === "ok") {
    return {
      context,
      program: loaded.data,
      full: loaded.data,
      canRun: canRunProgram(context, loaded.data),
    };
  }
  return {
    context,
    program: {
      id: programId,
      title: tabRead.state === "ok" ? tabRead.data.programTitle : "Program",
    },
    canRun: context.canManage,
  };
}
