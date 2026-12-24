import { hqHref } from "@duna/core/hq-routes";
import type { Metadata } from "next";
import { TeamImport } from "@/components/club-teams/team-import";
import {
  clubTeamsContext,
  openTeamImport,
} from "@/components/club-teams/teams-data";
import {
  TrainingBlockState,
  TrainingScreen,
} from "@/components/training/training-screen";

export const metadata: Metadata = { title: "Import rosters" };

/** Files, photos or the club's website become teams, once checked. */
export default async function ClubTeamsImportPage() {
  const context = await clubTeamsContext();
  const loaded = context.canWrite
    ? await openTeamImport()
    : ({ state: "denied" } as const);
  return (
    <TrainingScreen
      askLabel="Import rosters"
      askStarters={[]}
      back={{ href: hqHref("clubTeams"), label: "Teams" }}
      crumb="Import rosters"
      description="Send what you have. Nothing is saved to your club until you say so."
      parentHref={hqHref("clubTeams")}
      tab="teams"
      title="Import rosters"
    >
      {loaded.state === "ok" ? (
        <TeamImport initial={loaded.data} now={context.now} />
      ) : (
        <TrainingBlockState
          loaded={loaded}
          organization={context.organization}
          what="the roster import"
        />
      )}
    </TrainingScreen>
  );
}
