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
