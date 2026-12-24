import "@/components/player/player.css";
import "@/components/player/video/video.css";
// The player and its score overlay are the public watch page's
// (`components/public/watch-player.tsx`), reused as they are with their sheet.
import "@/app/(next)/(site)/watch/watch.css";

import { log } from "@duna/observability";
import { Button, Chip, Icon, Notice, Surface } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppLink } from "@/components/app-shell/navigation";
import {
  NotForThisAccount,
  OfflineNotice,
  ReadFailed,
} from "@/components/player/states";
import { loadRecruitingVideos } from "@/components/player/recruiting/recruiting-data";
import { VideoReport } from "@/components/player/video/report";
import { LibraryUnavailable } from "@/components/player/video/video-client";
import { WatchPlayer } from "@/components/public/watch-player";
import { getServerCaller } from "@/lib/api";
import { settleServerRead } from "@/lib/server-read";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Recording" };

function codeOf(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
}

/**
 * One recording (`/app/video/[videoId]`): the video with its score at each
 * moment, then its Duna Vision report. The server decides whether this
 * person may see the report and whether the replay can play yet; while the
 * replay is prepared the report stays readable.
 */
export default async function VideoDetailPage({
  params,
}: {
  readonly params: Promise<{ readonly videoId: string }>;
}) {
  const { videoId } = await params;
  const loaded = await settleServerRead(async () => {
    const caller = await getServerCaller();
    const [report, playback, forRecruiting] = await Promise.all([
      caller.player.videoAnalysisReport({ videoId }).catch((error: unknown) => {
        const code = codeOf(error);
        if (code === "NOT_FOUND" || code === "BAD_REQUEST") {
          return "missing" as const;
        }
        if (code === "FORBIDDEN") return "refused" as const;
        const cause = (error as { cause?: { code?: unknown } } | null)?.cause;
        if (cause?.code === "DATABASE_REQUIRED") {
          return "no-database" as const;
        }
        throw error;
      }),
      caller.public
        .videoPlayback({ videoId, platform: "web" })
        .catch((error: unknown) => {
          // The replay may not be playable yet; the report still is.
          log.info("web.video.playback.unavailable", {
            code: codeOf(error) ?? "unknown",
          });
          return undefined;
        }),
      // Only film of the player themselves can go on their recruiting page.
      loadRecruitingVideos(),
    ]);
    return {
      report,
      playback,
      canRecruit: Boolean(forRecruiting?.some((item) => item.id === videoId)),
    };
  }, "web.video.report.failed");

  const back = (
    <div>
      <AppLink className="vd-back" href="/app/video">
        <Icon name="chevron-left" size="inline" />
        Film library
      </AppLink>
    </div>
  );
  if (!loaded.ok) {
    return (
      <div className="pp vd">
        {back}
        <h1 className="td-display pp-title">Your recording</h1>
        <ReadFailed
          busy={loaded.busy}
          reference={loaded.reference}
          what="This recording"
        />
      </div>
    );
  }
  const { report, playback, canRecruit } = loaded.value;
  if (report === "missing") notFound();
  if (report === "refused") {
    return (
      <div className="pp vd">
        <h1 className="td-display pp-title">Your recording</h1>
        <NotForThisAccount
          action={
            <Button href="/app/video" variant="secondary">
              Back to the film library
            </Button>
          }
          area="this recording"
          grantedBy="the person who recorded it"
        />
      </div>
    );
  }
  if (report === "no-database") {
    return (
      <div className="pp vd">
        {back}
        <h1 className="td-display pp-title">Your recording</h1>
        <LibraryUnavailable message="Your video library needs a connected Duna database, which this preview doesn't have." />
      </div>
    );
  }

  const video = playback?.video;
  const streaming = video?.status === "live";
  return (
    <div className="pp vd">
      {back}
      <header className="pp-head">
        <div className="pp-head__text">
          <p className="pp-eyebrow">Duna Vision playback</p>
          <h1 className="td-display pp-title">
            {video?.title ?? "Your recording"}
          </h1>
          <p className="td-lead">
            Source-linked playback for this private Duna Vision report.
          </p>
        </div>
        {video?.status === "ready" && canRecruit ? (
          <Button
            href={`/app/recruiting?film=${video.id}#film`}
            variant="secondary"
          >
            <Icon name="plus" size="inline" />
            Add to recruiting page
          </Button>
        ) : null}
      </header>
      <OfflineNotice />

      {playback && video ? (
        <section aria-label="Playback" className="vd-playback">
          <Surface className="pub-player vd-stage" variant="night-court">
            <WatchPlayer playback={playback} />
          </Surface>
          <div className="vd-facts">
            {streaming ? (
              <Chip kind="status" tone="live">
                Live now
              </Chip>
            ) : null}
            <span className="vd-facts__item td-meta">
              <Icon name="player" size="chip" />
              by {video.owner.displayName}
            </span>
            <span className="vd-facts__item td-meta">
              {video.hasAudio ? "Audio on" : "No audio"}
            </span>
            <span className="vd-facts__item td-meta">
              <Icon
                name={video.recordingVisibility === "private" ? "key" : "eye"}
                size="chip"
              />
              {video.recordingVisibility === "private"
                ? "Private replay"
                : "Public replay"}
            </span>
          </div>
          <p className="td-meta">
            Players control whether each live stream and replay remains public.
          </p>
        </section>
      ) : (
        <Notice title="Playback is still preparing." tone="info">
          Your timed Watch moments and Vision report remain available while Duna
          prepares the private replay.
        </Notice>
      )}

      <VideoReport report={report} />
    </div>
  );
}
