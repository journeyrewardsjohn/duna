/**
 * The pure part of scorekeepers, corrections, finishing an event and prize
 * money in HQ (H-LIVE-2, on LIVE-API-2): how the answers of
 * `operator.live.*` become the words a director reads before pressing a
 * button, and how the server's refusals become plain sentences. No React,
 * no server.
 *
 * Money: every amount here is one the server returned, formatted. Nothing
 * is added up, split or projected on the client
 * (docs/product/money-visibility.md).
 */
import type { AppRouter } from "@duna/api";
import { formatMoney } from "@duna/core";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
import {
  matchTitle,
  setsWords,
  sideWords,
  timeWords,
  versusWords,
  type DeskMatch,
} from "./desk-model";

type LiveOut = inferRouterOutputs<AppRouter>["operator"]["live"];
type LiveIn = inferRouterInputs<AppRouter>["operator"]["live"];
type PublicLive = inferRouterOutputs<AppRouter>["public"]["live"];
type Scoring = inferRouterOutputs<AppRouter>["player"]["live"]["scoring"];
type ScoringIn = inferRouterInputs<AppRouter>["player"]["live"]["scoring"];

export type Scorekeeper = NonNullable<DeskMatch["scorekeeper"]>;
export type ScoreAccess = LiveIn["setScoreAccess"]["access"];
export type CorrectionPreview = LiveOut["correctMatchResultPreview"];
export type CorrectionChoice = LiveIn["correctMatchResult"]["choices"] extends
  readonly (infer Choice)[] | undefined
  ? Choice
  : never;
export type CorrectionResult = LiveOut["correctMatchResult"];
export type CorrectionEntry = LiveOut["corrections"]["corrections"][number];
export type EntryAccess = LiveOut["entryAccess"];
export type FinishPreview = LiveOut["finishEventPreview"];
export type ConfirmPreview = LiveOut["confirmResultsPreview"];
export type Prizes = LiveOut["prizes"];
export type PrizeDivision = Prizes["divisions"][number];
export type PrizeAward = NonNullable<Prizes["awards"]>[number];
export type PrizeInput = LiveIn["setDivisionPrizes"]["prize"];
export type MatchPoints = Extract<
  PublicLive["matchScoring"],
  { changed: true }
>["points"];
export type EventPhase = FinishPreview["phase"];
// LIVE-FINISH.
export type PublishSchedulePreview = LiveOut["publishSchedulePreview"];
export type EndMatchPreview = Scoring["endMatchPreview"];
export type EndMatchHow = ScoringIn["endMatchPreview"]["how"];
// STREAMS (docs/design/duna-live-streams.md).
export type EventStreams = LiveOut["streams"];
export type DeskStream = EventStreams["reports"][number];
export type StreamSetting = LiveIn["setCommunityStreams"]["setting"];
export type StreamAdd = LiveOut["addClubStream"];

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/* ───────────────────────────── Scorekeepers ───────────────────────────── */

export const CAPACITY_WORDS: Readonly<Record<Scorekeeper["capacity"], string>> =
  {
    staff: "club staff",
    officiating_team: "the officiating team",
    entrant: "a player in the match",
    member: "a signed-in Duna member",
  };

const SURFACE_WORDS: Readonly<
  Record<NonNullable<Scorekeeper["surface"]>, string>
> = {
  player: "the Duna app",
  pro: "Duna Pro",
  hq: "HQ",
  web: "the web score sheet",
};

/** How long a scorekeeper may be silent before someone else may take the match. */
export const SCOREKEEPER_QUIET_MINUTES = 3;

export interface ScorekeeperView {
  /** "Dana Okafor is keeping score" / "A player in the match is keeping score". */
  readonly line: string;
  /** "Club staff, from Duna Pro. Last heard 2:14 PM." */
  readonly detail: string;
  /** Short, for the court card: "Score: Dana Okafor (club staff)". */
  readonly short: string;
  /** Silent longer than the server allows: anyone eligible may replace them. */
  readonly quiet: boolean;
  /** The name to use in a confirmation ("Dana Okafor" or "the scorekeeper"). */
  readonly who: string;
}

const capital = (words: string) =>
  words.charAt(0).toUpperCase() + words.slice(1);

/** Who is keeping score and in what capacity. A hidden person has no name. */
export function scorekeeperView(
  keeper: Scorekeeper,
  timeZone: string,
  nowMs?: number,
): ScorekeeperView {
  const capacity = CAPACITY_WORDS[keeper.capacity];
  const heard = keeper.lastSeenAt ? timeWords(keeper.lastSeenAt, timeZone) : "";
  const quiet = Boolean(
    nowMs &&
    keeper.lastSeenAt &&
    nowMs - Date.parse(keeper.lastSeenAt) > SCOREKEEPER_QUIET_MINUTES * 60_000,
  );
  return {
    line: keeper.displayName
      ? `${keeper.displayName} is keeping score`
      : `${capital(capacity)} is keeping score`,
    detail: [
      keeper.displayName ? capital(capacity) : undefined,
      keeper.surface ? `from ${SURFACE_WORDS[keeper.surface]}` : undefined,
    ]
      .filter(Boolean)
      .join(", ")
      .concat(
        heard
          ? `${keeper.displayName || keeper.surface ? ". " : ""}Last heard ${heard}${quiet ? `: quiet for more than ${SCOREKEEPER_QUIET_MINUTES} minutes` : ""}.`
          : keeper.displayName || keeper.surface
            ? "."
            : "",
      ),
    short: keeper.displayName
      ? `Score: ${keeper.displayName} (${capacity})`
      : `Score: ${capacity}`,
    quiet,
    who: keeper.displayName ?? "the scorekeeper",
  };
}

