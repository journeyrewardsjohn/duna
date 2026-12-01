/**
 * Streams on an event match in the Player (STREAMS,
 * docs/design/duna-live-streams.md), pure. The server decides who may add,
 * the order, the byline and how a stream plays; this turns its answers into
 * what the match screen says and does. No React, no network.
 *
 * Watching: the platform's own in-app browser opens the stream when the
 * person presses play, and not before; nothing is asked of a video service
 * until then. A camera in the Duna app (`duna_capture`) is listed and is
 * played by the capture work's own screen (see the seam below).
 */
import type { MatchPoints } from "./types";

export type MatchStreams = MatchPoints["streams"];
export type MatchStream = MatchStreams["items"][number];
export type StreamSetting = MatchStreams["setting"];

/**
 * THE CAPTURE SEAM (for the video session): "Record or stream with Duna" is
 * not built here. Its entry goes in `MatchStreamsCard`, next to "Add a
 * stream by link", and attaches through the capture path with
 * `source: { kind: "duna_capture", videoId }`.
 */
export const CAPTURE_ENTRY_BUILT = false;

/** What a stream is called in the list: its label, else its service. */
export function streamName(stream: MatchStream): string {
  if (stream.label) return stream.label;
  if (stream.deviceLabel) return stream.deviceLabel;
  if (stream.source === "duna_capture") return "Duna camera";
  return stream.service ? `${stream.service} stream` : "Stream";
}

/** "From the club · YouTube". */
export function streamCredit(stream: MatchStream): string {
  return [stream.byline, stream.service].filter(Boolean).join(" · ");
}

/** What pressing play does for this stream. */
export type StreamOpen =
  | { readonly kind: "open"; readonly url: string; readonly label: string }
  | { readonly kind: "duna"; readonly words: string };

export function streamOpen(stream: MatchStream): StreamOpen {
  if (stream.play.mode === "duna_capture") {
    return {
      kind: "duna",
      words: "Filmed with the Duna app. Playing it here arrives with filming.",
    };
  }
  const service = stream.service ?? "the service";
  return {
    kind: "open",
    url: stream.play.url,
    label:
      stream.status === "ended"
        ? `Play the recording on ${service}`
        : `Watch on ${service}`,
  };
}

/** Only an https address is ever handed to the in-app browser. */
export function isOpenable(url: string): boolean {
  return /^https:\/\/[^\s/]+\.[^\s/]+/i.test(url);
}

export function streamsHeading(count: number): string {
  return count === 1 ? "1 stream" : `${count} streams`;
}

export function settingWords(setting: StreamSetting): string {
  switch (setting) {
    case "club_only":
      return "Only the club adds streams at this event.";
    case "off":
      return "Streams are off for this event.";
    default:
      return "Streams are added by the club, players in this match, their families and Duna Premium members. The club can remove any stream.";
  }
}

export function addingAsWords(relation: MatchStream["relation"]): string {
  switch (relation) {
    case "club":
      return "You're adding this as the club. It shows as “From the club”.";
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

/** What this phone did since the streams last came from the server. */
export interface LocalStreamChanges {
  readonly added: readonly MatchStream[];
  readonly removed: readonly string[];
  readonly ended: readonly string[];
}
export const NO_LOCAL_CHANGES: LocalStreamChanges = {
  added: [],
  removed: [],
  ended: [],
};

/** The server's list with this phone's own changes laid over it. */
export function withLocalChanges(
  server: readonly MatchStream[],
  local: LocalStreamChanges,
): MatchStream[] {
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
  return [
    ...all.filter((stream) => stream.status === "live"),
    ...all.filter((stream) => stream.status !== "live"),
  ];
}

export function selectedStream(
  streams: readonly MatchStream[],
  chosenId: string | undefined,
): MatchStream | undefined {
  return streams.find((stream) => stream.id === chosenId) ?? streams[0];
}

/** Preview mode: the club's stream and a Fan video, on made-up video ids. */
export function previewMatchStreams(matchId: string): MatchStreams {
  const at = new Date(Date.now() - 12 * 60_000).toISOString();
  const link = (id: string) => ({
    mode: "embed" as const,
    embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
    url: `https://www.youtube.com/watch?v=${id}`,
  });
  return {
    setting: "on",
    items: [
      {
        id: "pv-stream-club",
        matchId,
        source: "link",
        relation: "club",
        fan: false,
        invited: false,
        byline: "From the club",
        service: "YouTube",
        label: "Court camera",
        status: "live",
        addedAt: at,
        play: link("DunaDemo001"),
      },
      {
        id: "pv-stream-fan",
        matchId,
        source: "link",
        relation: "fan",
        fan: true,
        invited: false,
        byline: "Fan video from Rosa I.",
        service: "YouTube",
        label: "From the dune side",
        status: "live",
        addedAt: at,
        play: link("DunaDemo002"),
      },
    ],
  };
}
