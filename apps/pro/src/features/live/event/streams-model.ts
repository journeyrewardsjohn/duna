/**
 * Streams on the event's matches in Pro (docs/design/duna-live-streams.md),
 * pure. The server decides who added what, the byline, the order and what
 * each role may change; this turns its answers into what the sheet says and
 * which controls it offers. No React, no network.
 */
import type { DunaApiClient } from "../../../../mobile-api";
import { clock, versus } from "../desk-model";
import type { LiveDesk, LiveMatchCard } from "../types";
import { roleSlug, type EventViewer } from "./event-roles";

type Operator = DunaApiClient["operator"]["live"];
type Streams = DunaApiClient["player"]["live"]["streams"];

export type StreamsAnswer = Awaited<ReturnType<Operator["streams"]["query"]>>;
export type DeskStream = StreamsAnswer["matches"][number]["streams"][number];
export type StreamSetting = StreamsAnswer["setting"];
export type JoinTokens = Awaited<ReturnType<Streams["joinTokens"]["query"]>>;
export type JoinToken = JoinTokens["items"][number];
export type LinkCheck = Awaited<ReturnType<Streams["checkLink"]["query"]>>;

export interface StreamActions {
  /** Every person with a desk reads the event's streams (`sessions:read`). */
  readonly view: boolean;
  /**
   * Add a stream by link as the club. The server lets every active staff
   * member of the event's club do this (`isStreamStaff`,
   * packages/api/src/services/live/streams.ts): a coach, a scorekeeper and
   * an accountant included. A person holding a desk in Pro is signed in to
   * that club, so everyone with a desk adds. Staff who do not moderate are
   * capped per person by the server, which says so in its own words.
   */
  readonly add: boolean;
  /**
   * Moderate: remove any stream, decide a report, change the setting and
   * make a camera code as the club (`sessions:write`).
   */
  readonly manage: boolean;
}

/**
 * What this person is offered. Everyone with a desk reads the streams and
 * adds one by link. A coach and a scorekeeper moderate nothing, whatever
 * else an answer carried; the server refuses a write this should not have
 * offered.
 */
export function streamActions(
  viewer: Pick<EventViewer, "can" | "role">,
): StreamActions {
  const role = roleSlug(viewer.role);
  const manage =
    viewer.can.assignCourts && role !== "coach" && role !== "scorekeeper";
  return { view: true, add: true, manage };
}

/**
 * Which procedure an add goes through: the desk's own (`operator.live.
 * addClubStream`, `sessions:write`) for a person who moderates, the one
 * every signed-in person has (`player.live.streams.add`, where the server
 * finds the staff member and adds "From the club") for the rest.
 */
export function addRoute(actions: StreamActions): "desk" | "staff" | null {
  return actions.manage ? "desk" : actions.add ? "staff" : null;
}

export const STREAM_COPY = {
  row: {
    title: "Streams",
    manage: "Who is filming each match, reports, and camera codes.",
    add: "Who is filming each match. Add a stream by link.",
    read: "Who is filming each match.",
  },
  empty: "No one is filming a match at this event yet.",
  emptyManage: "Add the club's stream by link, or make a camera code.",
  emptyAdd: "Add a stream of a match by link.",
  emptyRead: "Streams show here as soon as one is added.",
  readOnly:
    "You can see this event's streams. A director, a manager or the front desk changes them.",
  addOnly:
    "You can add a stream by link as the club. A director, a manager or the front desk removes streams, decides reports and makes camera codes.",
  addStream: "Add a stream",
  reports: "Reported streams",
  matches: "On the matches",
  setting: "Who adds streams",
  addByLink: "Add the club's stream by link",
  cameraCode: "Make a camera code",
  pickAdd: "Choose the match this stream shows.",
  pickCode: "Choose the match the camera films.",
  noMatches: "No match is on a court or waiting for one right now.",
  addText:
    "Paste the link to a stream or a video of this match. Duna only links to it: the video stays with the service it is on.",
  addingAs:
    "You're adding this as the club. It shows as “From the club”, and the club can remove any stream.",
  addingAsStaff:
    "You're adding this as the club. It shows as “From the club” with your name. The desk can remove it.",
  codeText:
    "Another phone scans this code with its camera and films this match as a second camera, invited by the club. It works for this match only.",
  codeOnce:
    "The code is shown once, here. Make a new one if this screen is closed.",
  noCodes: "No camera code is open for this match.",
  removeText:
    "It comes off this match for everyone at once. The video itself stays where it is hosted.",
  keepText:
    "The reports are closed and the stream shows again. New reports can hide it again.",
  withdrawText:
    "The code stops working at once. A camera that already joined stays until it is ended or removed.",
} as const;

export const SETTING_OPTIONS: readonly {
  readonly value: StreamSetting;
  readonly label: string;
}[] = [
  { value: "on", label: "On" },
  { value: "club_only", label: "Club only" },
  { value: "off", label: "Off" },
];

/** The line under the setting: who adds streams at this event. */
export function settingWords(setting: StreamSetting): string {
  switch (setting) {
    case "club_only":
      return "Only the club and its staff add streams at this event. Streams other people added are hidden, and kept.";
    case "off":
      return "Streams are off for this event. Nothing is added or shown, the club's own included.";
    default:
      return "Streams are added by the club and its staff, players in this match, their families and Duna Premium members.";
  }
}

/** What changing the setting does, said before a person confirms it. */
export function settingChangeWords(to: StreamSetting): string {
  switch (to) {
    case "club_only":
      return "Only the club and its staff will add streams. Streams other people added stop showing; they are kept and show again if this returns to On.";
    case "off":
      return "No stream is added or shown at this event, the club's own included. Nothing is deleted.";
    default:
      return "The club and its staff, players in a match, their families and Duna Premium members can add a stream to it. The club can remove any stream.";
  }
}