const ACTIVITY_WORDS: Readonly<
  Record<NonNullable<DeskMatch["activity"]>["kind"], string>
> = {
  "scorekeeper-started": "A scorekeeper started",
  "scorekeeper-changed": "The scorekeeper changed",
  "scoring-taken-over": "The club took over scoring",
  "scorekeeper-removed": "The club removed the scorekeeper",
  "score-overridden": "The club changed the score",
  "result-corrected": "The result was corrected",
};

/** The match's activity line: the latest change, never a name. */
export function activityWords(
  activity: NonNullable<DeskMatch["activity"]>,
  timeZone: string,
): string {
  const at = timeWords(activity.at, timeZone);
  return `${ACTIVITY_WORDS[activity.kind]}${activity.capacity ? ` (${CAPACITY_WORDS[activity.capacity]})` : ""}${at ? ` at ${at}` : ""}.`;
}

/** The small mark a corrected match carries everywhere HQ shows it. */
export function correctedWords(
  corrected: NonNullable<DeskMatch["corrected"]>,
  timeZone: string,
): { readonly label: string; readonly title: string } {
  const at = new Date(corrected.at);
  const when = Number.isNaN(at.getTime())
    ? ""
    : new Intl.DateTimeFormat("en-US", {
        timeZone,
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(at);
  return {
    label: corrected.afterPlay ? "Corrected after play" : "Corrected",
    title: corrected.afterPlay
      ? `This match was played before an earlier result was corrected${when ? ` (${when})` : ""}. Its result was kept.`
      : `The result was corrected${when ? ` ${when}` : ""}. The reason is in the corrections log.`,
  };
}

export const SCORE_ACCESS: readonly {
  readonly value: ScoreAccess;
  readonly label: string;
  readonly sentence: string;
}[] = [
  {
    value: "staff_only",
    label: "Staff only",
    sentence:
      "Only club staff who may score keep score, from HQ, Duna Pro or the Duna app.",
  },
  {
    value: "entrants_and_officials",
    label: "Entrants and officials",
    sentence:
      "The players in a match, the team assigned to officiate it and club staff can keep its score.",
  },
  {
    value: "anyone_signed_in",
    label: "Anyone signed in",
    sentence:
      "Any signed-in Duna member can keep score of a match nobody is scoring. In a junior division that member must be an adult.",
  },
];

/* ─────────────────────────────── Streams ─────────────────────────────── */

export const STREAM_SETTINGS: readonly {
  readonly value: StreamSetting;
  readonly label: string;
  readonly sentence: string;
}[] = [
  {
    value: "on",
    label: "On",
    sentence:
      "The club and its staff (a coach or a scorer too), the players in a match, their guardians and Duna Premium members can add a stream to it. A Premium member's stream is labelled Fan video and listed last. Only staff who run the event remove streams or change this.",
  },
  {
    value: "club_only",
    label: "Club only",
    sentence:
      "Only the club adds streams. Streams other people added stop showing.",
  },
  {
    value: "off",
    label: "Off",
    sentence: "No streams are added or shown at this event.",
  },
];

export const streamSettingWords = (setting: StreamSetting) =>
  STREAM_SETTINGS.find((option) => option.value === setting)?.label ?? setting;

const REPORT_WORDS: Readonly<
  Record<DeskStream["reports"]["reasons"][number]["reason"], string>
> = {
  not_this_match: "isn't this match",
  inappropriate: "shows something it shouldn't",
  not_working: "doesn't play",
  other: "something else",
};

/** "3 reports: isn't this match (2), shows something it shouldn't (1)". */
export function streamReportWords(stream: DeskStream): string {
  const { open, reasons } = stream.reports;
  if (open === 0) return "No reports";
  return `${plural(open, "report")}: ${reasons
    .map((entry) => `${REPORT_WORDS[entry.reason]} (${entry.count})`)
    .join(", ")}`;
}

/** What a stream is called on the desk: its label, else its service. */
export function streamTitle(stream: DeskStream): string {
  return (
    stream.label ??
    stream.deviceLabel ??
    (stream.source === "duna_capture"
      ? "Duna camera"
      : stream.service
        ? `${stream.service} stream`
        : "Stream")
  );
}

/** What pressing Watch on a stream does; undefined when nothing can play. */
export type StreamWatch =
  | { readonly kind: "camera"; readonly videoId: string }
  | {
      readonly kind: "embed";
      readonly src: string;
      readonly url: string;
      readonly service: string;
    }
  | {
      readonly kind: "outside";
      readonly url: string;
      readonly service: string;
    };

export function streamWatch(stream: DeskStream): StreamWatch | undefined {
  const { play } = stream;
  if (!play) return undefined;
  if (play.mode === "duna_capture")
    return { kind: "camera", videoId: play.videoId };
  const service = stream.service ?? "the service";
  return play.mode === "embed"
    ? { kind: "embed", src: play.embedUrl, url: play.url, service }
    : { kind: "outside", url: play.url, service };
}

/** Why viewers do not see a stream now, or undefined when they do. */
export function streamHiddenWords(
  stream: DeskStream,
  setting: StreamSetting,
): string | undefined {
  if (stream.showing) return undefined;
  if (stream.hidden) return "Hidden from viewers until you keep or remove it";
  if (!stream.serviceAccepted)
    return "Not showing: its service is no longer accepted";
  if (setting === "off") return "Not showing: streams are off for this event";
  if (setting === "club_only")
    return "Not showing: only the club's streams show at this event";
  return "Not showing";
}

/** What this person did on the desk since the streams were last read. */
export interface DeskStreamChanges {
  readonly added: readonly DeskStream[];
  readonly removed: readonly string[];
  readonly kept: readonly string[];
  readonly setting?: StreamSetting;
}
export const NO_DESK_CHANGES: DeskStreamChanges = {
  added: [],
  removed: [],
  kept: [],
};

/**
 * The server's answer with this person's own changes laid over it, so the
 * desk shows them at once. A stream the server already lists is the
 * server's; a removed one stays gone.
 */
export function withDeskChanges(
  server: EventStreams,
  local: DeskStreamChanges,
): EventStreams {
  const known = new Set(
    server.matches.flatMap((entry) => entry.streams.map((item) => item.id)),
  );
  const added = local.added.filter((stream) => !known.has(stream.id));
  const settle = (stream: DeskStream): DeskStream =>
    local.kept.includes(stream.id)
      ? {
          ...stream,
          hidden: false,
          showing: stream.serviceAccepted,
          reports: { open: 0, reasons: [] },
        }
      : stream;
  const matchIds = [
    ...new Set([
      ...server.matches.map((entry) => entry.matchId),
      ...added.map((stream) => stream.matchId),
    ]),
  ];
  return {
    ...server,
    setting: local.setting ?? server.setting,
    matches: matchIds.map((matchId) => ({
      matchId,
      streams: [
        ...added.filter((stream) => stream.matchId === matchId),
        ...(server.matches.find((entry) => entry.matchId === matchId)
          ?.streams ?? []),
      ]
        .filter((stream) => !local.removed.includes(stream.id))
        .map(settle),
    })),
    reports: server.reports.filter(
      (stream) =>
        !local.removed.includes(stream.id) && !local.kept.includes(stream.id),
    ),
  };
}

/** What the person who was keeping score sees, in the server's words. */
const DISPLACED_SEES =
  '"The club took over scoring of this match. Entries not sent from this device can only be put aside."';

export interface ScoringConfirm {
  readonly title: string;
  readonly description: string;
  readonly affected: string;
  readonly verb: string;
}

/** Take over: who is replaced, and what that person sees. */
export function takeOverConfirm(
  match: DeskMatch,
  timeZone: string,
): ScoringConfirm {
  const keeper = match.scorekeeper
    ? scorekeeperView(match.scorekeeper, timeZone)
    : undefined;
  return {
    title: `Take over scoring of ${match.label}?`,
    description: `${matchTitle(match)}: ${versusWords(match)}. You become the scorekeeper from HQ, and the score so far stays as it is.`,
    affected: keeper
      ? `${capital(keeper.who)} stops being the scorekeeper and gets one notice. Their score sheet says ${DISPLACED_SEES} Both teams see "The club took over scoring" on the match; neither is sent a message.`
      : "Nobody is keeping score, so nobody is replaced and nobody is told.",
    verb: "Take over scoring",
  };
}

export function removeConfirm(
  match: DeskMatch,
  timeZone: string,
): ScoringConfirm {
  const keeper = match.scorekeeper
    ? scorekeeperView(match.scorekeeper, timeZone)
    : undefined;
  return {
    title: `Remove the scorekeeper of ${match.label}?`,
    description: `${matchTitle(match)}: ${versusWords(match)}. The score so far stays. Nobody keeps score until someone who may claims the match.`,
    affected: `${capital(keeper?.who ?? "the scorekeeper")} gets one notice, and their score sheet says "The club removed you as scorekeeper of this match. Entries not sent from this device can only be put aside." Both teams see "The club removed the scorekeeper" on the match.`,
    verb: "Remove scorekeeper",
  };
}

export function lockConfirm(
  match: DeskMatch,
  locked: boolean,
  timeZone: string,
): ScoringConfirm {
  const keeper = match.scorekeeper;
  const displaced =
    locked && keeper && keeper.capacity !== "staff"
      ? `${capital(scorekeeperView(keeper, timeZone).who)} is removed as scorekeeper and gets one notice; their score sheet says "The club locked this match to its own staff. Entries not sent from this device can only be put aside."`
      : locked
        ? "Nobody is removed."
        : "Nobody is told.";
  return locked
    ? {
        title: `Lock ${match.label} to staff?`,
        description: `${matchTitle(match)}: ${versusWords(match)}. Only club staff can keep its score, whatever the event allows.`,
        affected: `${displaced} Anyone else who tries is told "The club has locked this match: only club staff keep its score."`,
        verb: "Lock to staff",
      }
    : {
        title: `Open ${match.label} to the event's scorekeepers?`,
        description: `${matchTitle(match)}: ${versusWords(match)}. The event's "Who may keep score" applies to it again.`,
        affected: displaced,
        verb: "Remove the lock",
      };
}

export function overrideConfirm(
  match: DeskMatch,
  score: readonly [number, number],
  timeZone: string,
): ScoringConfirm {
  const keeper = match.scorekeeper
    ? scorekeeperView(match.scorekeeper, timeZone)
    : undefined;
  return {
    title: `Set the set in play to ${score[0]}–${score[1]}?`,
    description: `${sideWords(match.sideA)} ${score[0]}, ${sideWords(match.sideB)} ${score[1]}. It goes in the point log in your name with your reason; earlier sets stay as they are.`,
    affected: keeper
      ? `${capital(keeper.who)} keeps their turn: their score sheet reloads at the new score. Both teams see "The club changed the score" on the match; nobody is sent a message.`
      : 'Both teams see "The club changed the score" on the match; nobody is sent a message.',
    verb: "Override score",
  };
}

/** The last points won, newest first: "Noa Williams / Kai Brooks, 3:41 PM". */
export function pointLines(
  points: MatchPoints,
  match: DeskMatch,
  timeZone: string,
): readonly { readonly key: string; readonly words: string }[] {
  return [...points].reverse().map((point, index) => ({
    key: `${point.at}:${index}`,
    words: `${sideWords(point.winner === "A" ? match.sideA : match.sideB)}${timeWords(point.at, timeZone) ? `, ${timeWords(point.at, timeZone)}` : ""}`,
  }));
}

/* ─────────────── Keeping score from the desk (LIVE-FINISH) ─────────────── */

/** "1 of 1 taken" under a team's Timeout button. */
export function timeoutWords(taken: number, allowed: number): string {
  return taken === 0
    ? `${allowed} left this set`
    : `${Math.min(taken, allowed)} of ${allowed} taken`;
}

export type ScoreEntryKind = "point" | "timeout" | "undo" | "end-set";

/** What the desk says once an entry is in the point log. */
export function entrySaid(
  entry:
    | { readonly kind: "point" | "timeout"; readonly team: string }
    | { readonly kind: "undo" | "end-set" },
  sets: readonly (readonly [number, number])[],
): string {
  const index = Math.max(0, sets.length - 1);
  const set = sets[index] ?? ([0, 0] as const);
  const score = `Set ${index + 1}: ${set[0]}–${set[1]}.`;
  switch (entry.kind) {
    case "point":
      return `Point for ${entry.team}. ${score}`;
    case "timeout":
      return `Timeout, ${entry.team}. It is in the point log; the score did not change.`;
    case "undo":
      return `The last entry was taken back. ${score}`;
    case "end-set":
      return `The set was closed. ${score}`;
  }
}

export interface EndMatchWords {
  /** "21–17, 21–19". */
  readonly score: string;
  readonly headline: string;
  /** Who goes where, one sentence a later match. */
  readonly advances: readonly string[];
  readonly blocked: readonly string[];
  readonly stands: string;
}

/**
 * The end of a match kept point by point, before it is recorded: the final
 * score, who wins, and where each team goes (the server's preview).
 */
export function endMatchWords(
  preview: EndMatchPreview,
  match: DeskMatch,
): EndMatchWords {
  const score = preview.score.sets
    .filter((set) => set.a + set.b > 0)
    .map((set) => `${set.a}–${set.b}`)
    .join(", ");
  const winner =
    preview.winnerTeamId === match.sideA.team?.id
      ? sideWords(match.sideA)
      : preview.winnerTeamId === match.sideB.team?.id
        ? sideWords(match.sideB)
        : preview.score.winner === "A"
          ? sideWords(match.sideA)
          : preview.score.winner === "B"
            ? sideWords(match.sideB)
            : undefined;
  return {
    score,
    headline: !preview.endsMatch
      ? "This does not end the match."
      : winner
        ? `${winner} win ${match.label}.`
        : `${match.label} ends at this score.`,
    advances: (preview.downstream ?? []).map((change) => {
      const pair = `${teamOr(change.after.teamA)} v ${teamOr(change.after.teamB)}`;
      return change.change === "teams-cleared"
        ? `${change.match.label} goes back to waiting for its teams.`
        : `${change.match.label} becomes ${pair}.`;
    }),
    blocked: (preview.blocked ?? []).map((entry) =>
      entry.reason === "started"
        ? `${entry.match.label} has already started with other teams.`
        : `${entry.match.label} has already been played with other teams.`,
    ),
    stands: preview.standsAtOnce
      ? "Club staff keep this score, so the result stands at once and the bracket moves."
      : "The result waits for the other team or the desk before the bracket moves.",
  };
}

/* ───────────────────────────── Refusals ───────────────────────────── */

export type LiveAction =
  | "scoring"
  | "score-access"
  | "officiating"
  | "correction"
  | "entry-access"
  | "non-member"
  | "finish"
  | "confirm"
  | "reopen"
  | "unpublish"
  | "prizes"
  | "award"
  | "streams"
  | "publish-schedule"
  | "spectator-courts"
  | "read";

/** The server's own sentences a person should read as they are. */
const SERVER_WORDS: readonly RegExp[] = [
  /is keeping score of this match/,
  /locked this match/,
  /only club staff keep score/,
  /kept by the players in the match/,
  /must be an adult/,
  /cannot be scored now/,
  /event is finished/,
  /took over scoring/,
  /your other device/,
  /Record its result instead/,
  /Choose for each such match/,
  /changed since you reviewed/,
  /Reopen the results/,
  /earlier draw/,
  /current memberships/,
  /still in play/,
  /have not been played|has not been played/,
  /can be marked finished/,
  /before confirming its results/,
  /need a decision first|needs a decision first/,
  /owner can reopen/,
  /nothing to reopen/,
  /cannot be unpublished/,
  /can be unpublished/,
  /adult divisions only/,
  /juniors event/,
  /add up to|adds up to|without a gap|overlap/i,
  /no longer stands/,
  /already marked paid|marked paid/,
  /for the people who run the event/,
];

const ROLE_WORDS: Readonly<Record<LiveAction, string>> = {
  scoring:
    "Your role can't take over, lock or override scoring. The club's owner, a director or a manager can.",
  "score-access":
    "Your role can't change who may keep score. The club's owner or a director can.",
  officiating:
    "Your role can't assign an officiating team. The club's owner or a director can.",
  correction:
    "Your role can't correct a result. The club's owner, a director or a manager can.",
  "entry-access":
    "Your role can't change who can enter. The club's owner or a director can.",
  "non-member":
    "Your role can't let a non-member enter. The club's owner or a director can.",
  finish:
    "Your role can't finish this event. The club's owner, a director or a manager can.",
  confirm:
    "Your role can't confirm results. The club's owner, a director or a manager can.",
  reopen: "Only the club's owner can reopen confirmed results.",
  unpublish:
    "Your role can't unpublish this event. The club's owner or a director can.",
  prizes:
    "Your role can't set prize money. The club's owner or a director can.",
  award:
    "Your role can't change prize awards. The club's owner or a director can.",
  streams:
    "Your role can't change streams. The club's owner, a director, a manager or the front desk can.",
  "publish-schedule":
    "Your role can't publish the schedule. The club's owner or a director can.",
  "spectator-courts":
    "Your role can't change what spectators see. The club's owner or a director can.",
  read: "Your role can't see this. The club's owner can give you access.",
};

const CODE_WORDS: Readonly<Record<string, string>> = {
  CONFLICT:
    "Something changed while you were looking at this. Review it again.",
  PRECONDITION_FAILED: "This can't be done yet.",
  BAD_REQUEST: "Something in this isn't valid. Check it and try again.",
  NOT_FOUND: "This is no longer here. It may have been changed or removed.",
  TOO_MANY_REQUESTS: "Too many tries in a short time. Wait a moment.",
  UNAUTHORIZED: "You're signed out. Sign in again.",
};

/** A sentence written for a person, not a validator's list of fields. */
const isSentence = (said: string) =>
  said.length >= 12 &&
  said.length <= 400 &&
  /^[A-Z0-9"']/.test(said) &&
  /[.?!]$/.test(said) &&
  !/[\n{}[\]]/.test(said);

/** Codes whose message the live services write for the person to read. */
const SAID_CODES = new Set([
  "BAD_REQUEST",
  "CONFLICT",
  "PRECONDITION_FAILED",
  "NOT_FOUND",
]);

/**
 * A refusal in plain words, from the server's code. A refusal for the role
 * (`FORBIDDEN`) says who can do it instead, unless the server's sentence is
 * one of the documented ones ("Prize money is for adult divisions only…").
 * For the other refusals Duna Live writes a sentence for the person, which
 * is shown as it is; a validator's answer or anything else falls back to a
 * sentence for the code. Every one ends by saying nothing was changed.
 */
export function refusalWords(
  action: LiveAction,
  code: string | undefined,
  message?: string,
): string {
  const said = (message ?? "").trim();
  const known =
    said !== "" &&
    (SERVER_WORDS.some((pattern) => pattern.test(said)) ||
      (code !== undefined && SAID_CODES.has(code) && isSentence(said)));
  const words = known
    ? said
    : code === "FORBIDDEN"
      ? ROLE_WORDS[action]
      : ((code ? CODE_WORDS[code] : undefined) ??
        "Something went wrong on our side. Try again.");
  if (action === "read") return words;
  return /Nothing was/.test(words) ? words : `${words} Nothing was changed.`;
}

/* ───────────────────────────── Corrections ───────────────────────────── */

const teamOr = (team: { readonly name: string } | undefined) =>
  team?.name ?? "to be decided";
const pairWords = (pair: {
  readonly teamA?: { readonly name: string };
  readonly teamB?: { readonly name: string };
}) => `${teamOr(pair.teamA)} v ${teamOr(pair.teamB)}`;

const ordinal = (n: number) => {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
};

const STANDING: Readonly<Record<"advances" | "out" | "open", string>> = {
  advances: "advances",
  out: "out",
  open: "still open",
};

const PLAYED: Readonly<Record<"not-started" | "in-play" | "played", string>> = {
  "not-started": "not started",
  "in-play": "in play now",
  played: "already played",
};

const whereWords = (match: DeskMatch, timeZone: string) => {
  const place = [
    match.court?.name,
    match.scheduledAt ? timeWords(match.scheduledAt, timeZone) : undefined,
  ]
    .filter(Boolean)
    .join(", ");
  return place ? ` (${place})` : "";
};

export interface CorrectionWords {
  /** "Mara Lewis / Theo Grant now win Semi-final 1." */
  readonly headline: string;
  /** "Was 21–18, 21–12." */
  readonly was: string;
  /** Pool tables: "Pool A: Team X 1st, advances (was 2nd, out)". */
  readonly standings: readonly string[];
  /** Later matches that change and are not waiting for a choice. */
  readonly downstream: readonly string[];
  /** Later matches in play or played: the director chooses for each. */
  readonly choices: readonly {
    readonly matchId: string;
    readonly title: string;
    readonly words: string;
    readonly replay: string;
    readonly stand: string;
  }[];
  readonly notes: readonly string[];
}

/** The correction preview in sentences, in the order the server gives it. */
export function correctionWords(
  preview: CorrectionPreview,
  timeZone: string,
): CorrectionWords {
  const choosing = new Set(preview.needsChoice.map((entry) => entry.match.id));
  return {
    headline: preview.winnerChanged
      ? `${preview.winner.name} now win ${preview.match.label}.`
      : `${preview.winner.name} still win ${preview.match.label}; only the score changes.`,
    was: `Was ${setsWords(preview.replaces.sets) || (preview.replaces.forfeit ? "a forfeit" : "no score")}.`,
    standings: preview.standings.flatMap((table) =>
      table.rows.map(
        (row) =>
          `${table.pool}: ${row.team.name} ${ordinal(row.after.rank)}, ${STANDING[row.after.standing]} (was ${ordinal(row.before.rank)}, ${STANDING[row.before.standing]}).`,
      ),
    ),
    downstream: preview.downstream
      .filter((change) => !choosing.has(change.match.id))
      .map((change) => {
        const at = whereWords(change.match, timeZone);
        const label = `${change.match.label}${at}`;
        // The director's choice for a match already played says it best.
        if (change.choice === "replay" || change.change === "replayed")
          return `${change.match.label} is played again as ${pairWords(change.after)} (your choice: replay). The played result is set aside and the new match goes in the queue with no court or time.`;
        if (change.choice === "stand" || change.change === "stands")
          return `${change.match.label} keeps its teams and its result, ${pairWords(change.before)} (your choice: let it stand). It is marked "result corrected after play".`;
        switch (change.change) {
          case "teams-set":
            return `${label} becomes ${pairWords(change.after)}.`;
          case "teams-changed":
            return `${label} changes from ${pairWords(change.before)} to ${pairWords(change.after)}. It keeps its court and time.`;
          case "teams-cleared":
            return `${label} goes back to waiting for its teams.`;
          default:
            return `${label} changes.`;
        }
      }),
    choices: preview.needsChoice.map((entry) => ({
      matchId: entry.match.id,
      title: `${entry.match.label}: ${PLAYED[entry.played]}`,
      words: `It was ${entry.played === "in-play" ? "started" : "played"} as ${versusWords(entry.match)}. The corrected result would put ${pairWords(entry.expected)} there.`,
      replay:
        entry.played === "in-play"
          ? `Stop it and play it again as ${pairWords(entry.expected)}. Its scorekeeper's turn ends and the new match goes in the queue.`
          : `Set its result aside and play it again as ${pairWords(entry.expected)}. Whatever it decided after it is undone.`,
      stand:
        'Keep its teams and its result. The bracket goes on from it and this becomes a score correction only; the match is marked "result corrected after play".',
    })),
    notes: [
      ...(preview.ratingWillBeRecomputed
        ? [
            "Duna Rating moved on the earlier result: it is reversed and applied again from the corrected sets.",
          ]
        : []),
      ...(preview.resultsConfirmed
        ? [
            "This event's results are confirmed. Reopen the results before correcting a match.",
          ]
        : []),
      ...(preview.standings.length === 0 &&
      preview.downstream.length === 0 &&
      preview.needsChoice.length === 0
        ? ["No standing and no later match changes."]
        : []),
    ],
  };
}

/**
 * Who a correction tells and what each is told: one notice per person,
 * never the reason to anyone but the two teams.
 */
export function correctionNotifies(
  preview: CorrectionPreview,
  result: { readonly words: string },
  reason: string,
): readonly string[] {
  const others = new Set<string>();
  const own = new Set(
    [preview.match.sideA.team?.id, preview.match.sideB.team?.id].filter(
      Boolean,
    ),
  );
  for (const table of preview.standings)
    for (const row of table.rows)
      if (!own.has(row.team.id)) others.add(row.team.id);
  for (const change of preview.downstream)
    for (const pair of [change.before, change.after])
      for (const team of [pair.teamA, pair.teamB])
        if (team && !own.has(team.id)) others.add(team.id);
  const why = reason.trim() || "the reason you write";
  return [
    `${versusWords(preview.match)}: every player is told "Your result against the other team was corrected to ${result.words} by the club. Reason: ${why}", and what changed in their own day.`,
    ...(others.size
      ? [
          `${plural(others.size, "other team")} whose next match, opponent or pool place changes ${others.size === 1 ? "is" : "are"} told "A corrected result changed your day" with what changed for them. They are not told the reason.`,
        ]
      : ["No other team's day changes, so no other team is told."]),
    "The verified guardian of each junior on those teams gets the same notice, and so do signed-in followers of those teams. Each person gets one notice.",
    'Public pages show a small "corrected" mark with the time, never the reason.',
  ];
}

/** One line of the corrections log. */
export function correctionLogWords(
  entry: CorrectionEntry,
  timeZone: string,
): {
  readonly title: string;
  readonly change: string;
  readonly meta: string;
  readonly effects: readonly string[];
} {
  const at = new Date(entry.at);
  const when = Number.isNaN(at.getTime())
    ? ""
    : new Intl.DateTimeFormat("en-US", {
        timeZone,
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(at);
  const score = (value: CorrectionEntry["before"]) =>
    setsWords(value.sets) || (value.forfeit ? "Forfeit" : "No score");
  const replays = entry.choices.filter(
    (choice) => choice.choice === "replay",
  ).length;
  const stands = entry.choices.length - replays;
  return {
    title: entry.match
      ? `${matchTitle(entry.match)}: ${versusWords(entry.match)}`
      : "A match that is no longer in the draw",
    change: `${score(entry.before)} corrected to ${score(entry.after)}`,
    meta: [entry.correctedBy, when].filter(Boolean).join(", "),
    effects: [
      `${plural(entry.teamsAffected, "team")} told`,
      ...(replays
        ? [`${plural(replays, "later match", "later matches")} replayed`]
        : []),
      ...(stands
        ? [`${plural(stands, "later match", "later matches")} left to stand`]
        : []),
      ...(entry.ratingRecomputed ? ["Duna Rating recomputed"] : []),
      ...(entry.predictionsResettled
        ? [
            `${plural(entry.predictionsResettled, "prediction market")} settled again`,
          ]
        : []),
    ],
  };
}

/* ─────────────────── Finishing and confirming results ─────────────────── */

export interface FinishSection {
  readonly id: "inPlay" | "undecided" | "needsDecision" | "flagged";
  readonly title: string;
  readonly effect: string;
  readonly blocks: "finish" | "confirm" | "decision";
  readonly lines: readonly string[];
}

const matchLine = (match: DeskMatch) =>
  `${matchTitle(match)}: ${versusWords(match)}`;

/** What blocks finishing, what needs a decision, what blocks confirming. */
export function finishSections(
  preview: Pick<
    FinishPreview,
    "inPlay" | "undecided" | "needsDecision" | "flagged"
  >,
): readonly FinishSection[] {
  const all: readonly FinishSection[] = [
    {
      id: "inPlay",
      title: `${plural(preview.inPlay.length, "match is", "matches are")} still in play`,
      effect: "End or stop each one on the desk before finishing the event.",
      blocks: "finish",
      lines: preview.inPlay.map(matchLine),
    },
    {
      id: "undecided",
      title: `${plural(preview.undecided.length, "match was", "matches were")} never played`,
      effect:
        "Finishing leaves them unplayed. Their teams get no final place and no prize.",
      blocks: "decision",
      lines: preview.undecided.map(matchLine),
    },
    {
      id: "needsDecision",
      title: `${plural(preview.needsDecision.length, "result needs", "results need")} a decision`,
      effect:
        "A reported score nobody confirmed, a dispute or a stopped match. Decide each on the desk before confirming results.",
      blocks: "confirm",
      lines: preview.needsDecision.map(matchLine),
    },
    {
      id: "flagged",
      title: `${plural(preview.flagged.length, "result is", "results are")} flagged as wrong`,
      effect:
        "A player flagged it and nobody has ruled. Rule on each before confirming results.",
      blocks: "confirm",
      lines: preview.flagged.map(matchLine),
    },
  ];
  return all.filter((section) => section.lines.length > 0);
}

export function placeWords(place: number, tied: boolean): string {
  return `${ordinal(place)}${tied ? " (shared)" : ""}`;
}

/** What one entrant is told when results are confirmed. */
export function placingNotice(
  place: number,
  tied: boolean,
  division: string,
): string {
  return `Results are confirmed. You finished ${placeWords(place, tied)} in ${division}.`;
}

export const PHASE_WORDS: Readonly<
  Record<EventPhase, { readonly label: string; readonly detail: string }>
> = {
  upcoming: { label: "Not started", detail: "The event has not gone live." },
  live: { label: "Live", detail: "Play is in progress." },
  finished: {
    label: "Finished, results open",
    detail:
      "Scoring and court calls have stopped. Results can still be recorded and corrected until they are confirmed.",
  },
  confirmed: {
    label: "Results confirmed",
    detail:
      "Results are locked and final placings are stored. A correction needs the owner to reopen them first.",
  },
};

/* ───────────────────────────── Prize money ───────────────────────────── */

/** "1st", "3rd–4th". */
export function placeRangeWords(from: number, to: number): string {
  return to > from ? `${ordinal(from)}–${ordinal(to)}` : ordinal(from);
}

const percentOf = (bps: number) =>
  `${(bps / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

export const PRIZE_MODE_WORDS: Readonly<Record<PrizeDivision["mode"], string>> =
  {
    none: "No prize money",
    fixed: "Fixed amounts per place",
    percent_of_fees: "A percentage of this division's entry fees",
  };

export interface PrizeTableView {
  readonly rows: readonly {
    readonly key: string;
    readonly place: string;
    /** As the server gave it, per team finishing in the row. */
    readonly amount: string;
    readonly share?: string;
  }[];
  /** "Prize pool $720.00". */
  readonly pool: string;
  /** "Projected at 12 entries" / "Fixed at 12 entries". Exactly the server's count. */
  readonly basis?: string;
  /** "60% of entry fees". */
  readonly share?: string;
}

/** A division's published prize table, every number as the server gave it. */
export function prizeTableView(division: PrizeDivision): PrizeTableView {
  return {
    rows: division.table.map((row) => ({
      key: `${row.from}-${row.to}`,
      place: placeRangeWords(row.from, row.to),
      amount: formatMoney(row.amountMinor, division.currency),
      ...(row.shareBps !== undefined ? { share: percentOf(row.shareBps) } : {}),
    })),
    pool: formatMoney(division.poolMinor, division.currency),
    ...(division.basis
      ? {
          basis:
            division.basis === "projected"
              ? `Projected at ${plural(division.entries ?? 0, "entry", "entries")}`
              : `Fixed at ${plural(division.entries ?? 0, "entry", "entries")}`,
        }
      : {}),
    ...(division.poolShareBps !== undefined
      ? { share: `${percentOf(division.poolShareBps)} of entry fees` }
      : {}),
  };
}

/** Said beside a total that is still a projection. */
export const PROJECTED_TOTAL_WORDS =
  "Projected: it moves with entries until registration closes.";

/** The event's total prize pool, as the server gave it; absent when it gave none. */
export function prizeTotalWords(total: Prizes["total"]): string | undefined {
  if (!total) return undefined;
  return formatMoney(total.poolMinor, total.currency);
}

export const AWARD_STATUS: Readonly<
  Record<
    PrizeAward["status"],
    { readonly label: string; readonly tone: "neutral" | "ok" | "warn" }
  >
> = {
  owed: { label: "Owed", tone: "warn" },
  marked_paid: { label: "Marked paid", tone: "ok" },
  void: { label: "No longer stands", tone: "neutral" },
};

export interface AwardView {
  readonly id: string;
  readonly team: string;
  readonly place: string;
  readonly amount: string;
  readonly status: (typeof AWARD_STATUS)[PrizeAward["status"]];
  readonly split: readonly {
    readonly personId: string;
    readonly name: string;
    readonly amount: string;
    readonly amountMinor: number;
  }[];
  readonly paid?: string;
  readonly note?: string;
  readonly canEdit: boolean;
}

/** One award as the panel draws it. */
export function awardView(award: PrizeAward, timeZone: string): AwardView {
  const at = award.markedPaid ? new Date(award.markedPaid.at) : undefined;
  const when =
    at && !Number.isNaN(at.getTime())
      ? new Intl.DateTimeFormat("en-US", {
          timeZone,
          month: "short",
          day: "numeric",
        }).format(at)
      : "";
  return {
    id: award.id,
    team: award.team.name,
    place: ordinal(award.place),
    amount: formatMoney(award.amountMinor, award.currency),
    status: AWARD_STATUS[award.status],
    split: award.split.map((share) => ({
      personId: share.personId,
      name: share.name,
      amount: formatMoney(share.amountMinor, award.currency),
      amountMinor: share.amountMinor,
    })),
    ...(award.markedPaid
      ? {
          paid: [
            award.markedPaid.how ? `"${award.markedPaid.how}"` : undefined,
            award.markedPaid.by ? `by ${award.markedPaid.by}` : undefined,
            when,
          ]
            .filter(Boolean)
            .join(", "),
        }
      : {}),
    ...(award.paidBeforeCorrection
      ? {
          note: "Marked paid before the results were corrected. Settle the difference with the team yourself: Duna collects nothing back.",
        }
      : award.splitEdited
        ? { note: "The split was edited by the club." }
        : {}),
    canEdit: award.status === "owed",
  };
}

/** A split is valid when it adds up to the award exactly (the server's rule). */
export function splitProblem(
  award: Pick<PrizeAward, "amountMinor" | "currency">,
  parts: readonly (number | null)[],
): string | undefined {
  if (parts.some((part) => part === null || part < 0))
    return "Enter an amount for every player.";
  const entered = parts.reduce<number>((sum, part) => sum + (part ?? 0), 0);
  if (entered === award.amountMinor) return undefined;
  return `The players' amounts must add up to the award, ${formatMoney(award.amountMinor, award.currency)}. They add up to ${formatMoney(entered, award.currency)}.`;
}

/** Said wherever prize money shows: Duna moves none of it. */
export const CLUB_PAYS_WORDS =
  "Duna does not pay prize money. The club pays winners itself; marking an award paid records that you did, and moves no money.";
