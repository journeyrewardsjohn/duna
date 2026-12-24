import type { Metadata } from "next";
import {
  TeamList,
  TeamListActions,
  TeamsFirstUse,
} from "@/components/club-teams/team-list";
import { plural } from "@/components/club-teams/team-model";
import {
  clubTeamsContext,
  loadClubTeams,
} from "@/components/club-teams/teams-data";
import {
  TrainingBlockState,
  TrainingScreen,
} from "@/components/training/training-screen";

export const metadata: Metadata = { title: "Teams" };

/** Training › Teams: every team of the club; a program is optional. */
export default async function ClubTeamsPage() {
  const [context, loaded] = await Promise.all([
    clubTeamsContext(),
    loadClubTeams(),
  ]);
  const teams = loaded.state === "ok" ? loaded.data.teams : [];
  const current = teams.filter((team) => team.status === "active");
  const players = current.reduce((sum, team) => sum + team.players, 0);
  return (
    <TrainingScreen
      actions={
        loaded.state === "ok" && context.canWrite ? (
          <TeamListActions
            empty={!teams.length}
            programs={loaded.data.programs}
          />
        ) : undefined
      }
      askLabel="Teams"
      askStarters={[
        "Which players aren't on Duna yet?",
        "Who graduates this year?",
        "Which teams have no coach?",
      ]}
      description={
        current.length
          ? `${plural(current.length, "team")}, ${plural(players, "player")}`
          : `The teams of ${context.organization}`
      }
      tab="teams"
      title="Teams"
    >
      {loaded.state !== "ok" ? (
        <TrainingBlockState
          loaded={loaded}
          organization={context.organization}
          what="the teams"
        />
      ) : teams.length ? (
        <TeamList teams={teams} />
      ) : (
        <TeamsFirstUse canWrite={context.canWrite} />
      )}
    </TrainingScreen>
  );
}
