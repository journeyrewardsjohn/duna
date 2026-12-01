/**
 * Streams on a match (STREAMS), the browser's side, pure. The server decides
 * who may add, the order, the byline and how a stream plays; this file only
 * turns those answers into what the page shows.
 * docs/design/duna-live-streams.md.
 */
import {
  defaultStreamHostRules,
  isFramableStreamEmbed,
  streamFrameSources,
} from "@duna/core";
import type { LiveStream } from "@duna/api";

export type { LiveStream };
export type StreamSetting = "on" | "club_only" | "off";

/**
 * The only origins a match page may frame: derived from the shipped list of
 * accepted services, never a wildcard scheme. The proxy sends the same list
 * as the page's `frame-src` (./stream-frame-policy.ts).
 */
export const STREAM_FRAME_SOURCES: readonly string[] = streamFrameSources(
  defaultStreamHostRules,
);

/** How one stream is offered on the page. */
export type StreamView =
  | { readonly kind: "embed"; readonly embedUrl: string; readonly url: string }
  /** The service does not play inside another page: a labelled new tab. */
  | { readonly kind: "outside"; readonly url: string }
  /** A camera in the Duna app: its recording plays here, when it may. */
  | { readonly kind: "duna"; readonly videoId: string };

export function streamView(
  stream: LiveStream,
  frameSources: readonly string[] = STREAM_FRAME_SOURCES,
): StreamView {
  const play = stream.play;
  if (play.mode === "duna_capture")
    return { kind: "duna", videoId: play.videoId };
  if (
    play.mode === "embed" &&
    isFramableStreamEmbed(play.embedUrl, frameSources)
  ) {
    return { kind: "embed", embedUrl: play.embedUrl, url: play.url };
  }
  return { kind: "outside", url: play.url };
}

/** What a stream is called in the switcher: its label, else its service. */
export function streamName(stream: LiveStream): string {
  if (stream.label) return stream.label;
  if (stream.deviceLabel) return stream.deviceLabel;
  if (stream.source === "duna_capture") return "Duna camera";
  return stream.service ? `${stream.service} stream` : "Stream";
}

/**
 * The chip beside a stream that is not live: a recording, or a Duna camera
 * that stopped answering (it shows as live again if it comes back).
 */
export function streamStatusWords(
  status: LiveStream["status"],
): string | undefined {
  if (status === "ended") return "Ended";
  if (status === "lost") return "Camera lost signal";
  return undefined;
}

/** "From the club · YouTube": who added it and where it plays. */
export function streamCredit(stream: LiveStream): string {
  return [stream.byline, stream.service].filter(Boolean).join(" · ");
}

export function streamsCount(count: number): string {
  return count === 1 ? "1 stream" : `${count} streams`;
}

/** The line under the player: who adds streams at this event. */
export function settingWords(setting: StreamSetting): string {
  switch (setting) {
    case "club_only":
      return "Only the club adds streams at this event.";
    case "off":
      return "Streams are off for this event.";
    default:
      return "Streams are added by the club and its staff, players in this match, their families and Duna Premium members. The club can remove any stream.";
  }
}

/** "You're adding as …": the relation the server will record. */
export function addingAsWords(
  relation: "club" | "participant" | "guardian_of_participant" | "fan",
): string {
  switch (relation) {
    case "club":
      return "You're adding this as the club's staff. It shows as “From the club”.";
    case "participant":
      return "You're adding this as a player in this match. It shows with your first name and last initial.";
    case "guardian_of_participant":
      return "You're adding this as family of a player in this match. It shows with your first name and last initial.";
    case "fan":
      return "You're adding this as a Duna Premium member. It shows as a “Fan video” with your first name and last initial, after the club's and the players' streams.";
  }
}

export const REPORT_REASONS = [
  { value: "not_this_match", label: "It isn't this match" },
  { value: "inappropriate", label: "It shows something it shouldn't" },
  { value: "not_working", label: "It doesn't play" },
  { value: "other", label: "Something else" },
] as const;
export type StreamReportReason = (typeof REPORT_REASONS)[number]["value"];

/**
 * What this browser did since the page's streams last came from the server:
 * a stream it added (shown at once), ones it removed or ended. The next
 * server answer that holds the change makes the note redundant.
 */
export interface LocalStreamChanges {
  readonly added: readonly LiveStream[];
  readonly removed: readonly string[];
  readonly ended: readonly string[];
}
export const NO_LOCAL_CHANGES: LocalStreamChanges = {
  added: [],
  removed: [],
  ended: [],
};

/** The server's list with this browser's own changes laid over it. */
export function withLocalChanges(
  server: readonly LiveStream[],
  local: LocalStreamChanges,
): LiveStream[] {
  const known = new Set(server.map((stream) => stream.id));
  const all = [
    ...server,
    ...local.added.filter((stream) => !known.has(stream.id)),
  ]
    .filter((stream) => !local.removed.includes(stream.id))
    .map((stream) =>
      local.ended.includes(stream.id) && stream.status === "live"
        ? { ...stream, status: "ended" as const }
        : stream,
    );
  // Keep the server's order; an ended stream goes after the live ones.
  return [
    ...all.filter((stream) => stream.status === "live"),
    ...all.filter((stream) => stream.status !== "live"),
  ];
}

/**
 * Which stream the player shows: the one the viewer chose while it is still
 * there, else the first (the server puts the club first, Fan videos last).
 */
export function selectedStream(
  streams: readonly LiveStream[],
  chosenId: string | undefined,
): LiveStream | undefined {
  return streams.find((stream) => stream.id === chosenId) ?? streams[0];
}

/**
 * What the server said when a Duna camera's recording was asked for, after
 * the visitor pressed play (`/api/video/playback`).
 */
export type CaptureAnswer =
  | { readonly kind: "ready"; readonly playable: boolean }
  /** It may be watched but has nothing to play yet. */
  | { readonly kind: "not_ready" }
  /** Private, removed or unknown: the server does not say which. */
  | { readonly kind: "refused" }
  /** The request itself did not get through. */
  | { readonly kind: "failed" };

export type CaptureState = "play" | "on-its-way" | "private" | "failed";

/**
 * What a Duna camera shows once play was pressed. A camera that is still
 * filming keeps its recording on the phone until it is uploaded, so a
 * refusal while it is live reads "on its way"; after it ended, a refusal
 * means its owner kept it private.
 */
export function captureState(
  status: LiveStream["status"],
  answer: CaptureAnswer,
): CaptureState {
  switch (answer.kind) {
    case "ready":
      return answer.playable ? "play" : "on-its-way";
    case "not_ready":
      return "on-its-way";
    case "refused":
      return status === "live" ? "on-its-way" : "private";
    case "failed":
      return "failed";
  }
}

export function captureWords(
  state: Exclude<CaptureState, "play">,
  status: LiveStream["status"],
): { readonly title: string; readonly note: string } {
  switch (state) {
    case "private":
      return {
        title: "Recording kept private",
        note: "The person who filmed this angle kept the recording to themselves.",
      };
    case "failed":
      return {
        title: "This camera could not be opened",
        note: "Check your connection and try again.",
      };
    default:
      return {
        title: "Recording on its way",
        note:
          status === "live"
            ? "This camera is filming now. Its recording shows here after the match, if the person filming makes it public."
            : "The recording is still being prepared. Look again in a few minutes.",
      };
  }
}
