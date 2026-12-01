/**
 * Duna Live: the bracket that follows pool play. Pure. Used when a pool draw
 * is generated and, for a draw made before this existed, the first time the
 * division is resolved.
 */
import {
  generatePoolPlayoff,
  type PlayoffFormat,
  type PlayoffMatch,
} from "@duna/league-engine";
import { advancePerPoolOf } from "./load";

/** The bracket format a division plays after its pools (HQ's default: true double elimination). */
export function playoffFormatOf(
  settings: Record<string, unknown>,
): PlayoffFormat | undefined {
  switch (settings.tournamentFormat) {
    case "kob-qob":
      return undefined;
    case "single-elimination":
      return "single-elimination";
    case "double-elimination-crossover":
      return "double-elimination-crossover";
    default:
      return "double-elimination-true-reset";
  }
}

/** The playoff matches for a pool draw, or none when the division has no bracket after pools. */
export function playoffMatchesFor(input: {
  readonly bracketId: string;
  readonly poolKeys: readonly string[];
  readonly settings: Record<string, unknown>;
}): readonly PlayoffMatch[] {
  const format = playoffFormatOf(input.settings);
  const advancePerPool = advancePerPoolOf(input.settings);
  if (!format || advancePerPool < 1) return [];
  return generatePoolPlayoff({
    id: input.bracketId,
    poolKeys: [...input.poolKeys].sort(),
    advancePerPool,
    format,
  }).matches;
}

/** The `format` JSON a match row stores for a draw match (as the draw does). */
export function matchRowFormat(match: PlayoffMatch): Record<string, unknown> {
  return {
    logicalId: match.id,
    bracket: match.bracket,
    round: match.round,
    position: match.position,
    sideA: match.sideA,
    sideB: match.sideB,
    ifNecessary: match.ifNecessary,
    label: match.label,
    ...(match.metadata ?? {}),
  };
}
