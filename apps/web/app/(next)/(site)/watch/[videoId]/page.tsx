import "@/components/public/public.css";
import "../watch.css";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { WatchPage } from "@/components/public/watch-page";
import { getServerCaller } from "@/lib/api";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Watch on Duna",
  description: "Watch a live beach volleyball stream or replay on Duna.",
  robots: { index: false, follow: false },
};

/**
 * One stream or replay (`/watch/[videoId]`). `?token=` opens a video shared
 * by link. The server decides who may watch; anything else is not found.
 * The conversation appears only for a publicly visible stream.
 */
export default async function WatchVideoPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ videoId: string }>;
  readonly searchParams: Promise<{ token?: string }>;
}) {
  const [{ videoId }, { token }] = await Promise.all([params, searchParams]);
  const caller = await getServerCaller();
  const playback = await caller.public
    .videoPlayback({ videoId, accessToken: token, platform: "web" })
    .catch(() => undefined);
  if (!playback) notFound();
  const { video } = playback;
  const [related, comments, access] = await Promise.all([
    caller.public
      .videos({ eventId: video.event?.id, matchId: video.match?.id })
      .catch(() => []),
    video.liveVisibility === "public"
      ? caller.public
          .communityComments({ subject: { type: "live-stream", id: video.id } })
          .catch(() => [])
      : Promise.resolve([]),
    caller.player.communityAccess().catch(() => undefined),
  ]);
  return (
    <WatchPage
      access={access}
      comments={comments}
      playback={playback}
      related={related}
      token={token}
    />
  );
}
