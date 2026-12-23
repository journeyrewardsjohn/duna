/**
 * The team board, the pure part (docs/product/team-board.md): the teams of a
 * division with their players, what a move or a swap makes of them, and who
 * can go where. The API decides for real; this only keeps the screen honest
 * while it answers.
 */
import type { OperatorDivisionDetail } from "@duna/api";

export interface BoardPlayer {
  /** Absent for a place still held by an unanswered invitation. */
  readonly id?: string;
  readonly name: string;
  readonly avatarUrl?: string;
  readonly position?: string;
  readonly captain: boolean;
  /** Absent for roles without paid state. */
  readonly paid?: boolean;
  readonly invited: boolean;
}

export interface BoardTeam {
  readonly id: string;
  readonly name: string;
  readonly seed?: number;
  readonly waitlisted: boolean;
  readonly expected: number;
  readonly limit: number;
  readonly players: readonly BoardPlayer[];
  /** Why its players can't change here, in words. */
  readonly closed?: string;
}

/** Doubles teams are exactly two; bigger formats carry up to six. */
export const boardLimit = (teamSize: number) => (teamSize <= 2 ? teamSize : 6);

export function boardTeams(
  detail: Pick<OperatorDivisionDetail, "division" | "teams" | "matches">,
): BoardTeam[] {
  const played = new Set(
    detail.matches
      .filter((match) => !["scheduled", "cancelled"].includes(match.status))
      .flatMap((match) => [match.teamAName, match.teamBName])
      .filter((name): name is string => Boolean(name)),
  );
  return detail.teams
    .filter(
      (team) =>
        team.selectionStatus !== "withdrawn" &&
        team.status !== "cancelled" &&
        team.status !== "expired",
    )
    .map((team) => ({
      id: team.id,
      name: team.name,
      ...(team.seed && team.selectionStatus === "confirmed"
        ? { seed: team.seed }
        : {}),
      waitlisted: team.selectionStatus === "waitlisted",
      expected: team.expectedTeamSize,
      limit: boardLimit(team.expectedTeamSize),
      players: team.roster.map((player) => ({
        ...(player.personId ? { id: player.personId } : {}),
        name: player.displayName,
        ...(player.avatarUrl ? { avatarUrl: player.avatarUrl } : {}),
        ...(player.position ? { position: player.position } : {}),
        captain: player.status === "captain",
        ...(player.paid === undefined ? {} : { paid: player.paid }),
        invited: player.status === "invited" || !player.personId,
      })),
      ...(played.has(team.name)
        ? { closed: "Has played, so its players stay" }
        : team.registrationStatus === "pending"
          ? { closed: "Its captain hasn't finished paying" }
          : {}),
    }));
}

/** "5 players", "3 players, 1 short". */
export function countWords(team: BoardTeam): string {
  const count = team.players.length;
  const words = `${count} ${count === 1 ? "player" : "players"}`;
  return count < team.expected
    ? `${words}, ${team.expected - count} short`
    : words;
}

/** What stands under a player's name. */
export function playerWords(player: BoardPlayer): string {
  return [
    player.position,
    player.captain ? "Captain" : undefined,
    player.invited ? "Invited" : undefined,
    player.paid === false ? "Not paid" : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
}

export interface BoardMove {
  readonly personId: string;
  readonly fromId: string;
  readonly toId: string;
  readonly swapWithId?: string;
}

export interface MoveCheck {
  /** Said in place of moving. */
  readonly refusal?: string;
  /** The team is full: someone has to change places. */
  readonly needsSwap?: boolean;
}

/** Whether a move can be asked for at all. */
export function checkMove(
  teams: readonly BoardTeam[],
  move: BoardMove,
): MoveCheck {
  const from = teams.find((team) => team.id === move.fromId);
  const to = teams.find((team) => team.id === move.toId);
  const player = from?.players.find((entry) => entry.id === move.personId);
  if (!from || !to || !player || from === to) {
    return { refusal: "Choose another team." };
  }
  const closed = [from, to].find((team) => team.closed);
  if (closed) return { refusal: `${closed.name}: ${closed.closed}.` };
  if (player.invited) {
    return { refusal: `${player.name} hasn't accepted the invitation yet.` };
  }
  if (move.swapWithId) return {};
  if (to.players.length >= to.limit) return { needsSwap: true };
  if (from.players.length === 1) return { needsSwap: true };
  return {};
}

const withCaptain = (
  players: readonly BoardPlayer[],
  captainId?: string,
): BoardPlayer[] => {
  if (!players.length) return [];
  const id =
    captainId && players.some((player) => player.id === captainId)
      ? captainId
      : (
          players.find((player) => player.captain) ??
          players.find((player) => player.id && !player.invited)
        )?.id;
  return players
    .map((player) => ({ ...player, captain: player.id === id }))
    .sort((a, b) => Number(b.captain) - Number(a.captain));
};

/** The teams once the move is made, as the screen shows them meanwhile. */
export function applyMove(
  teams: readonly BoardTeam[],
  move: BoardMove,
  captains: { readonly from?: string; readonly to?: string } = {},
): BoardTeam[] {
  const from = teams.find((team) => team.id === move.fromId);
  const to = teams.find((team) => team.id === move.toId);
  const player = from?.players.find((entry) => entry.id === move.personId);
  const other = move.swapWithId
    ? to?.players.find((entry) => entry.id === move.swapWithId)
    : undefined;
  if (!from || !to || !player || (move.swapWithId && !other)) return [...teams];
  const joining = (entry: BoardPlayer): BoardPlayer => ({
    ...entry,
    captain: false,
  });
  return teams.map((team) => {
    if (team === from) {
      return {
        ...team,
        players: withCaptain(
          [
            ...team.players.filter((entry) => entry !== player),
            ...(other ? [joining(other)] : []),
          ],
          captains.from,
        ),
      };
    }
    if (team === to) {
      return {
        ...team,
        players: withCaptain(
          [...team.players.filter((entry) => entry !== other), joining(player)],
          captains.to,
        ),
      };
    }
    return team;
  });
}

export const captainOf = (team: BoardTeam | undefined) =>
  team?.players.find((player) => player.captain)?.id;
