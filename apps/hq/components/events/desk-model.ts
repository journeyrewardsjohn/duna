/**
 * The event-day desk's pure part (H-LIVE): how the answer of
 * `operator.live.eventDesk` becomes the three columns of the approved board
 * (waiting for a court, the courts, the selected court), and the words every
 * confirmation says about who is affected. No React, no server: the tests
 * pin what a director reads before pressing a button.
 *
 * Nothing here is money: the desk answer carries none, for any role.
 */
import type { AppRouter, EventDeskArrivals } from "@duna/api";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";

type LiveOut = inferRouterOutputs<AppRouter>["operator"]["live"];
type LiveIn = inferRouterInputs<AppRouter>["operator"]["live"];

export type DeskData = LiveOut["eventDesk"];
export type DeskMatch = DeskData["queue"][number]["match"];
export type DeskCourt = DeskData["courts"][number];
export type DeskQueueEntry = DeskData["queue"][number];
export type DeskPlayer = LiveOut["eventPlayers"]["results"][number];
export type DeskPreview = LiveOut["recordMatchResultPreview"];
export type DeskResult = LiveOut["recordMatchResult"];
export type DeskResultInput = LiveIn["recordMatchResultPreview"]["result"];
export type DeskCall = LiveOut["callTeamsToCourt"] & {
  readonly matchId: string;
};

export type Tone = "neutral" | "live" | "ok" | "warn";

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

