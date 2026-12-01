import "@/components/player/player.css";
import "@/components/player/video/video.css";

import { log } from "@duna/observability";
import {
  Button,
  Chip,
  EmptyState,
  Icon,
  NotConfigured,
  Notice,
} from "@duna/ui/tideline";
import type { Metadata } from "next";
import { getAppSession } from "@/components/app-shell/session";
import { NotForThisAccount, OfflineNotice } from "@/components/player/states";
import { VideoLibrary } from "@/components/player/video/library";
import {
  LibraryUnavailable,
  VideoRefresh,
} from "@/components/player/video/video-client";
import { libraryCounts } from "@/components/player/video/video-model";
import { getServerCaller } from "@/lib/api";
import { settleServerRead } from "@/lib/server-read";

export const metadata: Metadata = { title: "Film" };

/**
 * The film library (`/app/video`): the person's recordings, the state of
 * each one's analysis and the way into its report. Recording for analysis is
 * the core; recording starts from scoring a match. The server decides which
 * recordings are listed and who can see each one.
 */
export default async function VideoLibraryPage() {
  const session = await getAppSession();
  const loaded = await settleServerRead(async () => {
    const caller = await getServerCaller();
    try {
      return {
        kind: "ready" as const,
        studio: await caller.player.videoStudio(),
      };
    } catch (error) {
      // Without a connected Duna database (demo mode) the library cannot be
      // read: expected there, so it is logged and said plainly.
      const cause = (error as { cause?: { code?: unknown } } | null)?.cause;
      if (cause?.code === "DATABASE_REQUIRED") {
        log.warn("web.video.library.unavailable", {
          reason: "database-not-connected",
        });
        return { kind: "no-database" as const };
      }
      if ((error as { code?: unknown })?.code === "FORBIDDEN") {
        return { kind: "refused" as const };
      }
      throw error;
    }
  }, "web.video.library.failed");

  const title = (
    <div className="pp-head__text">
      <p className="pp-eyebrow">Duna Vision</p>
      <h1 className="td-display pp-title">Review your game.</h1>
    </div>
  );
  if (!loaded.ok) {
    return (
      <div className="pp vd">
        <header className="pp-head">{title}</header>
        <LibraryUnavailable
          message={
            loaded.busy
              ? "Duna is busy for a moment. Wait a few seconds and try again."
              : "We couldn't load your recordings. Try again in a moment."
          }
          reference={loaded.reference}
        />
      </div>
    );
  }
  if (loaded.value.kind === "no-database") {
    return (
      <div className="pp vd">
        <header className="pp-head">{title}</header>
        <LibraryUnavailable message="Your video library needs a connected Duna database, which this preview doesn't have." />
      </div>
    );
  }
  if (loaded.value.kind === "refused") {
    return (
      <div className="pp vd">
        <header className="pp-head">{title}</header>
        <NotForThisAccount area="the film library" grantedBy="Duna Support" />
      </div>
    );
  }

  const { studio } = loaded.value;
  const counts = libraryCounts(studio.videos);
  const empty = counts.total === 0;
  return (
    <div className="pp vd">
      <header className="pp-head">
        <div className="pp-head__text">
          <p className="pp-eyebrow">Duna Vision</p>
          <h1 className="td-display pp-title">Review your game.</h1>
          <p className="td-lead">
            Recordings, private replays, and source-linked Vision reports in one
            focused library.
          </p>
        </div>
        {empty ? null : (
          <div className="pp-head__actions">
            <Button
              href="/app/score"
              icon={<Icon name="record" />}
              variant="primary"
            >
              Record a match
            </Button>
          </div>
        )}
      </header>

      <OfflineNotice />
      {session.actingFor ? (
        <Notice title="These are your own recordings" tone="info">
          You’re acting for {session.actingFor.firstName}, and the film library
          shows the recordings of the signed-in adult.
        </Notice>
      ) : null}
      {studio.uploadsConfigured ? null : (
        <NotConfigured
          compact
          feature="Uploading recordings"
          owner="Duna Support"
        />
      )}

      {empty ? (
        <EmptyState
          actions={
            <Button
              href="/app/score"
              icon={<Icon name="record" />}
              variant="primary"
            >
              Record a match
            </Button>
          }
          description="Record a match in Duna Player to start your private video library."
          icon="film"
          title="No recordings yet"
        />
      ) : (
        <section aria-labelledby="vd-recent" className="pp-section">
          <div className="pp-section__head">
            <div className="vd-section__text">
              <p className="pp-eyebrow">Private archive</p>
              <h2 className="pp-h2" id="vd-recent">
                Recent recordings
              </h2>
              <p className="td-meta">
                Ready videos open their full Duna Vision report.
              </p>
            </div>
            <div
              aria-label="Video library summary"
              className="pp-chips"
              role="group"
            >
              <Chip kind="metric" value={counts.total}>
                Recordings
              </Chip>
              <Chip kind="metric" value={counts.ready}>
                Ready
              </Chip>
              {counts.inProgress > 0 ? (
                <Chip kind="metric" value={counts.inProgress}>
                  In progress
                </Chip>
              ) : null}
            </div>
          </div>
          {counts.inProgress > 0 ? (
            <VideoRefresh label="Some recordings are still being prepared. This page checks every 20 seconds; everything already here stays as it is." />
          ) : null}
          <VideoLibrary videos={studio.videos} />
        </section>
      )}
    </div>
  );
}
