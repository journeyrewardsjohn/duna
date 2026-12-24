import { hqHref } from "@duna/core/hq-routes";
import { ObjectHeader, OfflineBanner } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  disciplineWords,
  divisionWords,
  kindWords,
} from "@/components/club-teams/team-model";
import { TeamActions, TeamPage } from "@/components/club-teams/team-page";
import {
  clubTeamsContext,
  loadClubTeam,
  loadClubTeams,
  loadTeamInvitations,
} from "@/components/club-teams/teams-data";
import { renderLink } from "@/components/money/money-link";
import { ShellPage } from "@/components/shell/shell-context";
import {
  deniedScreen,
  TrainingBlockState,
} from "@/components/training/training-screen";

export const metadata: Metadata = { title: "Team" };

const TEAM_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default async function ClubTeamPage({
  params,
}: {
  readonly params: Promise<{ teamId: string }>;
}) {
  const { teamId } = await params;
  if (!TEAM_ID.test(teamId)) notFound();
  const context = await clubTeamsContext();
  if (context.session.access !== "operator") return null; // the shell says why
  if (!context.canRead) return deniedScreen(context, "Teams", "Teams");
  const [loaded, list, invitations] = await Promise.all([
    loadClubTeam(teamId),
    loadClubTeams(),
    context.canWrite ? loadTeamInvitations(teamId) : undefined,
  ]);
  if (loaded.state === "not-found") notFound();
  if (loaded.state !== "ok") {
    return (
      <div className="tr">
        <TrainingBlockState
          loaded={loaded}
          organization={context.organization}
          what="this team"
        />
      </div>
    );
  }
  const { team } = loaded.data;
  const teams = list.state === "ok" ? list.data : undefined;
  const division = divisionWords(team);
  return (
    <div className="tr">
      <ShellPage
        askLabel={`${team.name} (team)`}
        askStarters={["Who isn't on Duna yet?", "Who graduates this year?"]}
        crumb={team.name}
        parentHref={hqHref("clubTeams")}
      />
      <ObjectHeader
        actions={
          context.canWrite ? (
            <TeamActions
              detail={loaded.data}
              programs={teams?.programs ?? []}
            />
          ) : undefined
        }
        back={{ href: hqHref("clubTeams"), label: "Teams" }}
        facts={[
          { label: "Kind", value: kindWords[team.kind] },
          ...(division ? [{ label: "Division", value: division }] : []),
          { label: "Plays", value: disciplineWords[team.discipline] },
          { label: "Players", value: String(team.players), numeric: true },
          ...(team.program
            ? [{ label: "Program", value: team.program.name }]
            : []),
        ]}
        renderLink={renderLink}
        status={
          team.status === "archived"
            ? { label: "Archived", tone: "neutral" }
            : undefined
        }
        title={team.name}
      />
      <OfflineBanner writes="refused" />
      <TeamPage
        canWrite={context.canWrite}
        detail={loaded.data}
        invitations={invitations?.state === "ok" ? invitations.data : undefined}
        otherTeams={(teams?.teams ?? [])
          .filter((other) => other.id !== team.id && other.status === "active")
          .map(({ id, name }) => ({ id, name }))}
      />
    </div>
  );
}
