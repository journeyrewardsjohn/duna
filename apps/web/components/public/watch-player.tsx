"use client";

import type { VideoPlayback, VisionScoreSnapshot } from "@duna/api";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

interface StreamController {
  readonly currentTime: number;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

type StreamWindow = Window & {
  readonly Stream?: (iframe: HTMLIFrameElement) => StreamController;
};

const STREAM_SDK = "https://embed.cloudflarestream.com/embed/sdk.latest.js";

/** The hosted player, with its time, pause and end reported back. */
function HostedPlayer({
  src,
  title,
  onTime,
  onPause,
  onEnded,
}: {
  readonly src: string;
  readonly title: string;
  readonly onTime: (seconds: number) => void;
  readonly onPause: (seconds: number) => void;
  readonly onEnded: (seconds: number) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const callbacks = useRef({ onTime, onPause, onEnded });
  callbacks.current = { onTime, onPause, onEnded };

  useEffect(() => {
    let active = true;
    let controller: StreamController | undefined;
    let script = document.querySelector<HTMLScriptElement>(
      "script[data-duna-stream-sdk]",
    );
    const time = () => callbacks.current.onTime(controller?.currentTime ?? 0);
    const pause = () => callbacks.current.onPause(controller?.currentTime ?? 0);
    const ended = () => callbacks.current.onEnded(controller?.currentTime ?? 0);
    const attach = () => {
      const iframe = frame.current;
      const factory = (window as StreamWindow).Stream;
      if (!active || !iframe || !factory) return;
      controller = factory(iframe);
      controller.addEventListener("timeupdate", time);
      controller.addEventListener("pause", pause);
      controller.addEventListener("ended", ended);
    };
    if ((window as StreamWindow).Stream) {
      attach();
    } else {
      if (!script) {
        script = document.createElement("script");
        script.async = true;
        script.dataset.dunaStreamSdk = "true";
        script.src = STREAM_SDK;
        document.head.append(script);
      }
      script.addEventListener("load", attach, { once: true });
    }
    return () => {
      active = false;
      script?.removeEventListener("load", attach);
      controller?.removeEventListener("timeupdate", time);
      controller?.removeEventListener("pause", pause);
      controller?.removeEventListener("ended", ended);
    };
  }, [src]);

  return (
    <iframe
      allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture"
      allowFullScreen
      ref={frame}
      src={src}
      title={title}
    />
  );
}

function teamsFromLabel(label: string | undefined) {
  if (!label) return { a: "Side A", b: "Side B" };
  const [left, right] = label.split(/\s+(?:vs\.?|v\.?|—|–|-)\s+/i);
  return { a: left?.trim() || "Side A", b: right?.trim() || "Side B" };
}

function scoreAt(
  playback: VideoPlayback,
  seconds: number,
): VisionScoreSnapshot | undefined {
  if (playback.video.status === "live" && playback.liveScore) {
    return playback.liveScore;
  }
  let score: VisionScoreSnapshot | undefined;
  for (const event of playback.vision?.events ?? []) {
    if (event.elapsedMs > seconds * 1_000) break;
    if (event.score) score = event.score;
  }
  return score;
}

function heartRateAt(
  playback: VideoPlayback,
  seconds: number,
): number | undefined {
  const points = playback.healthOverlay?.points;
  if (!points?.length) return undefined;
  const elapsed = Math.max(0, seconds * 1_000);
  let low = 0;
  let high = points.length - 1;
  let found = points[0];
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const point = points[middle]!;
    if (point.elapsedMs <= elapsed) {
      found = point;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found?.beatsPerMinute;
}

/**
 * The video in a rounded panel. While it plays, the score at that moment
 * sits in its corner when the recording has one (and, for a stream in
 * progress, the live score from the match); the owner's private heart rate
 * shows only when the server sent it. Watch time is reported every 15 s
 * and at the end, for the owner's view counts.
 */
export function WatchPlayer({
  playback,
}: {
  readonly playback: VideoPlayback;
}) {
  const [seconds, setSeconds] = useState(0);
  const [liveScore, setLiveScore] = useState<VisionScoreSnapshot>();
  const lastBeat = useRef(0);
  const matchId = playback.video.match?.id;
  const streaming = playback.video.status === "live";

  useEffect(() => {
    if (!matchId || !streaming) return;
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch(
          `/api/matches/live?matchId=${encodeURIComponent(matchId)}`,
          { cache: "no-store" },
        );
        const payload = (await response.json()) as {
          readonly score?: VisionScoreSnapshot;
        };
        if (active && response.ok && payload.score) setLiveScore(payload.score);
      } catch {
        // The stream plays on while scoring is unreachable.
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [matchId, streaming]);

  const score = useMemo(() => {
    const enabled =
      playback.vision?.settings.overlayScoreboard ??
      (streaming && Boolean(playback.video.match));
    if (!enabled) return undefined;
    return liveScore ?? scoreAt(playback, seconds);
  }, [liveScore, playback, seconds, streaming]);
  const labels = teamsFromLabel(playback.video.match?.label);
  const heartRate = heartRateAt(playback, seconds);

  const report = useCallback(
    (watched: number, completed: boolean) => {
      const rounded = Math.max(0, Math.floor(watched));
      if (!completed && rounded < lastBeat.current + 15) return;
      lastBeat.current = rounded;
      void fetch("/api/video/view", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          videoId: playback.video.id,
          viewSessionId: playback.viewSessionId,
          watchedSeconds: rounded,
          completed,
        }),
        keepalive: true,
      }).catch(() => undefined);
    },
    [playback.video.id, playback.viewSessionId],
  );

  const current = score
    ? (score.sets[Math.min(score.setIndex, score.sets.length - 1)] ?? {
        a: 0,
        b: 0,
      })
    : undefined;
  const won = score
    ? score.sets.reduce(
        (total, set, index) => {
          if (index >= score.setIndex && score.status !== "complete") {
            return total;
          }
          if (set.a > set.b) total.a += 1;
          if (set.b > set.a) total.b += 1;
          return total;
        },
        { a: 0, b: 0 },
      )
    : undefined;

  return (
    <div className="pub-player__frame">
      {playback.provider === "cloudflare" && playback.embedUrl ? (
        <HostedPlayer
          onEnded={(value) => report(value, true)}
          onPause={(value) => report(value, false)}
          onTime={(value) => {
            setSeconds(value);
            report(value, false);
          }}
          src={playback.embedUrl}
          title={playback.video.title}
        />
      ) : playback.sourceUrl ? (
        <video
          controls
          onEnded={(event) => report(event.currentTarget.currentTime, true)}
          onPause={(event) => report(event.currentTarget.currentTime, false)}
          onTimeUpdate={(event) => {
            setSeconds(event.currentTarget.currentTime);
            report(event.currentTarget.currentTime, false);
          }}
          playsInline
          poster={playback.posterUrl}
          src={playback.sourceUrl}
          title={playback.video.title}
        />
      ) : (
        <p className="pub-player__none">This video is not ready to play yet.</p>
      )}
      {score && current && won ? (
        <div
          aria-label="Score at this moment"
          className="pub-player__score"
          role="group"
        >
          <p className="pub-player__set td-num">Set {score.setIndex + 1}</p>
          {(
            [
              [
                "A",
                playback.vision?.settings.teamA ?? labels.a,
                current.a,
                won.a,
              ],
              [
                "B",
                playback.vision?.settings.teamB ?? labels.b,
                current.b,
                won.b,
              ],
            ] as const
          ).map(([key, name, points, sets]) => (
            <p className="pub-player__team" key={key}>
              <span
                aria-label={score.serving === key ? "Serving" : undefined}
                className="pub-player__serve"
                data-serving={score.serving === key ? "" : undefined}
                role={score.serving === key ? "img" : undefined}
              />
              <span className="pub-player__name">{name}</span>
              <span className="td-num pub-player__sets">{sets}</span>
              <b className="td-num">{points}</b>
            </p>
          ))}
        </div>
      ) : null}
      {heartRate !== undefined ? (
        <p aria-label="Private heart rate" className="pub-player__health">
          <span className="td-num">{Math.round(heartRate)} BPM</span>
          <small>Private to you</small>
        </p>
      ) : null}
    </div>
  );
}
