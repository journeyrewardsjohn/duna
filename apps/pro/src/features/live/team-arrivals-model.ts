/** The words of team arrivals on Courts. Pure. */
import type { EventDeskArrivals } from "@duna/api";

export type TeamDivision = EventDeskArrivals["divisions"][number];
type Division = TeamDivision;
type Team = Division["teams"][number];

/** "5 here · 2 on the way · 1 not yet". */
export function divisionLine(division: Division): string {
  const total = division.teams.length;
  if (total === 0) return "No teams entered yet";
  if (division.here === total) {
    return `All ${total} ${total === 1 ? "team" : "teams"} here`;
  }
  return [
    `${division.here} here`,
    ...(division.onTheWay > 0 ? [`${division.onTheWay} on the way`] : []),
    ...(division.notYet > 0 ? [`${division.notYet} not yet`] : []),
  ].join(" · ");
}

export function teamLine(team: Team): string {
  if (team.state === "here") return "Here";
  const partly =
    team.checkedIn > 0 ? `${team.checkedIn} of ${team.size} checked in` : null;
  if (team.state === "on-the-way") {
    return (
      [partly, team.etaMinutes ? `about ${team.etaMinutes} min` : null]
        .filter(Boolean)
        .join(" · ") || "On the way"
    );
  }
  return "Not yet";
}

/** The most teams one message may name (`operator.live.messageEntrants`). */
export const MESSAGE_TEAMS_MAX = 64;

export interface MissingTeamsMessage {
  /** The server's draft, naming the missing teams. */
  readonly text: string;
  /**
   * The teams not checked in: the Send review reaches their players alone.
   * Absent when more are missing than one message may name; the draft then
   * goes to the whole division, and the confirmation says so.
   */
  readonly teamIds?: readonly string[];
  /** "Message 3 teams about check-in". */
  readonly label: string;
  /** "Draft a check-in message for 3 teams in Women's Open?" */
  readonly title: string;
  /** "3 teams not checked in: Team 3, Team 4, Team 5". */
  readonly to: string;
}

const teamsWord = (count: number) =>
  count === 1 ? "1 team" : `${count} teams`;

/**
 * The check-in message for a division: to the teams still missing only
 * (LIVE-FINISH), saying how many. Null when the server drafted nothing or
 * nobody is missing.
 */
export function missingTeamsMessage(
  division: Division,
): MissingTeamsMessage | null {
  if (!division.missingMessage) return null;
  const missing = division.teams.filter((team) => team.state !== "here");
  if (missing.length === 0) return null;
  if (missing.length > MESSAGE_TEAMS_MAX)
    return {
      text: division.missingMessage,
      label: `Message ${division.name} about check-in`,
      title: `Draft a check-in message for ${division.name}?`,
      to: `Everyone entered in ${division.name} (${teamsWord(missing.length)} are not checked in, more than one message can name)`,
    };
  const names = missing.slice(0, 6).map((team) => team.name);
  const rest = missing.length - names.length;
  return {
    text: division.missingMessage,
    teamIds: missing.map((team) => team.id),
    label: `Message ${teamsWord(missing.length)} about check-in`,
    title: `Draft a check-in message for ${teamsWord(missing.length)} in ${division.name}?`,
    to: `${teamsWord(missing.length)} not checked in: ${names.join(", ")}${rest > 0 ? ` and ${rest} more` : ""}`,
  };
}
