import { notFound, redirect } from "next/navigation";
import { PublicLiveScore } from "@/components/public-live-score";
import { getServerCaller } from "@/lib/api";

export const metadata = { title: "Live match" };

export default async function PublicLiveMatchPage({
  params,
}: {
  readonly params: Promise<{ matchId: string }>;
}) {
  const { matchId } = await params;
  const caller = await getServerCaller();
  // A tournament match lives on its event's live pages now (SITE-LIVE): the
  // old address sends the visitor there. A match outside an event (pickup,
  // a self-scored match) keeps this page.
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
    <PublicLiveScore access={access} comments={comments} initialMatch={match} />
  );
}
