import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TeamBuilder } from "@/components/training/team-builder";
import {
  loadTeamChanges,
  loadTeamDraft,
  programForTab,
} from "@/components/training/teams-data";
import {
  loadCoaches,
  loadPrograms,
  trainingContext,
} from "@/components/training/training-data";
import {
  deniedScreen,
  ProgramScreen,
  TrainingBlockState,
} from "@/components/training/training-screen";

export const metadata: Metadata = { title: "Program teams" };

/**
 * A program › Teams (TEAMS-HQ): the team builder. The draft only staff who
 * can manage the program see, saved as they go; "Preview the reveal";
 * "Publish…" (now or at a set time) behind the strong confirmation; the
 * frozen scheduled state; and, once published, the same builder with each
 * change confirmed and the Changes history.
 */
export default async function ProgramTeamsPage({
  params,
}: {
  readonly params: Promise<{ programId: string }>;
}) {
  const { programId } = await params;
  const context = await trainingContext();
  if (context.session.access !== "operator") return null; // the shell says why
  if (!context.canRead) return deniedScreen(context, "Training");
  const draft = await loadTeamDraft(programId);
  const { program, full } = await programForTab(programId, draft);
  if (draft.state === "not-found" && !full) notFound();

  const starters = [
    `Which ${program.title} teams have no head coach yet?`,
    "Who came to the tryout and is not on a team?",
  ];
  if (draft.state !== "ok") {
    return (
      <ProgramScreen askStarters={starters} program={program} tab="teams">
        <TrainingBlockState
          loaded={draft}
          organization={context.organization}
          what="the teams"
        />
      </ProgramScreen>
    );
  }

  const [changes, coaches, programs] = await Promise.all([
    draft.data.status === "published"
      ? loadTeamChanges(programId)
      : Promise.resolve(undefined),
    loadCoaches(),
    loadPrograms(),
  ]);
  const nextPrograms =
    programs.state === "ok"
      ? programs.data.items
          .filter(
            (item) =>
              item.id !== programId &&
              item.status !== "cancelled" &&
              item.status !== "archived" &&
              item.status !== "completed",
          )
          .map((item) => ({ id: item.id, title: item.title }))
      : [];

  return (
    <ProgramScreen askStarters={starters} program={program} tab="teams">
      <TeamBuilder
        coaches={coaches.map((coach) => ({
          personId: coach.personId,
          displayName: coach.displayName,
          ...(coach.avatarUrl ? { avatarUrl: coach.avatarUrl } : {}),
        }))}
        initial={draft.data}
        nextPrograms={nextPrograms}
        {...(changes?.state === "ok"
          ? { changes: changes.data.items }
          : changes
            ? { changesFailed: true }
            : {})}
      />
    </ProgramScreen>
  );
}
