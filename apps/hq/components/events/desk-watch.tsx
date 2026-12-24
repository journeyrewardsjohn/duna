"use client";

import { report } from "@duna/observability";
import {
  Button,
  buttonClassName,
  Dialog,
  DialogContent,
  Notice,
  ReferenceLine,
  Skeleton,
} from "@duna/ui/tideline";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  streamPlaybackAction,
  type CameraPlayback,
} from "@/app/(next)/(hq)/events/live-event-actions";
import { streamTitle, streamWatch, type DeskStream } from "./live-words";

/**
 * Watching a match's stream inside HQ. A pasted link plays in the dialog
 * when its service allows it, else it opens there; a camera in the Duna app
 * plays under the same rule as the public match page, so one its owner kept
 * private says so. Nothing is asked of a video service before the press,
 * and closing the dialog stops it.
 */
export function WatchStream({ stream }: { readonly stream: DeskStream }) {
  const [open, setOpen] = useState(false);
  // Focus starts outside the player: a focused iframe would swallow Escape.
  const body = useRef<HTMLDivElement>(null);
  const watch = streamWatch(stream);
  if (!watch) return null;
  const name = streamTitle(stream);
  return (
    <>
      <Button
        aria-label={`Watch ${name}`}
        onClick={() => setOpen(true)}
        size="sm"
        variant="secondary"
      >
        Watch
      </Button>
      <Dialog onOpenChange={setOpen} open={open}>
        <DialogContent
          className="ev-watch"
          description={stream.byline}
          initialFocus={() => body.current}
          title={name}
        >
          <div className="ev-watch__body" ref={body} tabIndex={-1}>
            {watch.kind === "camera" ? (
              <Camera name={name} videoId={watch.videoId} />
            ) : watch.kind === "embed" ? (
              <Frame name={name} src={watch.src} />
            ) : (
              <p className="ev-desk__quiet">
                {watch.service} doesn&apos;t play inside other sites.
              </p>
            )}
            {watch.kind === "camera" ? null : (
              <a
                className={buttonClassName({ variant: "secondary" })}
                href={watch.url}
                rel="noopener noreferrer"
                target="_blank"
              >
                Open on {watch.service}
                <span className="td-sr"> (opens in a new tab)</span>
              </a>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Frame({ src, name }: { readonly src: string; readonly name: string }) {
  return (
    <div className="ev-watch__frame">
      <iframe
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
        src={src}
        title={name}
      />
    </div>
  );
}

const CAMERA_WORDS: Readonly<
  Record<Exclude<CameraPlayback["state"], "ready">, string>
> = {
  "not-ready":
    "There's nothing to play yet. If the phone is only recording, the video appears here once it has been uploaded.",
  refused:
    "The person filming kept this video private, or it was taken down, so it can't be played here.",
  demo: "The demo club's cameras are made up, so there is no video to play. On a real event it plays here.",
};

function Camera({
  videoId,
  name,
}: {
  readonly videoId: string;
  readonly name: string;
}) {
  const [playback, setPlayback] = useState<CameraPlayback>();
  const [failure, setFailure] = useState<{
    readonly message: string;
    readonly reference?: string;
  }>();
  const load = useCallback(async () => {
    setFailure(undefined);
    setPlayback(undefined);
    try {
      const answer = await streamPlaybackAction({ videoId });
      if (answer.ok) setPlayback(answer.data);
      else setFailure({ message: answer.message, reference: answer.reference });
    } catch (error) {
      void report(error, { event: "hq.events.stream_playback_failed" });
      setFailure({ message: "We couldn't reach Duna. Try again." });
    }
  }, [videoId]);
  useEffect(() => {
    void load();
  }, [load]);

  if (failure)
    return (
      <Notice
        action={
          <Button onClick={() => void load()} size="sm" variant="secondary">
            Try again
          </Button>
        }
        role="alert"
        tone="attention"
      >
        {failure.message}
        {failure.reference ? (
          <ReferenceLine reference={failure.reference} />
        ) : null}
      </Notice>
    );
  if (!playback)
    return (
      <div aria-busy>
        <Skeleton label="Opening the camera" lines={4} />
      </div>
    );
  if (playback.state !== "ready")
    return (
      <Notice role="status" tone="info">
        {CAMERA_WORDS[playback.state]}
      </Notice>
    );
  return playback.kind === "frame" ? (
    <Frame name={name} src={playback.src} />
  ) : (
    <div className="ev-watch__frame">
      <video
        controls
        playsInline
        poster={playback.poster}
        src={playback.src}
        title={name}
      />
    </div>
  );
}
