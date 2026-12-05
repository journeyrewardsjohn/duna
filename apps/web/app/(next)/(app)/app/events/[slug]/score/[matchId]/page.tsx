import "@/components/player/player.css";
import "@/components/live/live.css";
import "@/components/live/score-sheet.css";

import { EmptyState } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { AppLink } from "@/components/app-shell/navigation";
import { load } from "@/components/club/load";
import { UUID_PATTERN } from "@/components/live/live-model";
import { ScoreSheet } from "@/components/live/score-sheet";
import { MomentsLayer } from "@/components/player/moments/moments-layer";
import { pendingMomentsFor } from "@/components/player/moments/pending";
import { ReadFailed } from "@/components/player/states";
import { getServerCaller } from "@/lib/api";

export const metadata: Metadata = { title: "Keep score" };

/**
 * The score sheet of one event match (`/app/events/[slug]/score/[matchId]`),
 * on `player.live.scoring.*`. The server says whether this person may keep
 * score, who holds the match, and why not.
 */
export default async function ScoreSheetPage({
  params,
}: {
  readonly params: Promise<{ slug: string; matchId: string }>;
}) {
  const { slug, matchId } = await params;
  const day = `/app/events/${slug}`;
  const missing = (
    <div className="pp">
      <h1 className="td-display pp-title">Keep score</h1>
      <EmptyState
        actions={<AppLink href={day}>Back to my day</AppLink>}
        description="It may have been replayed or removed from the draw. Your day lists your matches."
        icon="score"
        title="We couldn't find this match"
      />
    </div>
  );
  if (!UUID_PATTERN.test(matchId)) return missing;
  const caller = await getServerCaller();
  const [sheet, place, moments] = await Promise.all([
    load(
      () => caller.player.live.scoring.state({ matchId }),
      "web.live.score_sheet",
      { slug },
    ),
    caller.public.live.matchEvent({ matchId }).catch(() => undefined),
    // The win or the loss, once, after the result is confirmed.
    pendingMomentsFor({ type: "match", id: matchId }),
  ]);
  if (sheet.status === "error") {
    return (
      <div className="pp">
        <h1 className="td-display pp-title">Keep score</h1>
        <ReadFailed
          busy={false}
          reference={sheet.reference}
          what="The score sheet"
        />
      </div>
    );
  }
  if (sheet.status === "missing" || !sheet.value.changed) return missing;
  // The address names the event the match is played in.
  if (place && place.slug !== slug) return missing;
  const initial = sheet.value;
  const version = initial.version;
  return (
    <div className="pp live-app">
      <ScoreSheet
        backHref={day}
        initial={initial}
        slug={slug}
        version={version}
      />
      <MomentsLayer here moments={moments} />
    </div>
  );
}
