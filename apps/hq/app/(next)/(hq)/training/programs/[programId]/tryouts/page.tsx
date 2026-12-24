import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  loadAttendees,
  loadTryoutChoices,
  loadTryouts,
  programForTab,
} from "@/components/training/teams-data";
import { trainingContext } from "@/components/training/training-data";
import {
  deniedScreen,
  ProgramScreen,
  TrainingBlockState,
} from "@/components/training/training-screen";
import { TryoutsBoard } from "@/components/training/tryouts-board";

export const metadata: Metadata = { title: "Program tryouts" };

/**
 * A program › Tryouts (TEAMS-HQ): the program's tryout sessions (create,
 * edit, open or close sign-up, cancel) and, for the chosen one (`?tryout=`,
 * else the latest that has started, else the next), its list with
 * attendance, coach score and a private note, and "Add a player".
 */
export default async function ProgramTryoutsPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ programId: string }>;
  readonly searchParams: Promise<{ tryout?: string }>;
}) {
  const [{ programId }, { tryout: chosen }] = await Promise.all([
    params,
    searchParams,
  ]);
  const context = await trainingContext();
  if (context.session.access !== "operator") return null; // the shell says why
  if (!context.canRead) return deniedScreen(context, "Training");
  const tryouts = await loadTryouts(programId);
  const { program, full } = await programForTab(programId, tryouts);
  if (tryouts.state === "not-found" && !full) notFound();

  const starters = [
    `Who came to the ${program.title} tryout but has no score yet?`,
    "Draft a reminder for Saturday's tryout",
  ];
  if (tryouts.state !== "ok") {
    return (
      <ProgramScreen askStarters={starters} program={program} tab="tryouts">
        <TrainingBlockState
          loaded={tryouts}
          organization={context.organization}
          what="the tryouts"
        />
      </ProgramScreen>
    );
  }

  const items = [...tryouts.data.items].sort((a, b) =>
    a.startsAt.localeCompare(b.startsAt),
  );
  const started = items.filter((item) => item.startsAt <= context.now);
  const selected =
    items.find((item) => item.id === chosen) ??
    started.at(-1) ??
    items.find((item) => item.status === "scheduled") ??
    items[0];
  const [attendees, choices] = await Promise.all([
    selected ? loadAttendees(selected.id) : Promise.resolve(undefined),
    loadTryoutChoices(),
  ]);

  return (
    <ProgramScreen askStarters={starters} program={program} tab="tryouts">
      <TryoutsBoard
        {...(attendees?.state === "ok"
          ? { attendees: attendees.data.items }
          : attendees
            ? {
                attendeesState: (
                  <TrainingBlockState
                    loaded={attendees}
                    organization={context.organization}
                    what="the sign-ups"
                  />
                ),
              }
            : {})}
        choices={choices}
        programId={programId}
        programTitle={tryouts.data.programTitle}
        timezone={tryouts.data.timezone}
        tryouts={items}
        {...(selected ? { selectedId: selected.id } : {})}
      />
    </ProgramScreen>
  );
}
