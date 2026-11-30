/**
 * The signed-in player and their recent matches as every Sand Rating surface
 * reads them (M-P8). Live: the dashboard's player, or none while it loads.
 * Preview: the preview player and matches, the same ones Home and the Improve
 * hub show. Before M-P8 the Sand Rating read the dashboard only, so a
 * preview build showed a dash there and 4.62 on the hub.
 */
import type { MatchSummary, PersonSummary } from "@duna/core";
import { demoMatches, demoPlayer } from "@duna/core/demo";
import { usePlayerRuntime } from "../../../runtime";

export function useRatedPlayer(): {
  readonly player: PersonSummary | undefined;
  readonly matches: readonly MatchSummary[];
  /** Live and the dashboard has not arrived: neither a rating nor "none". */
  readonly loading: boolean;
} {
  const { dashboard, mode } = usePlayerRuntime();
  const preview = mode === "preview";
  return {
    player: dashboard?.player ?? (preview ? demoPlayer : undefined),
    matches: dashboard?.recentMatches ?? (preview ? demoMatches : []),
    loading: !preview && !dashboard,
  };
}
