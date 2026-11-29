/**
 * A division's controls, the pure part (H-EVENTS-2): the formats its draw
 * can be made in, the pools with the team ids a swap needs, and who moves
 * in from the waitlist when the field grows.
 */
import type { OperatorDivisionDetail } from "@duna/api";
import type { DivisionView, TeamView } from "./events-model";

export const DRAW_FORMATS = [
  "pool-play",
  "round-robin",
  "single-elimination",
  "double-elimination-true-reset",
  "double-elimination-modified",
  "double-elimination-crossover",
  "kob-individual-rotation",
  "kob-team-progressive",
] as const;
export type DrawFormat = (typeof DRAW_FORMATS)[number];

export const DRAW_WORDS: Readonly<Record<DrawFormat, string>> = {
  "pool-play": "Pools, then a bracket",
  "round-robin": "Round robin (league)",
  "single-elimination": "Single elimination",
  "double-elimination-true-reset": "True double elimination",
  "double-elimination-modified": "Modified double elimination",
  "double-elimination-crossover": "Crossover double elimination",
  "kob-individual-rotation": "KOB / QOB, rotating partners",
  "kob-team-progressive": "KOB / QOB, team survival",
};

/** The formats a division can be drawn in, most likely first. */
export function drawFormatsFor(
  detail: Pick<OperatorDivisionDetail, "division" | "session">,
): DrawFormat[] {
  const kob = detail.division.kobConfig;
  if (kob) {
    return [
      kob.entryMode === "individual"
        ? "kob-individual-rotation"
        : "kob-team-progressive",
    ];
  }
  const preferred: DrawFormat = detail.division.poolPlay?.enabled
    ? "pool-play"
    : detail.session.kind === "league"
      ? "round-robin"
      : detail.division.tournamentFormat === "double-elimination-true"
        ? "double-elimination-true-reset"
        : detail.division.tournamentFormat === "double-elimination-crossover"
          ? "double-elimination-crossover"
          : "single-elimination";
  return [
    preferred,
    ...(
      [
        "pool-play",
        "round-robin",
        "single-elimination",
        "double-elimination-true-reset",
        "double-elimination-modified",
        "double-elimination-crossover",
      ] as const
    ).filter((format) => format !== preferred),
  ];
}

export interface PoolTeam {
  readonly id: string;
  readonly name: string;
  readonly seed?: number;
}

/** The draw's pools with the team ids a swap needs. */
export function poolsOf(
  detail: Pick<OperatorDivisionDetail, "bracket">,
): { readonly key: string; readonly teams: readonly PoolTeam[] }[] {
  const structure = (detail.bracket?.structure ?? {}) as {
    readonly teams?: readonly PoolTeam[];
    readonly pools?: Readonly<Record<string, readonly string[]>>;
  };
  const byId = new Map((structure.teams ?? []).map((team) => [team.id, team]));
  return Object.entries(structure.pools ?? {}).map(([key, ids]) => ({
    key,
    teams: ids.map((id) => byId.get(id) ?? { id, name: "Team to be decided" }),
  }));
}

/** The teams that move in when the field grows: fully paid, in waitlist order. */
export function promotedBy(
  division: Pick<DivisionView, "teams" | "confirmed">,
  maximumTeams: number,
): TeamView[] {
  const open = Math.max(0, maximumTeams - division.confirmed);
  return division.teams
    .filter(
      (team) => team.selection === "waitlisted" && team.fullyPaid !== false,
    )
    .slice(0, open);
}
