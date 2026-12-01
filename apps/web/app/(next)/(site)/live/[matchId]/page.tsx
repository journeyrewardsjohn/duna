import "@/components/public/public.css";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { CommunityThread } from "@/components/public/community-thread";
import { LiveScore } from "@/components/public/live-score";
import { getServerCaller } from "@/lib/api";

export const metadata: Metadata = { title: "Live match" };

/**
 * A live match outside an event (`/live/[matchId]`): a pickup or a
 * self-scored match. A tournament match lives on its event's live pages,
 * so this address sends the visitor there. The server publishes a match
 * here only when every player is a public adult.
 */
export default async function PublicLiveMatchPage({
  params,
}: {
  readonly params: Promise<{ matchId: string }>;
}) {
  const { matchId } = await params;
  const caller = await getServerCaller();
  const place = await caller.public.live
    .matchEvent({ matchId })
    .catch(() => undefined);
  if (place) {
    redirect(
      `/events/${place.slug}/schedule?division=${place.divisionId}#match-${matchId}`,
    );
  }
  const [match, comments, access] = await Promise.all([
    caller.public.liveMatch({ matchId }).catch(() => undefined),
    caller.public
      .communityComments({ subject: { type: "match", id: matchId } })
      .catch(() => []),
    caller.player.communityAccess().catch(() => undefined),
  ]);
  if (!match) notFound();
  return (
    <main
      className="pub-page pub-live"
      data-zone={match.status === "live" ? "live" : "athletic"}
      id="main"
      tabIndex={-1}
    >
      <LiveScore initialMatch={match} />
      <div className="site-wrap pub-sec">
        <CommunityThread
          access={access}
          comments={comments}
          returnTo={`/live/${match.matchId}`}
          subject={{ type: "match", id: match.matchId }}
          title="Live match conversation"
        />
      </div>
    </main>
  );
}