/** What a stream is called: its label, else its camera, else its service. */
export function streamName(stream: DeskStream): string {
  if (stream.label) return stream.label;
  if (stream.deviceLabel) return stream.deviceLabel;
  if (stream.source === "duna_capture") return "Duna camera";
  return stream.service ? `${stream.service} stream` : "Stream";
}

/** "From the club (Dana Okafor) · YouTube". */
export function streamCredit(stream: DeskStream): string {
  return [stream.byline, stream.service].filter(Boolean).join(" · ");
}

export interface StreamChip {
  readonly text: string;
  readonly tone: "live" | "neutral" | "warn";
}

/** Live, lost signal or ended, then anything that stops it showing, then "Fan video". */
export function streamChips(stream: DeskStream): StreamChip[] {
  const chips: StreamChip[] = [
    stream.status === "live"
      ? { text: "Live", tone: "live" }
      : stream.status === "lost"
        ? // A Duna camera that stopped answering; it may come back.
          { text: "Camera lost signal", tone: "warn" }
        : { text: "Ended", tone: "neutral" },
  ];
  if (stream.hidden) chips.push({ text: "Hidden", tone: "warn" });
  else if (!stream.serviceAccepted)
    chips.push({ text: "Service not accepted", tone: "warn" });
  else if (!stream.showing)
    chips.push({ text: "Not showing", tone: "neutral" });
  if (stream.fan) chips.push({ text: "Fan video", tone: "neutral" });
  return chips;
}

const REASONS: Readonly<Record<string, string>> = {
  not_this_match: "it isn't this match",
  inappropriate: "it shows something it shouldn't",
  not_working: "it doesn't play",
  other: "something else",
};

/** "3 reports: it isn't this match (2), it shows something it shouldn't". */
export function reportWords(stream: DeskStream): string {
  const { open, reasons } = stream.reports;
  const why = reasons
    .map(
      (entry) =>
        `${REASONS[entry.reason] ?? "something else"}${entry.count > 1 ? ` (${entry.count})` : ""}`,
    )
    .join(", ");
  const count = open === 1 ? "1 report" : `${open} reports`;
  return why ? `${count}: ${why}` : count;
}

/** What the desk is told about a reported stream. */
export function reportState(stream: DeskStream, reportsToHide: number): string {
  return stream.hidden
    ? "Hidden from viewers until you keep or remove it."
    : `Still showing. ${reportsToHide} reports hide it until you decide.`;
}

export function streamsCount(count: number): string {
  return count === 1 ? "1 stream" : `${count} streams`;
}

/** Every match the desk holds, once: on a court, next on one, or waiting. */
export function deskMatches(desk: LiveDesk): LiveMatchCard[] {
  const seen = new Map<string, LiveMatchCard>();
  const add = (match: LiveMatchCard | undefined) => {
    if (match && !seen.has(match.id)) seen.set(match.id, match);
  };
  for (const entry of desk.courts) add(entry.now);
  for (const entry of desk.courts) add(entry.next);
  for (const entry of desk.queue) add(entry.match);
  for (const entry of desk.delays) add(entry.match);
  return [...seen.values()];
}

export interface MatchChoice {
  readonly matchId: string;
  /** "Court 4 · Pool B, match 4". */
  readonly title: string;
  /** "Diaz / Ward v Kim / Novak". */
  readonly text: string;
}

function choiceOf(match: LiveMatchCard): MatchChoice {
  return {
    matchId: match.id,
    title: [match.court?.name, match.label].filter(Boolean).join(" · "),
    text: versus(match),
  };
}

/** The matches a stream or a camera code can be made for from the desk. */
export function matchChoices(desk: LiveDesk): MatchChoice[] {
  return deskMatches(desk)
    .filter((match) => match.state !== "decided")
    .map(choiceOf);
}

/** How a match is named above its streams. A match the desk no longer holds is "A match". */
export function matchTitle(desk: LiveDesk, matchId: string): MatchChoice {
  const match = deskMatches(desk).find((entry) => entry.id === matchId);
  return match
    ? choiceOf(match)
    : { matchId, title: "A match not on a court now", text: "" };
}

/**
 * The link a second phone opens to film a match: the same one the Player
 * app makes (apps/player/src/features/film/camera-join.ts).
 */
export function cameraLink(input: {
  readonly webUrl: string;
  readonly slug: string;
  readonly matchId: string;
  readonly joinToken: string;
}): string {
  const base = input.webUrl.replace(/\/+$/, "");
  return `${base}/events/${encodeURIComponent(input.slug)}/matches/${encodeURIComponent(input.matchId)}/film?join=${encodeURIComponent(input.joinToken)}`;
}

/** "Works until 10:47 AM", "Expired 10:47 AM", "Withdrawn 10:40 AM". */
export function codeState(
  token: JoinToken,
  timezone: string,
  nowMs: number,
): { readonly open: boolean; readonly words: string } {
  if (token.revokedAt)
    return {
      open: false,
      words: `Withdrawn ${clock(token.revokedAt, timezone)}`,
    };
  const open = token.open && Date.parse(token.expiresAt) > nowMs;
  return {
    open,
    words: `${open ? "Works until" : "Expired"} ${clock(token.expiresAt, timezone)}`,
  };
}

export function codeUses(uses: number): string {
  return uses === 0
    ? "No camera has joined with it yet"
    : uses === 1
      ? "1 camera joined with it"
      : `${uses} cameras joined with it`;
}

/** Whether a typed value could be a link worth asking the server about. */
export function linkWorthChecking(value: string): boolean {
  return /^https?:\/\/\S+\.\S+/i.test(value.trim());
}
