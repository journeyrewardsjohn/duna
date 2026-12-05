/**
 * Streams on a Duna Live match (STREAMS): the rules, pure. Who may attach a
 * stream, what it is called, the order streams are shown in, and what a
 * viewer is given. The database and the demo both go through these.
 * docs/design/duna-live-streams.md.
 */
import { isAllowedStreamHost, type StreamHostRule } from "@duna/core";

/** The defaults chosen for the owner's open questions. Each is one edit. */
export const STREAM_POLICY = {
  /** Streams showing on one match (live or ended), whoever added them. */
  maximumPerMatch: 8,
  /** Pasted links one person may have on one match. The club is not capped. */
  maximumLinksPerPersonPerMatch: 2,
  /** Duna cameras one person may run on one match (several angles). */
  maximumCapturesPerPersonPerMatch: 4,
  /** A second-camera join token lasts this long. */
  joinTokenMinutes: 15,
  /** Join tokens one person may hold open on one match. */
  maximumJoinTokensPerPersonPerMatch: 3,
  /**
   * A live Duna camera (`duna_capture`, recording or broadcasting) not
   * touched by its recorder for this long reads as "lost signal": not live,
   * but it comes back with the next touch. The recorder touches every 60
   * seconds (`touchStream`). Nothing is written for it.
   */
  captureStaleMinutes: 5,
  /** Quiet for this long, a camera is ended for good: a touch no longer revives it. */
  captureDeadHours: 6,
  /** This many different viewers reporting a stream hides it for review. */
  reportsToHide: 3,
  labelMaximum: 40,
  /** A club that never chose: the club, players, guardians and Premium. */
  defaultSetting: "on",
} as const;

export type StreamSetting = "on" | "club_only" | "off";
export type StreamRelation =
  "club" | "participant" | "guardian_of_participant" | "fan";
export type StreamSourceKind = "link" | "duna_capture";
/** `lost` is never stored: a live camera that went quiet reads so. */
export type StreamStatus = "live" | "lost" | "ended" | "removed";
export type StreamReportReason =
  "not_this_match" | "inappropriate" | "not_working" | "other";