export function timeWords(instant: string, timeZone: string): string {
  const date = new Date(instant);
  // A time the server could not have sent is left out, never thrown on.
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

/** "Court 7" is drawn as its number; any other name is kept whole. */
export function courtNumber(name: string): string {
  return name.replace(/^court\s+/i, "").trim() || name;
}

/** A side in words: the team, or what it is waiting for. */
export function sideWords(side: DeskMatch["sideA"]): string {
  return side.team?.name ?? side.awaiting ?? "Bye";
}

export function versusWords(match: DeskMatch): string {
  if (match.heat)
    return match.heat.teams.map((team) => team.name).join(", ") || match.label;
  return `${sideWords(match.sideA)} v ${sideWords(match.sideB)}`;
}

/** "Men's Open · Quarter-final 2". */
export function matchTitle(match: DeskMatch): string {
  return `${match.divisionName} · ${match.label}`;
}

/** The score as sets, "21–17, 18–16"; empty before a point is played. */
export function scoreWords(match: DeskMatch): string {
  return (match.score?.sets ?? []).map(([a, b]) => `${a}–${b}`).join(", ");
}

const STATE_WORDS: Readonly<
  Record<DeskMatch["state"], { readonly label: string; readonly tone: Tone }>
> = {
  waiting: { label: "Waiting on a result", tone: "neutral" },
  ready: { label: "Up next", tone: "neutral" },
  called: { label: "Called", tone: "ok" },
  live: { label: "Live", tone: "live" },
  stopped: { label: "Stopped", tone: "warn" },
  "result-pending": { label: "Score to confirm", tone: "warn" },
  disputed: { label: "Score disputed", tone: "warn" },
  decided: { label: "Final", tone: "ok" },
  walkover: { label: "Walkover", tone: "neutral" },
  "not-needed": { label: "Not needed", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

/** A match's state in words. Only play in progress is `live` (Solar). */
export function matchStatus(match: DeskMatch): {
  readonly label: string;
  readonly tone: Tone;
} {
  if (match.state === "live") {
    const set = (match.score?.sets.length ?? 0) || 1;
    return { label: `Live, set ${set}`, tone: "live" };
  }
  if (
    match.delayedMinutes &&
    (match.state === "ready" || match.state === "waiting")
  )
    return { label: `Delayed ${match.delayedMinutes} min`, tone: "warn" };
  return STATE_WORDS[match.state];
}

export type CourtLook = "live" | "next" | "open" | "delayed";

export interface CourtView {
  readonly id: string;
  readonly name: string;
  readonly number: string;
  readonly look: CourtLook;
  readonly status: { readonly label: string; readonly tone: Tone };
  /** The match the court's panel is about: on it now, else up next. */
  readonly match?: DeskMatch;
  readonly teams: readonly {
    readonly name: string;
    readonly score?: number;
  }[];
  readonly note: string;
  /** One sentence for a screen reader and the phone list. */
  readonly sentence: string;
}

/** One court as the board draws it: live, up next, open or delayed. */
export function courtView(court: DeskCourt, timeZone: string): CourtView {
  const base = {
    id: court.court.id,
    name: court.court.name,
    number: courtNumber(court.court.name),
  };
  const match = court.now ?? court.next;
  if (!match) {
    return {
      ...base,
      look: "open",
      status: { label: "Open", tone: "neutral" },
      teams: [],
      note: "Free now",
      sentence: `${court.court.name} is open.`,
    };
  }
  const status = matchStatus(match);
  const onCourt = Boolean(court.now);
  const lastSet = match.score?.sets.at(-1);
  const delayed = !onCourt && Boolean(match.delayedMinutes);
  const teams = match.heat
    ? match.heat.teams.slice(0, 2).map((team) => ({ name: team.name }))
    : [
        {
          name: sideWords(match.sideA),
          ...(onCourt && lastSet ? { score: lastSet[0] } : {}),
        },
        {
          name: sideWords(match.sideB),
          ...(onCourt && lastSet ? { score: lastSet[1] } : {}),
        },
      ];
  const when =
    !onCourt && match.scheduledAt
      ? `, ${timeWords(match.scheduledAt, timeZone)}`
      : "";
  const later = court.later > 0 ? ` · ${court.later} more after` : "";
  return {
    ...base,
    look: onCourt
      ? status.tone === "live"
        ? "live"
        : "next"
      : delayed
        ? "delayed"
        : "next",
    status,
    match,
    teams,
    note: `${matchTitle(match)}${when}${later}`,
    sentence: `${court.court.name}: ${status.label}. ${versusWords(match)}. ${matchTitle(match)}${when}.`,
  };
}

/** "6 live, 3 up next, 6 open, 1 delayed": only the states that exist. */
export function courtCounts(courts: readonly CourtView[]): string {
  const count = (look: CourtLook) =>
    courts.filter((court) => court.look === look).length;
  return (
    [
      [count("live"), "live"],
      [count("next"), "up next"],
      [count("open"), "open"],
      [count("delayed"), "delayed"],
    ] as const
  )
    .filter(([n]) => n > 0)
    .map(([n, word]) => `${n} ${word}`)
    .join(", ");
}

/** Why a queued match is not offered a court yet, or that it is ready. */
export function queueWords(
  entry: DeskQueueEntry,
  desk: Pick<DeskData, "courts" | "queue">,
  timeZone: string,
): string {
  const planned = [
    entry.match.scheduledAt
      ? timeWords(entry.match.scheduledAt, timeZone)
      : undefined,
    entry.match.court ? `on ${entry.match.court.name}` : undefined,
  ]
    .filter(Boolean)
    .join(" ");
  if (entry.free)
    return planned ? `Ready. Planned ${planned}` : "Ready for a court";
  const blocking = entry.waitingOn?.matchId;
  const court = blocking
    ? desk.courts.find((candidate) => candidate.now?.id === blocking)
    : undefined;
  const ahead = blocking
    ? desk.queue.find((candidate) => candidate.match.id === blocking)
    : undefined;
  switch (entry.waitingOn?.reason) {
    case "team-on-court":
      return court
        ? `A team is still playing on ${court.court.name}`
        : "A team is still playing";
    case "team-ahead-in-queue":
      return ahead
        ? `A team plays ${ahead.match.label} first`
        : "A team has an earlier match first";
    case "held":
      return planned ? `Held until ${planned}` : "Held until its new time";
    default:
      return planned ? `Planned ${planned}` : "Waiting";
  }
}

export interface ProposalView {
  readonly matchId: string;
  readonly courtId: string;
  readonly courtName: string;
  /** "Send Men's Open · Quarter-final 3 to Court 5." */
  readonly words: string;
  readonly why: string;
  readonly players: number;
}

/** The proposals Ask Duna shows: each names the match, the court and why. */
export function proposalViews(desk: DeskData): readonly ProposalView[] {
  const cards = new Map(
    desk.queue.map((entry) => [entry.match.id, entry.match]),
  );
  for (const court of desk.courts) {
    if (court.next) cards.set(court.next.id, court.next);
  }
  return desk.proposals.flatMap((proposal) => {
    const match = cards.get(proposal.matchId);
    const court = desk.courts.find(
      (candidate) => candidate.court.id === proposal.courtId,
    );
    if (!match || !court) return [];
    return [
      {
        matchId: match.id,
        courtId: court.court.id,
        courtName: court.court.name,
        words: `Send ${matchTitle(match)} (${versusWords(match)}) to ${court.court.name}.`,
        why:
          proposal.reason === "planned"
            ? "It is planned there and the court is free."
            : "It is first in the queue and the court is free.",
        players: teamCount(match),
      },
    ];
  });
}

/** How many teams a match tells: both sides that are known, or a heat's. */
function teamCount(match: DeskMatch): number {
  if (match.heat) return match.heat.teams.length;
  return [match.sideA.team, match.sideB.team].filter(Boolean).length;
}

/**
 * The free court each ready match is offered: Duna's proposal first, then
 * the courts nobody was offered, in order. No two matches get the same one.
 */
export function queueCourts(
  queue: readonly DeskQueueEntry[],
  proposals: readonly Pick<ProposalView, "matchId" | "courtId" | "courtName">[],
  openCourts: readonly { readonly id: string; readonly name: string }[],
): ReadonlyMap<string, { readonly id: string; readonly name: string }> {
  const offered = new Map<string, { id: string; name: string }>();
  for (const { matchId, courtId, courtName } of proposals)
    offered.set(matchId, { id: courtId, name: courtName });
  const taken = new Set(proposals.map((proposal) => proposal.courtId));
  const left = openCourts.filter((court) => !taken.has(court.id));
  for (const { free, match } of queue) {
    if (!free || offered.has(match.id)) continue;
    const court = left.shift();
    if (!court) break;
    offered.set(match.id, { id: court.id, name: court.name });
  }
  return offered;
}

/** What approving the proposals changes, and who hears about it. */
export function proposalsAffected(proposals: readonly ProposalView[]): string {
  const teams = proposals.reduce((sum, proposal) => sum + proposal.players, 0);
  return `${plural(proposals.length, "match", "matches")} ${proposals.length === 1 ? "moves" : "move"}. The players of ${plural(teams, "team")} are told their court, and the verified guardian of each junior with them.`;
}

/** Who a call to court reaches, before it is sent. */
export function callAffected(matches: readonly DeskMatch[]): string {
  const teams = matches.flatMap((match) =>
    match.heat
      ? match.heat.teams
      : [match.sideA.team, match.sideB.team].flatMap((team) =>
          team ? [team] : [],
        ),
  );
  const names = teams.map((team) => team.name);
  const shown =
    names.length <= 4
      ? names.join(", ")
      : `${names.slice(0, 4).join(", ")} and ${names.length - 4} more`;
  return `Every player of ${shown} gets "Go to ${matches.length === 1 && matches[0]?.court ? matches[0].court.name : "your court"} now", and the verified guardian of each junior. A junior without one is not sent anything.`;
}

/** The matches "Call next matches" would call: on a court, ready, not called. */
export function callable(desk: DeskData): readonly DeskMatch[] {
  return desk.courts.flatMap((court) =>
    !court.now &&
    court.next &&
    court.next.state === "ready" &&
    court.next.court &&
    !court.next.delayedMinutes
      ? [court.next]
      : [],
  );
}

/** What a call did, in the words the director reads afterwards. */
export function callSummary(calls: readonly DeskCall[]): string {
  const total = calls.reduce(
    (sum, call) => ({
      called: sum.called + call.called,
      sent: sum.sent + call.notices.sent,
      notConfigured: sum.notConfigured + call.notices.notConfigured,
      skipped: sum.skipped + call.notices.skipped,
    }),
    { called: 0, sent: 0, notConfigured: 0, skipped: 0 },
  );
  const parts = [`${plural(total.called, "player")} called`];
  if (total.sent) parts.push(`${total.sent} sent`);
  if (total.skipped)
    parts.push(`${total.skipped} not sent (blocked the club or no guardian)`);
  if (total.notConfigured)
    parts.push(
      `${total.notConfigured} recorded only: phone notifications aren't available for your club yet`,
    );
  return `${parts.join(". ")}.`;
}

/* ───────────────────────────── The score ───────────────────────────── */

export type SetScore = readonly [number, number];

/** The sets to send: finished ones only (somebody is ahead). */
export function playedSets(sets: readonly SetScore[]): SetScore[] {
  return sets.filter(([a, b]) => a !== b && (a > 0 || b > 0));
}

/** Where the steppers start: the score so far, or one empty set. */
export function draftSets(match: DeskMatch): SetScore[] {
  const sets = match.score?.sets ?? [];
  return sets.length ? sets.map(([a, b]) => [a, b] as const) : [[0, 0]];
}

export function setsWords(sets: readonly SetScore[]): string {
  return sets.map(([a, b]) => `${a}–${b}`).join(", ");
}

/** A result can be previewed once a set has a winner and both teams exist. */
export function canEnd(match: DeskMatch, sets: readonly SetScore[]): boolean {
  return (
    Boolean(match.sideA.team && match.sideB.team) &&
    !match.heat &&
    playedSets(sets).length > 0
  );
}

export interface PreviewWords {
  readonly headline: string;
  /** One line per later match the result sets, changes or clears. */
  readonly downstream: readonly string[];
  /** Why it cannot be saved, when it cannot. */
  readonly blocked: readonly string[];
  readonly notes: readonly string[];
}

const teamOr = (
  team: { readonly name: string } | undefined,
  fallback = "to be decided",
) => team?.name ?? fallback;

/** The result preview in sentences: who wins and what moves after it. */
export function previewWords(
  preview: DeskPreview,
  timeZone: string,
): PreviewWords {
  const where = (match: DeskMatch) =>
    [
      match.court?.name,
      match.scheduledAt ? timeWords(match.scheduledAt, timeZone) : undefined,
    ]
      .filter(Boolean)
      .join(", ");
  return {
    headline: `${preview.winner.name} ${preview.replaces ? "now win" : "win"} ${preview.match.label}.`,
    downstream: preview.downstream.map((change) => {
      const place = where(change.match);
      const at = place ? ` (${place})` : "";
      const pair = `${teamOr(change.after.teamA)} v ${teamOr(change.after.teamB)}`;
      // A side that was still open and is now filled is the bracket
      // advancing, not a change of teams.
      const kept = (["teamA", "teamB"] as const).every(
        (side) =>
          !change.before[side] ||
          change.before[side]?.id === change.after[side]?.id,
      );
      switch (change.change) {
        case "teams-set":
          return `${change.match.label}${at} becomes ${pair}.`;
        case "teams-changed":
          return kept
            ? `${change.match.label}${at} becomes ${pair}.`
            : `${change.match.label}${at} changes from ${teamOr(change.before.teamA)} v ${teamOr(change.before.teamB)} to ${pair}.`;
        case "teams-cleared":
          return `${change.match.label}${at} goes back to waiting for its teams.`;
      }
    }),
    blocked: preview.blocked.map((entry) =>
      entry.reason === "started"
        ? `${entry.match.label} has already started with the teams from the earlier result.`
        : `${entry.match.label} has already been played with the teams from the earlier result.`,
    ),
    notes: [
      ...(preview.replaces
        ? [
            `This replaces the result that stands (${setsWords(preview.replaces.sets) || "a forfeit"}). Both are kept in the event's history.`,
          ]
        : []),
      ...(preview.ratingAlreadyApplied
        ? [
            "Duna Rating already moved on the earlier result. It is not reversed.",
          ]
        : []),
      ...(preview.downstream.length === 0 && preview.blocked.length === 0
        ? ["No later match changes."]
        : []),
    ],
  };
}

/* ─────────────────────────── Staying current ─────────────────────────── */

export type DeskSync = "loading" | "ready" | "updating" | "offline" | "failed";

/**
 * The desk's state in the board's six: offline wins (the last answer stays,
 * with its time), then a failed poll, then a poll in flight.
 */
export function deskSync(input: {
  readonly online: boolean;
  readonly hasData: boolean;
  readonly polling: boolean;
  readonly failed: boolean;
}): DeskSync {
  if (!input.hasData) return input.failed ? "failed" : "loading";
  if (!input.online) return "offline";
  if (input.failed) return "failed";
  return input.polling ? "updating" : "ready";
}

/** How far the day is behind: the latest planned start that has passed. */
export function minutesBehind(desk: DeskData, nowMs: number): number {
  const late = desk.queue
    .filter((entry) => entry.free && entry.match.scheduledAt)
    .map((entry) => nowMs - Date.parse(entry.match.scheduledAt!))
    .filter((ms) => ms > 0);
  return late.length ? Math.round(Math.max(...late) / 60_000) : 0;
}

/** Which controls a person has. A scorer has their court and nothing else. */
export function deskControls(desk: Pick<DeskData, "scope" | "can">) {
  const whole = desk.scope === "all";
  return {
    queue: whole,
    proposals: whole && desk.can.assignCourts,
    assign: whole && desk.can.assignCourts,
    call: whole && desk.can.callTeams,
    delay: whole && desk.can.delay,
    result: whole && desk.can.recordResults,
    search: whole,
    autoAssign: whole && desk.can.assignCourts,
  } as const;
}

/* ─────────────────────────── Find a player ─────────────────────────── */

/** "On Court 4 now", "Called to Court 9", "Next: 3:40 PM, Court 2". */
export function playerStatusWords(
  status: DeskPlayer["status"],
  timeZone: string,
): { readonly label: string; readonly tone: Tone } {
  const court = status.court?.name;
  const at = status.scheduledAt
    ? timeWords(status.scheduledAt, timeZone)
    : undefined;
  switch (status.kind) {
    case "live":
      return { label: court ? `On ${court} now` : "Playing now", tone: "live" };
    case "called":
      return { label: court ? `Called to ${court}` : "Called", tone: "ok" };
    case "next":
      return {
        label: `Next: ${[at, court].filter(Boolean).join(", ") || "soon"}`,
        tone: "neutral",
      };
    case "waiting":
      return {
        label: status.matchLabel
          ? `Waiting for ${status.matchLabel}`
          : "Waiting for a result",
        tone: "neutral",
      };
    case "done":
      return {
        label: status.place ? `Finished, place ${status.place}` : "Finished",
        tone: "neutral",
      };
    default:
      return { label: "No match yet", tone: "neutral" };
  }
}

/** Whether the player opened their call to court, in words. */
export function callOpenedWords(
  call: DeskPlayer["call"],
  timeZone: string,
): string | undefined {
  if (!call) return undefined;
  return call.openedAt
    ? `Opened the call at ${timeWords(call.openedAt, timeZone)}`
    : `Called at ${timeWords(call.calledAt, timeZone)}, not opened yet`;
}

/* ─────────────────────────── Team arrivals ─────────────────────────── */

type ArrivalDivision = EventDeskArrivals["divisions"][number];
type ArrivalTeam = ArrivalDivision["teams"][number];

/** The teams of a division that are not here yet: the ones a message is for. */
export function missingTeams(
  division: ArrivalDivision,
): readonly ArrivalTeam[] {
  return division.teams.filter((team) => team.state !== "here");
}

/** "3 teams" / "1 team". */
const teamsWords = (count: number) =>
  `${count} ${count === 1 ? "team" : "teams"}`;

/**
 * What the confirmation says before a check-in message is drafted for the
 * missing teams only (LIVE-FINISH): how many teams, which, and that nothing
 * is sent yet. More than 64 teams is more than one Send review takes: the
 * first 64 are drafted and the confirmation says so.
 */
export function missingMessageWords(
  division: Pick<ArrivalDivision, "name">,
  missing: readonly ArrivalTeam[],
): {
  readonly button: string;
  readonly title: string;
  readonly affected: string;
  readonly teamIds: readonly string[];
} {
  const sent = missing.slice(0, 64);
  const names = sent.slice(0, 6).map((team) => team.name);
  const rest = sent.length - names.length;
  const list = `${names.join(", ")}${rest > 0 ? ` and ${rest} more` : ""}`;
  return {
    button: `Message the ${teamsWords(sent.length)} not here`,
    title: `Draft a check-in message for ${teamsWords(sent.length)} of ${division.name}?`,
    affected: `Only the players of the ${teamsWords(sent.length)} not checked in: ${list}. The other teams of ${division.name} get nothing.${missing.length > sent.length ? ` ${missing.length - sent.length} more teams are missing; message them after this.` : ""} Nothing is sent yet: the draft opens as a Send review in the Inbox, where you send it. Consent, quiet hours and the guardian rule apply there.`,
    teamIds: sent.map((team) => team.id),
  };
}
