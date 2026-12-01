/**
 * A player's King / Queen of the Beach standing, from the existing
 * `player.tournamentCompetition` read (the one the old tournament panel
 * used): the rotation, points so far, the current rank, and the next heat
 * with its court. Points stay with the athlete across partner rotations.
 * Pure.
 */
import type { DunaApiClient } from "../../../mobile-api";
import { clockText } from "./day-model";

export type PlayerCompetition = Awaited<
  ReturnType<DunaApiClient["player"]["tournamentCompetition"]["query"]>
>;

export interface KobView {
  readonly divisionId: string;
  readonly division: string;
  /** The rotation the points are for ("Round 2"). */
  readonly rotation: string;
  readonly complete: boolean;
  readonly mine?: {
    readonly rank: number;
    readonly points: number;
    readonly wins: number;
    readonly of: number;
  };
  readonly rows: readonly {
    readonly personId: string;
    readonly name: string;
    readonly rank: number;
    readonly wins: number;
    readonly points: number;
    readonly me: boolean;
  }[];
  /** "Heat 3, Court 2, 11:20 AM". */
  readonly nextHeat?: string;
}

export function kobViews(
  competition: PlayerCompetition | undefined,
  personId: string | undefined,
  timezone: string,
): KobView[] {
  if (!competition) return [];
  const next = competition.myNextMatch;
  return competition.divisions.flatMap((division) => {
    const standing = division.kobStandings?.at(-1);
    if (!standing) return [];
    const mine = standing.players.find(
      (player) => player.personId === personId,
    );
    const heat =
      next?.heat && division.matches.some((match) => match.id === next.id)
        ? [
            next.label,
            next.courtName,
            next.scheduledAt
              ? clockText(next.scheduledAt, timezone)
              : undefined,
          ]
            .filter(Boolean)
            .join(", ")
        : undefined;
    return [
      {
        divisionId: division.id,
        division: division.name,
        rotation: standing.name,
        complete: standing.complete,
        ...(mine
          ? {
              mine: {
                rank: mine.rank,
                points: mine.points,
                wins: mine.wins,
                of: standing.players.length,
              },
            }
          : {}),
        rows: standing.players.map((player) => ({
          personId: player.personId,
          name: player.name,
          rank: player.rank,
          wins: player.wins,
          points: player.points,
          me: player.personId === personId,
        })),
        ...(heat ? { nextHeat: heat } : {}),
      },
    ];
  });
}

/** "3rd of 12, 41 points, 5 wins". */
export function kobLine(mine: NonNullable<KobView["mine"]>): string {
  const tens = mine.rank % 100;
  const unit = mine.rank % 10;
  const suffix =
    tens >= 11 && tens <= 13
      ? "th"
      : unit === 1
        ? "st"
        : unit === 2
          ? "nd"
          : unit === 3
            ? "rd"
            : "th";
  return `${mine.rank}${suffix} of ${mine.of}, ${mine.points} point${mine.points === 1 ? "" : "s"}, ${mine.wins} win${mine.wins === 1 ? "" : "s"}`;
}
