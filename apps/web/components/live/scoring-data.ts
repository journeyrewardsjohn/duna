import "server-only";

import { getServerCaller } from "@/lib/api";
import { refusalWords } from "./live-model";
import type { LiveScoreSheet } from "./live-types";

/** What the page may offer a signed-in person on a match. */
export type ScoreOffer =
  | { readonly kind: "keep" | "continue"; readonly href: string }
  | { readonly kind: "refused"; readonly words: string };

export const scoreSheetHref = (slug: string, matchId: string) =>
  `/app/events/${slug}/score/${matchId}`;

/**
 * May this signed-in person keep score of the match (`player.live.scoring
 * .state`)? Only the server decides: "Keep score" when it says they may
 * claim, "Continue scoring" when they already hold it, the reason in plain
 * words when someone else does or the club's rule refuses them. Nothing for
 * a match that cannot be scored (not started, decided) or a failed read.
 */
export async function loadScoreOffer(
  slug: string,
  matchId: string,
): Promise<ScoreOffer | undefined> {
  const caller = await getServerCaller();
  const state = await caller.player.live.scoring
    .state({ matchId })
    .catch(() => undefined);
  if (!state?.changed) return undefined;
  return scoreOffer(slug, state);
}

export function scoreOffer(
  slug: string,
  state: Pick<LiveScoreSheet, "match" | "you" | "claim">,
): ScoreOffer | undefined {
  const href = scoreSheetHref(slug, state.match.id);
  if (state.you.scorekeeper) return { kind: "continue", href };
  if (state.claim.allowed) return { kind: "keep", href };
  if (
    state.claim.refusal === "match_not_playable" ||
    state.claim.refusal === "event_finished"
  ) {
    return undefined;
  }
  const words = refusalWords(state.claim);
  return words ? { kind: "refused", words } : undefined;
}
