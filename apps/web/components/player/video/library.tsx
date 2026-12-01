/**
 * The film library's cards, server-rendered: each recording with its poster
 * frame, its state in words, who recorded it, what it belongs to and who can
 * see it. A recording that is ready opens its report; one that is not says
 * what is happening to it, and a failed one gives its reference.
 */
import type { VideoSummary } from "@duna/api";
import { Avatar, Button, Chip, Icon } from "@duna/ui/tideline";
import { AppLink } from "@/components/app-shell/navigation";
import { VideoPoster } from "./poster";
import {
  categoryLabel,
  contextLabel,
  durationLabel,
  isInProgress,
  statusLabel,
  statusTone,
} from "./video-model";

const created = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

function CardBody({ video }: { readonly video: VideoSummary }) {
  const ready = video.status === "ready";
  return (
    <>
      <div className="vd-poster">
        <div aria-hidden="true" className="vd-poster__blank">
          <Icon name="film" size="nav" />
          <span>
            {video.status === "processing"
              ? "Preparing preview"
              : "Duna Vision"}
          </span>
        </div>
        {video.posterUrl ? <VideoPoster src={video.posterUrl} /> : null}
        <span className="vd-poster__state">
          <Chip kind="status" tone={statusTone(video.status)}>
            {statusLabel(video.status)}
          </Chip>
        </span>
        <span className="vd-poster__length">
          <Chip kind="taxonomy">
            <Icon name="clock" size="chip" />
            <span className="td-num">
              {durationLabel(video.durationSeconds)}
            </span>
          </Chip>
        </span>
      </div>
      <div className="vd-card__body">
        <div className="vd-owner">
          <Avatar
            decorative
            name={video.owner.displayName}
            size="sm"
            src={video.owner.avatarUrl}
          />
          <span className="vd-owner__text">
            <b>{video.owner.displayName}</b>
            <time className="td-meta td-num" dateTime={video.createdAt}>
              {created.format(new Date(video.createdAt))}
            </time>
          </span>
        </div>
        <div className="vd-card__copy">
          <h3 className="vd-card__title">{video.title}</h3>
          <p className="td-meta">{contextLabel(video)}</p>
        </div>
        <p className="vd-card__foot td-meta">
          <span className="vd-card__fact">
            <Icon
              name={video.recordingVisibility === "private" ? "key" : "eye"}
              size="chip"
            />
            {video.recordingVisibility === "private" ? "Private" : "Public"}
          </span>
          <span>{categoryLabel(video.category)}</span>
          {ready ? (
            <span className="vd-card__open">
              Open report
              <Icon name="chevron-right" size="chip" />
            </span>
          ) : null}
        </p>
      </div>
    </>
  );
}

export function VideoLibrary({
  videos,
}: {
  readonly videos: readonly VideoSummary[];
}) {
  return (
    <ul className="vd-grid">
      {videos.map((video) => (
        <li key={video.id}>
          {video.status === "ready" ? (
            <AppLink className="vd-card" href={`/app/video/${video.id}`}>
              <CardBody video={video} />
            </AppLink>
          ) : (
            <article
              aria-label={`${video.title}: ${statusLabel(video.status)}`}
              className="vd-card vd-card--waiting"
            >
              <CardBody video={video} />
              <div className="vd-card__note">
                {video.status === "failed" ? (
                  <>
                    <p className="td-meta">
                      This recording didn’t finish. Record the match again, or
                      send Duna Support this reference.
                    </p>
                    <p className="vd-reference">Reference: {video.id}</p>
                    <Button href="/app/messages" size="sm" variant="secondary">
                      Ask Duna Support
                    </Button>
                  </>
                ) : video.status === "live" ? (
                  <p className="td-meta">
                    Streaming now. The replay and its report appear here when
                    the stream ends.
                  </p>
                ) : isInProgress(video.status) ? (
                  <p className="td-meta">
                    Its report opens here when it is ready. This page checks on
                    its own.
                  </p>
                ) : (
                  <p className="td-meta">This recording can’t be opened.</p>
                )}
              </div>
            </article>
          )}
        </li>
      ))}
    </ul>
  );
}
