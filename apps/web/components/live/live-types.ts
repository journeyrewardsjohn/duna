/**
 * The LIVE-API-2 answers the web draws (scorekeepers, point by point, entry
 * access, final placings, prize money), named from the router so nothing is
 * retyped by hand.
 */
import type { AppRouter } from "@duna/api";
import type { inferRouterOutputs } from "@trpc/server";

type Outputs = inferRouterOutputs<AppRouter>;
type Changed<T> = Omit<Extract<T, { changed: true }>, "changed" | "version">;

/** One match point by point, for anyone watching (`public.live.matchScoring`). */
export type LiveMatchWatch = Changed<Outputs["public"]["live"]["matchScoring"]>;
/** The score sheet of a signed-in person (`player.live.scoring.state`). */
export type LiveScoreSheet = Changed<
  Outputs["player"]["live"]["scoring"]["state"]
>;
export type LiveScoringWrite =
  Outputs["player"]["live"]["scoring"]["recordPoint"];
export type LiveEndPreview =
  Outputs["player"]["live"]["scoring"]["endMatchPreview"];
export type LiveEntryAccess = Outputs["public"]["live"]["entryAccess"];
export type LiveEntryRule = LiveEntryAccess["event"];
export type LiveFinalResults = Changed<
  Outputs["public"]["live"]["finalResults"]
>;
export type LivePrizes = Outputs["public"]["live"]["prizes"];
export type LiveDivisionPrize = LivePrizes["divisions"][number];
export type LiveScorekeeper = NonNullable<LiveScoreSheet["claim"]["heldBy"]>;
export type LiveScoringRefusal = NonNullable<
  LiveScoreSheet["claim"]["refusal"]
>;
export type LiveScorekeeperEnd = NonNullable<LiveScoreSheet["you"]["ended"]>;
export type LiveScoreEvent = LiveScoreSheet["events"][number];
