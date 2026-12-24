/** The words and shapes the club's teams are shown in. Pure. */
import type { ClubTeamsMember, ClubTeamsTeam } from "@duna/api";

export const kindWords: Record<ClubTeamsTeam["kind"], string> = {
  junior: "Juniors",
  adult: "Adults",
  school: "School",
  college: "College",
  professional: "Professional",
};
export const genderWords: Record<
  NonNullable<ClubTeamsTeam["gender"]>,
  string
> = {
  girls: "Girls",
  boys: "Boys",
  women: "Women",
  men: "Men",
  coed: "Coed",
};
export const disciplineWords: Record<ClubTeamsTeam["discipline"], string> = {
  indoor: "Indoor",
  "beach-2s": "Beach 2s",
  "beach-4s": "Beach 4s",
  "beach-6s": "Beach 6s",
  grass: "Grass",
};
export const endReasonWords: Record<
  NonNullable<ClubTeamsMember["endReason"]>,
  string
> = {
  "season-over": "The season ended",
  "moved-team": "Moved to another team",
  "left-club": "Left the club",
  graduated: "Graduated",
  "added-by-mistake": "Added by mistake",
};

export const plural = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`;

/** "15U Girls", "Women", or nothing when the club never said. */
export const divisionWords = (
  team: Pick<ClubTeamsTeam, "ageLimit" | "gender">,
): string | undefined =>
  [
    team.ageLimit ? `${team.ageLimit}U` : undefined,
    team.gender ? genderWords[team.gender] : undefined,
  ]
    .filter(Boolean)
    .join(" ") || undefined;

/** "15U Girls · Indoor · Elite". */
export const teamLine = (team: ClubTeamsTeam): string =>
  [
    divisionWords(team) ?? kindWords[team.kind],
    disciplineWords[team.discipline],
    team.level,
  ]
    .filter(Boolean)
    .join(" · ");

export type TeamFilter = "current" | "archived" | ClubTeamsTeam["kind"];

export function matchesTeam(
  team: ClubTeamsTeam,
  filter: TeamFilter,
  query: string,
): boolean {
  const words = query.trim().toLowerCase();
  if (
    words &&
    ![team.name, team.program?.name, team.externalCode, ...team.coaches].some(
      (value) => value?.toLowerCase().includes(words),
    )
  ) {
    return false;
  }
  if (filter === "archived") return team.status === "archived";
  if (team.status !== "active") return false;
  return filter === "current" || team.kind === filter;
}

/** "Aug 2026 to Dec 2026" for a spell on a team, in calendar months. */
export function spellWords(startedOn: string, endedOn?: string): string {
  const month = (day: string) =>
    new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  const from = month(startedOn);
  if (!endedOn) return `Since ${from}`;
  const to = month(endedOn);
  return from === to ? from : `${from} to ${to}`;
}
