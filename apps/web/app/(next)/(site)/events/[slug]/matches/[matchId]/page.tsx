import "@/components/live/live.css";
// A Duna camera's recording plays in the watch page's player.
import "@/app/(next)/(site)/watch/watch.css";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { load } from "@/components/club/load";
import { loadEventFrame, loadPublicEvent } from "@/components/live/event-frame";
import { EventSubPage } from "@/components/live/event-sub-page";
import { matchTeams, UUID_PATTERN } from "@/components/live/live-model";
import { MatchWatch } from "@/components/live/match-view";
import { KeepScoreOffer } from "@/components/live/score-offer";
import { loadScoreOffer } from "@/components/live/scoring-data";
import { getServerCaller } from "@/lib/api";

type Props = {
  readonly params: Promise<{ slug: string; matchId: string }>;
};

const loadWatch = cache(async (matchId: string) => {
  const caller = await getServerCaller();
  return load(
    () => caller.public.live.matchScoring({ matchId }),
    "web.live.match",
    {},
  );
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, matchId } = await params;
  const [event, watch] = await Promise.all([
    loadPublicEvent(slug),
    UUID_PATTERN.test(matchId)
      ? loadWatch(matchId)
      : Promise.resolve({ status: "missing" as const }),
  ]);
  // A match names its players, and the page cannot tell an adult from a
  // junior: like a player's page, it is never indexed.
  const robots = { index: false, follow: true };
  if (event.status !== "ok" || watch.status !== "ok" || !watch.value.changed) {
    return { title: "Match not found", robots };
  }
  const { match } = watch.value;
  return {
    title: `${matchTeams(match)}: ${event.value.title}`,
    description: `${match.divisionName}, ${match.label} at ${event.value.title}, point by point.`,
    robots,
  };
}

/**
 * One match of an event, point by point
 * (`/events/[slug]/matches/[matchId]`).
 */
export default async function EventMatchPage({ params }: Props) {
  const { slug, matchId } = await params;
  if (!UUID_PATTERN.test(matchId)) notFound();
  const [frame, watch] = await Promise.all([
    loadEventFrame(slug),
    loadWatch(matchId),
  ]);
  if (watch.status === "missing") notFound();
  if (watch.status !== "ok" || !watch.value.changed) {
    throw new Error(`Match ${matchId} did not load`);
  }
  // The poll's own fields ride along; the view reads the match only.
  const initial = watch.value;
  const version = initial.version;
  const snapshot =
    frame.live.status === "ok" ? frame.live.value.snapshot : null;
  // The match must belong to this event's public draw.
  if (
    !snapshot?.divisions.some((division) =>
      division.matches.some((match) => match.id === matchId),
    )
  ) {
    notFound();
  }
  const [offer, streamOptions] = frame.viewer.signedIn
    ? await Promise.all([
        loadScoreOffer(slug, matchId),
        // STREAMS: may this person add a stream, and which are theirs.
        getServerCaller()
          .then((caller) => caller.player.live.streams.options({ matchId }))
          .catch(() => undefined),
      ])
    : [undefined, undefined];
  return (
    <EventSubPage
      frame={frame}
      section="schedule"
      title={matchTeams(initial.match)}
    >
      {() => (
        <MatchWatch
          initial={initial}
          signedIn={frame.viewer.signedIn}
          slug={slug}
          streamOptions={streamOptions}
          timeZone={snapshot.event.timezone}
          version={version}
        >
          <KeepScoreOffer offer={offer} />
        </MatchWatch>
      )}
    </EventSubPage>
  );
}
