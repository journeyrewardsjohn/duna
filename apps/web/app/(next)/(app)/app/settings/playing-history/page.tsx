import "@/components/player/player.css";

import type { Metadata } from "next";
import { getServerCaller } from "@/lib/api";
import { FindPlayingHistory } from "@/components/player/onboarding/find-playing-history";
import { ReadFailed } from "@/components/player/states";

export const metadata: Metadata = { title: "Find my playing history" };

/**
 * Settings → Find my playing history (`/app/settings/playing-history`):
 * the onboarding's "Is this your playing history?" for a player who skipped
 * it or wants to look again. Uses the answers already saved to rank the
 * cards; "That's me" sends one reviewed claim and links nothing.
 */
export default async function PlayingHistoryPage() {
  const caller = await getServerCaller();
  const loaded = await caller.player.ratingOnboarding
    .state()
    .then(async (state) => {
      const me = state.subjects.find((subject) => subject.self);
      if (!me) return { ok: false as const };
      const found = me.isMinor
        ? { candidates: [] }
        : await caller.player.ratingOnboarding.playingHistory({
            level: me.level,
            yearsPlaying: me.yearsPlaying,
            tourIds: me.proTours.map((tour) => tour.tourId),
            collegeName: me.collegeName,
          });
      return { ok: true as const, me, candidates: found.candidates };
    })
    .catch(() => ({ ok: false as const }));
  if (!loaded.ok) {
    return (
      <div className="pp pp--narrow">
        <ReadFailed
          busy={false}
          reference="playing-history"
          what="Your playing history"
        />
      </div>
    );
  }
  return (
    <div className="pp pp--narrow">
      <FindPlayingHistory candidates={loaded.candidates} subject={loaded.me} />
    </div>
  );
}
