import type {
  CommunityCommentSummary,
  VideoPlayback,
  VideoSummary,
} from "@duna/api";
import { SectionHeadline, StatusChip, Surface } from "@duna/ui/tideline";
import { LaterAvatar } from "@/components/site/kit/later";
import Link from "@/components/site/site-link";
import { CommunityThread, type ThreadAccess } from "./community-thread";
import { minutesLabel } from "./format";
import { ProfileSection } from "./section";
import { VideoTiles } from "./video-tiles";
import { WatchPlayer } from "./watch-player";

/**
 * One stream or replay: the title as the headline, the video in a rounded
 * Night court panel, its details, more to watch and, for a publicly
 * visible stream, its conversation.
 */
export function WatchPage({
  playback,
  related,
  comments,
  access,
  token,
}: {
  readonly playback: VideoPlayback;
  readonly related: readonly VideoSummary[];
  readonly comments: readonly CommunityCommentSummary[];
  readonly access?: ThreadAccess;
  readonly token?: string;
}) {
  const { video } = playback;
  const others = related.filter((item) => item.id !== video.id);
  const live = video.status === "live";
  return (
    <main
      className="pub-page pub-watch"
      data-zone="athletic"
      id="main"
      tabIndex={-1}
    >
      <section aria-labelledby="watch-title" className="site-wrap pub-whero">
        <div className="pub-whero__copy td-rise">
          <p className="pub-byline">
            <LaterAvatar
              decorative
              name={video.owner.displayName}
              size="md"
              src={video.owner.avatarUrl}
            />
            <span>
              {live ? "Live on Duna" : "Replay"} from{" "}
              {video.owner.publicPath ? (
                <Link href={video.owner.publicPath} prefetch={false}>
                  {video.owner.displayName}
                </Link>
              ) : (
                video.owner.displayName
              )}
            </span>
          </p>
          <SectionHeadline id="watch-title" level={1}>
            {video.title}
          </SectionHeadline>
        </div>
        <Surface className="pub-player td-rise" variant="night-court">
          <WatchPlayer playback={playback} />
        </Surface>
        <div className="pub-whero__facts">
          {live ? <StatusChip tone="live">Live now</StatusChip> : null}
          <dl className="pub-facts">
            {video.match ? (
              <div>
                <dt>Match</dt>
                <dd>
                  <Link href={`/matches/${video.match.id}`} prefetch={false}>
                    {video.match.label}
                  </Link>
                </dd>
              </div>
            ) : null}
            {video.event ? (
              <div>
                <dt>Event</dt>
                <dd>
                  <Link href={`/events/${video.event.slug}`} prefetch={false}>
                    {video.event.title}
                  </Link>
                </dd>
              </div>
            ) : null}
            {video.venue ? (
              <div>
                <dt>Where</dt>
                <dd>{video.venue.name}</dd>
              </div>
            ) : null}
            {!live ? (
              <div>
                <dt>Length</dt>
                <dd className="td-num">
                  {minutesLabel(video.durationSeconds)}
                </dd>
              </div>
            ) : null}
            <div>
              <dt>Sound</dt>
              <dd>{video.hasAudio ? "Audio on" : "No audio"}</dd>
            </div>
          </dl>
          <p className="site-meta">
            Players choose whether each stream and replay stays public.
          </p>
        </div>
      </section>

      {others.length ? (
        <ProfileSection
          id="more-title"
          lead={
            video.match
              ? "Other angles and replays of this match."
              : "More from this event."
          }
          title="More to watch"
        >
          <VideoTiles label="More videos" token={token} videos={others} />
        </ProfileSection>
      ) : null}

      {video.liveVisibility === "public" ? (
        <div className="site-wrap pub-sec">
          <CommunityThread
            access={access}
            comments={comments}
            returnTo={`/watch/${video.id}`}
            subject={{ type: "live-stream", id: video.id }}
            title={live ? "Live conversation" : "Stream conversation"}
          />
        </div>
      ) : null}
    </main>
  );
}
