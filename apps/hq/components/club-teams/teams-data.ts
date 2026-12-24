import { cache } from "react";
import { getServerCaller } from "@/lib/api";
import { hasScope } from "../shell/hq-session";
import { settle, trainingContext } from "../training/training-data";

/** The club's teams' reads: each one data, or an honest reason there is none. */
export const clubTeamsContext = cache(async () => {
  const context = await trainingContext();
  return {
    ...context,
    canRead: hasScope(context.session, "members:read"),
    canWrite: hasScope(context.session, "members:write"),
  };
});

const teams = async () => (await getServerCaller()).operator.clubTeams;

export const loadClubTeams = cache(async () =>
  settle(async () => (await teams()).list(), "club-teams"),
);
export const loadClubTeam = cache(async (teamId: string) =>
  settle(async () => (await teams()).get({ teamId }), "club-team"),
);
export const loadTeamInvitations = (teamId: string) =>
  settle(
    async () => (await teams()).invitations.list({ clubTeamId: teamId }),
    "club-team-invitations",
  );
export const openTeamImport = () =>
  settle(async () => (await teams()).rosters.open(), "club-roster-import");