/** A stored stream, as the table and the demo hold it. */
export interface StreamRow {
  readonly id: string;
  readonly organizationId: string;
  readonly sessionId: string;
  readonly matchId: string;
  readonly addedByPersonId: string;
  readonly relation: string;
  readonly sourceKind: string;
  readonly linkUrl: string | null;
  readonly linkHost: string | null;
  readonly captureRef: string | null;
  readonly captureLiveInputRef: string | null;
  readonly invitedByPersonId: string | null;
  readonly invitedRelation: string | null;
  readonly deviceLabel: string | null;
  readonly label: string | null;
  readonly status: string;
  readonly hiddenAt: Date | null;
  readonly endedAt: Date | null;
  readonly removedAt: Date | null;
  readonly removedByPersonId: string | null;
  /** `duna_capture`: the recorder's last touch. Absent on older rows and demos. */
  readonly captureTouchedAt?: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** The person who added a stream, as far as a label needs them. */
export interface StreamPerson {
  readonly givenName?: string | null;
  readonly familyName?: string | null;
  readonly displayName: string;
  /** "Hide me from event search": never named in public. */
  readonly hidden?: boolean;
}

const lastHeard = (row: StreamRow) =>
  (row.captureTouchedAt ?? row.createdAt).getTime();

/**
 * When a live Duna camera stops counting as live: its last touch (or the
 * moment it joined) plus STREAM_POLICY.captureStaleMinutes. Undefined for a
 * link and for a camera that is not live.
 */
export function captureStaleAt(row: StreamRow): Date | undefined {
  if (row.sourceKind !== "duna_capture" || row.status !== "live")
    return undefined;
  return new Date(lastHeard(row) + STREAM_POLICY.captureStaleMinutes * 60_000);
}

/**
 * A live Duna camera nobody has heard from for five minutes: it reads as
 * "lost signal" until its recorder touches it again.
 */
export function isStaleCapture(row: StreamRow, now: Date): boolean {
  const at = captureStaleAt(row);
  return at !== undefined && at.getTime() <= now.getTime();
}

/** Quiet for STREAM_POLICY.captureDeadHours: ended for good. */
export function isDeadCapture(row: StreamRow, now: Date): boolean {
  return (
    captureStaleAt(row) !== undefined &&
    lastHeard(row) + STREAM_POLICY.captureDeadHours * 3_600_000 <= now.getTime()
  );
}

/**
 * The rows as they read at `now`. A camera that went quiet reads `lost`
 * (stored as live: the next touch brings it back); one quiet for six hours
 * reads `ended` at the moment it went quiet. Every reader goes through
 * this, so the answer never depends on what was written.
 */
export function settleStaleCaptures<T extends StreamRow>(
  rows: readonly T[],
  now: Date,
): T[] {
  return rows.map((row) =>
    isDeadCapture(row, now)
      ? { ...row, status: "ended", endedAt: captureStaleAt(row)! }
      : isStaleCapture(row, now)
        ? { ...row, status: "lost" }
        : row,
  );
}

/**
 * The relation the server records. The club comes first: a staff member of
 * the club who also plays adds the club's stream. `club` is any active
 * staff member of the event's club (a coach and a scorer included).
 */
export function relationOf(facts: {
  readonly club: boolean;
  readonly participant: boolean;
  readonly guardian: boolean;
}): StreamRelation {
  if (facts.club) return "club";
  if (facts.participant) return "participant";
  if (facts.guardian) return "guardian_of_participant";
  return "fan";
}

export const streamRefusals = [
  "streams_off",
  "club_only",
  "premium_required",
  "event_not_open",
  "match_limit",
  "person_limit",
  "duplicate",
  "link_refused",
  "capture_not_available",
  "capture_not_yours",
  "join_token_invalid",
  "adult_required",
] as const;
export type StreamRefusal = (typeof streamRefusals)[number];

export const STREAM_REFUSALS: Readonly<
  Record<Exclude<StreamRefusal, "link_refused">, string>
> = {
  streams_off: "Streams are off for this event.",
  club_only:
    "Community streams are off for this event: only the club adds streams.",
  premium_required:
    "Players in this match, their guardians and the club's staff can add a stream. Anyone else needs Duna Premium, so the club knows who added it.",
  event_not_open: "Streams can't be added to this event now.",
  match_limit: `This match already has ${STREAM_POLICY.maximumPerMatch} streams, which is the limit.`,
  person_limit: `You already have ${STREAM_POLICY.maximumLinksPerPersonPerMatch} streams on this match, which is the limit. Remove one to add another.`,
  duplicate: "That stream is already on this match.",
  capture_not_available:
    "Filming with Duna can't be attached to a match from here yet.",
  capture_not_yours: "That recording isn't yours to attach.",
  join_token_invalid:
    "That second-camera code has expired or was withdrawn. Ask for a new one.",
  adult_required:
    "A second camera on a junior match needs an adult's Duna account.",
};

/**
 * Why this person cannot attach a stream of this kind now, or undefined.
 * `premium` is only read for a fan.
 */
export function attachRefusal(input: {
  readonly setting: StreamSetting;
  readonly relation: StreamRelation;
  readonly premium: boolean;
  readonly eventOpen: boolean;
  /** Streams on the match that are not removed. */
  readonly onMatch: number;
  /** This person's streams of this kind on the match that are not removed. */
  readonly ownOfKind: number;
  readonly source: StreamSourceKind;
  /**
   * Club staff who run the event (`sessions:write`) are not capped per
   * person. Other staff add as the club and keep the per-person cap.
   */
  readonly uncapped: boolean;
  /**
   * A second camera joined with a token: the relation of the person who
   * minted it. That person vouches, so Premium is not asked for.
   */
  readonly invitedRelation?: Exclude<StreamRelation, "fan">;
}):
  | "event_not_open"
  | "streams_off"
  | "club_only"
  | "premium_required"
  | "match_limit"
  | "person_limit"
  | undefined {
  if (!input.eventOpen) return "event_not_open";
  if (input.setting === "off") return "streams_off";
  const standing = input.invitedRelation ?? input.relation;
  if (input.setting === "club_only" && standing !== "club") return "club_only";
  if (standing === "fan" && !input.premium) return "premium_required";
  if (input.onMatch >= STREAM_POLICY.maximumPerMatch) return "match_limit";
  if (!(input.relation === "club" && input.uncapped)) {
    const cap =
      input.source === "duna_capture"
        ? STREAM_POLICY.maximumCapturesPerPersonPerMatch
        : STREAM_POLICY.maximumLinksPerPersonPerMatch;
    if (input.ownOfKind >= cap) return "person_limit";
  }
  return undefined;
}

/** "Mara L.": how a person who added a stream is named in public. */
export function shortName(person: StreamPerson): string {
  const words = person.displayName.trim().split(/\s+/);
  const first = (person.givenName ?? "").trim() || words[0] || "";
  const last =
    (person.familyName ?? "").trim() ||
    (words.length > 1 ? (words.at(-1) ?? "") : "");
  return `${first}${last ? ` ${last[0]!.toUpperCase()}.` : ""}`.trim();
}

/** The relation a stream is ordered and labelled by. */
export function standingRelation(row: StreamRow): StreamRelation {
  return (row.invitedRelation ?? row.relation) as StreamRelation;
}

/**
 * "Second camera, invited by the club" / "… by Mara L.": a camera that
 * joined with a token is named by who invited it, never as a Fan video.
 */
export function invitedByline(
  deviceLabel: string | null | undefined,
  invitedRelation: StreamRelation,
  inviter: StreamPerson | undefined,
  audience: "public" | "staff",
): string {
  const camera = deviceLabel?.trim() || "Second camera";
  if (invitedRelation === "club") {
    return audience === "staff" && inviter
      ? `${camera}, invited by the club (${inviter.displayName})`
      : `${camera}, invited by the club`;
  }
  const name =
    inviter && (audience === "staff" || !inviter.hidden)
      ? audience === "staff"
        ? inviter.displayName
        : shortName(inviter)
      : undefined;
  return `${camera}, invited by ${name ?? "a player in this match"}`;
}

/**
 * The line under a stream. The club is never a named person in public; a
 * fan's stream always says "Fan video"; a person hidden from event search
 * is not named. Nothing here says which player a guardian belongs to.
 */
export function streamByline(
  relation: StreamRelation,
  person: StreamPerson | undefined,
  audience: "public" | "staff",
): string {
  const name =
    person && (audience === "staff" || !person.hidden)
      ? audience === "staff"
        ? person.displayName
        : shortName(person)
      : undefined;
  switch (relation) {
    case "club":
      return audience === "staff" && name
        ? `From the club (${name})`
        : "From the club";
    case "participant":
      return name ? `From ${name} (playing)` : "From a player in this match";
    case "guardian_of_participant":
      return name ? `From ${name} (family)` : "From a player's family";
    case "fan":
      return name ? `Fan video from ${name}` : "Fan video";
  }
}

const GROUP: Readonly<Record<StreamRelation, number>> = {
  club: 0,
  participant: 1,
  guardian_of_participant: 1,
  fan: 2,
};

/**
 * Display order: streams still live before ended ones; then the club, then
 * players and guardians, then Fan videos; newest first within a group.
 */
export function orderStreams<T extends StreamRow>(rows: readonly T[]): T[] {
  // Live first, then a camera that lost its signal, then recordings.
  const live = (row: StreamRow) =>
    row.status === "live" ? 0 : row.status === "lost" ? 1 : 2;
  return [...rows].sort(
    (a, b) =>
      live(a) - live(b) ||
      GROUP[standingRelation(a)] - GROUP[standingRelation(b)] ||
      b.createdAt.getTime() - a.createdAt.getTime() ||
      a.id.localeCompare(b.id),
  );
}

export type StreamPlay =
  | { readonly mode: "embed"; readonly embedUrl: string; readonly url: string }
  | { readonly mode: "open-outside"; readonly url: string }
  | {
      readonly mode: "duna_capture";
      /** The `videos` row the capture work records into. */
      readonly videoId: string;
      readonly liveInputId?: string;
    };

/**
 * How a stored stream plays now, by today's allow-list, or undefined when
 * its service is no longer accepted (it then stops showing). The embed
 * address is rebuilt from the link every time: none is stored.
 */
export function streamPlay(
  row: StreamRow,
  rules: readonly StreamHostRule[],
): { readonly play: StreamPlay; readonly service?: string } | undefined {
  if (row.sourceKind === "duna_capture") {
    return row.captureRef
      ? {
          play: {
            mode: "duna_capture",
            videoId: row.captureRef,
            ...(row.captureLiveInputRef
              ? { liveInputId: row.captureLiveInputRef }
              : {}),
          },
        }
      : undefined;
  }
  const verdict = isAllowedStreamHost(row.linkUrl, rules);
  if (!verdict.allowed) return undefined;
  return {
    service: verdict.service,
    play:
      verdict.mode === "embed" && verdict.embedUrl
        ? { mode: "embed", embedUrl: verdict.embedUrl, url: verdict.url }
        : { mode: "open-outside", url: verdict.url },
  };
}

/** The byline of a stored stream for this audience. */
export function bylineOf(
  row: StreamRow,
  people: ReadonlyMap<string, StreamPerson>,
  audience: "public" | "staff",
): string {
  return row.invitedByPersonId
    ? invitedByline(
        row.deviceLabel,
        standingRelation(row),
        people.get(row.invitedByPersonId),
        audience,
      )
    : streamByline(
        row.relation as StreamRelation,
        people.get(row.addedByPersonId),
        audience,
      );
}

export interface PublicStream {
  readonly id: string;
  readonly matchId: string;
  readonly source: StreamSourceKind;
  readonly relation: StreamRelation;
  /** Shown as "Fan video" everywhere, after every other stream. */
  readonly fan: boolean;
  /** A second camera that joined with a token. */
  readonly invited: boolean;
  readonly byline: string;
  readonly service?: string;
  readonly label?: string;
  readonly deviceLabel?: string;
  /** `lost`: a Duna camera that stopped answering; it may come back. */
  readonly status: "live" | "lost" | "ended";
  readonly addedAt: string;
  readonly endedAt?: string;
  readonly play: StreamPlay;
}

/** Whether a viewer who is not the club is shown this stream at all. */
export function streamShows(row: StreamRow, setting: StreamSetting): boolean {
  if (setting === "off") return false;
  // An invited camera has its inviter's standing, as when it was attached.
  if (setting === "club_only" && standingRelation(row) !== "club") return false;
  return row.status !== "removed" && !row.hiddenAt;
}

/** The streams of a match as anyone may see them, in display order. */
export function publicStreams(input: {
  readonly rows: readonly StreamRow[];
  readonly setting: StreamSetting;
  readonly rules: readonly StreamHostRule[];
  readonly people: ReadonlyMap<string, StreamPerson>;
  /**
   * Adders of Fan streams whose Premium is not active now (`fanAdders` lists
   * whom to ask). A Fan stream shows only while its adder holds Premium, as
   * its video plays only then (F20).
   */
  readonly fansWithoutPremium?: ReadonlySet<string>;
}): PublicStream[] {
  return orderStreams(
    input.rows.filter(
      (row) =>
        streamShows(row, input.setting) &&
        !(
          standingRelation(row) === "fan" &&
          input.fansWithoutPremium?.has(row.addedByPersonId)
        ),
    ),
  ).flatMap((row) => {
    const playing = streamPlay(row, input.rules);
    if (!playing) return [];
    const relation = standingRelation(row);
    return [
      {
        id: row.id,
        matchId: row.matchId,
        source: row.sourceKind as StreamSourceKind,
        relation,
        fan: relation === "fan",
        invited: Boolean(row.invitedByPersonId),
        byline: bylineOf(row, input.people, "public"),
        ...(playing.service ? { service: playing.service } : {}),
        ...(row.label ? { label: row.label } : {}),
        ...(row.deviceLabel ? { deviceLabel: row.deviceLabel } : {}),
        status:
          row.status === "ended"
            ? ("ended" as const)
            : row.status === "lost"
              ? ("lost" as const)
              : ("live" as const),
        addedAt: row.createdAt.toISOString(),
        ...(row.endedAt ? { endedAt: row.endedAt.toISOString() } : {}),
        play: playing.play,
      },
    ];
  });
}

/** The people whose Premium decides whether their Fan stream is listed. */
export function fanAdders(rows: readonly StreamRow[]): string[] {
  return [
    ...new Set(
      rows
        .filter((row) => standingRelation(row) === "fan")
        .map((row) => row.addedByPersonId),
    ),
  ];
}

/**
 * A label a person typed: plain text on one line. Control characters become
 * spaces; an empty label is no label.
 */
export function cleanStreamLabel(value: string | undefined): string | null {
  const cleaned = (value ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, STREAM_POLICY.labelMaximum);
  return cleaned || null;
}
