import type { VideoSummary } from "@duna/api";
import { Icon, StatusChip } from "@duna/ui/tideline";
import Link from "@/components/site/site-link";
import { minutesLabel } from "./format";

/** Where a video plays: its watch page, carrying a share token when given. */
export function watchHref(videoId: string, token?: string): string {
  return token
    ? `/watch/${videoId}?token=${encodeURIComponent(token)}`
    : `/watch/${videoId}`;
}

function needsShareLink(video: VideoSummary): boolean {
  return video.status === "live"
    ? video.liveVisibility === "link-only"
    : video.recordingVisibility === "private";
}

/**
 * Streams and replays as soft-cornered photo tiles, each a link to its
 * watch page. The poster is the player's own frame; without one the tile is
 * a quiet tonal panel with the play glyph. A stream in progress says so with
 * the live chip (the one Solar on the tile).
 */
export function VideoTiles({
  videos,
  current,
  token,
  label,
}: {
  readonly videos: readonly VideoSummary[];
  /** The video already playing on this page, marked and not linked. */
  readonly current?: string;
  readonly token?: string;
  /** Names the list for screen readers. */
  readonly label: string;
}) {
  if (videos.length === 0) return null;
  return (
    <ul aria-label={label} className="pub-tiles">
      {videos.map((video) => {
        const body = (
          <>
            <span className="pub-tile__photo">
              {video.posterUrl ? (
                <img
                  alt=""
                  decoding="async"
                  loading="lazy"
                  src={video.posterUrl}
                />
              ) : (
                <span aria-hidden="true" className="pub-tile__blank">
                  <Icon name="media-play" size="nav" />
                </span>
              )}
              <span className="pub-tile__state">
                {video.status === "live" ? (
                  <StatusChip size="sm" tone="live">
                    Live now
                  </StatusChip>
                ) : video.status === "processing" ? (
                  <StatusChip size="sm">Replay processing</StatusChip>
                ) : (
                  <StatusChip size="sm">
                    <span className="td-num">
                      {minutesLabel(video.durationSeconds)}
                    </span>
                  </StatusChip>
                )}
              </span>
            </span>
            <span className="pub-tile__text">
              <b>{video.title}</b>
              <span className="site-meta">
                {video.owner.displayName}
                {needsShareLink(video) ? " · Shared by link" : ""}
                {video.id === current ? " · Playing" : ""}
              </span>
            </span>
          </>
        );
        return (
          <li key={video.id}>
            {video.id === current || video.status === "processing" ? (
              <div
                aria-current={video.id === current ? "true" : undefined}
                className="pub-tile"
              >
                {body}
              </div>
            ) : (
              <Link
                className="pub-tile"
                href={watchHref(
                  video.id,
                  needsShareLink(video) ? token : undefined,
                )}
                prefetch={false}
              >
                {body}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
