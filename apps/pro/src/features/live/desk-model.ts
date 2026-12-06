/**
 * The courts of a live event as Pro lists them, built from
 * `operator.live.eventDesk`. Pure: no React, no clock of its own.
 *
 * Roles are the server's: a scorer's desk already holds only the courts of
 * their own matches (`scope: "assigned"`) and every `can` flag is false but
 * `score`. This model never adds to what the desk holds and offers an action
 * only where its flag is set. No shape here carries money.
 */
import { keeperLine } from "./scorekeeper-model";
import type { StatusTone } from "@duna/ui/native";
import type {
  DeskCan,
  DeskCourt,
  LiveDesk,
  LiveMatchCard,
  QueueEntry,
} from "./types";

export type CourtFilter = "needs" | "live" | "next" | "open";

export type CourtAction =
  "score" | "call" | "assign" | "move" | "delay" | "forfeit" | "result";

export interface CourtRow {
  readonly courtId: string;
  readonly courtName: string;
  /** "7" for "Court 7"; the whole name otherwise. */
  readonly courtLabel: string;
  readonly kind: "live" | "next" | "open";
  /** The match the row is about: in play, or next on this court. */
  readonly match?: LiveMatchCard;
  readonly title: string;
  readonly detail: string;
  /** "18, 17": the set in play. */
  readonly score?: string;
  readonly chip?: { readonly tone: StatusTone; readonly text: string };
  /** A free match that could take this open court. */
  readonly ready?: QueueEntry;
  readonly needsMe: boolean;
  /** The row's own one-tap action, when the role has one. */
  readonly primary?: CourtAction;
  readonly later: number;
}

const short = (name: string) =>
  /^court\s+(\d+)$/i.exec(name.trim())?.[1] ?? name;

export function sideName(side: LiveMatchCard["sideA"]): string {
  return side.team?.name ?? side.awaiting ?? "Bye";
}

export function versus(match: LiveMatchCard): string {
  if (match.heat) return match.label;
  return `${sideName(match.sideA)} v ${sideName(match.sideB)}`;
}

export function clock(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(iso));
}

/** "18, 17" for the set in play; every set for a finished match. */
export function scoreLine(match: LiveMatchCard, all = false): string | null {
  const sets = match.score?.sets ?? [];
  if (!sets.length) return null;
  if (!all) {
    const [a, b] = sets.at(-1)!;
    return `${a}, ${b}`;
  }
  return sets.map(([a, b]) => `${a}-${b}`).join(", ");
}

function matchWords(match: LiveMatchCard): string {
  return [match.divisionName, match.label].filter(Boolean).join(" ");
}

/** Whether a match not yet started has reached its time. */
function due(match: LiveMatchCard, nowMs: number): boolean {
  return !match.scheduledAt || Date.parse(match.scheduledAt) <= nowMs;
}

/** The first free queue match that has no court, for an open court. */
export function readyFor(
  desk: LiveDesk,
  courtId: string,
): QueueEntry | undefined {
  const proposed = desk.proposals.find((entry) => entry.courtId === courtId);
  if (proposed) {
    const found = desk.queue.find(
      (entry) => entry.match.id === proposed.matchId,
    );
    if (found) return found;
  }
  const taken = new Set(desk.proposals.map((entry) => entry.matchId));
  return desk.queue.find(
    (entry) => entry.free && !entry.match.court && !taken.has(entry.match.id),
  );
}

function callWords(desk: LiveDesk, match: LiveMatchCard): string | null {
  const call = desk.calls.find((entry) => entry.matchId === match.id);
  if (!call) return match.state === "called" ? "Called" : null;
  return `Called, ${call.opened} of ${call.called} opened it`;
}

function courtRow(desk: LiveDesk, entry: DeskCourt, nowMs: number): CourtRow {
  const { can } = desk;
  const base = {
    courtId: entry.court.id,
    courtName: entry.court.name,
    courtLabel: short(entry.court.name),
    later: entry.later,
  };
  const tz = desk.event.timezone;
  // Minutes a director delayed it by in total, as the server counts them.
  const delayed = (match: LiveMatchCard) =>
    match.delayedMinutes ??
    desk.delays
      .filter((delay) => delay.match.id === match.id)
      .reduce((total, delay) => total + delay.minutes, 0);
  const now = entry.now;
  if (now && (now.state === "live" || now.state === "stopped")) {
    const stopped = now.state === "stopped";
    const set = Math.max(1, now.score?.sets.length ?? 1);
    const score = scoreLine(now);
    return {
      ...base,
      kind: "live",
      match: now,
      title: versus(now),
      detail: [
        stopped
          ? `${matchWords(now)}, stopped`
          : `${matchWords(now)}, set ${set}`,
        // Who is keeping score, and in what capacity (M-LIVE-2).
        keeperLine(now, tz),
      ]
        .filter(Boolean)
        .join(" · "),
      ...(score ? { score } : {}),
      ...(stopped ? { chip: { tone: "warn", text: "Stopped" } } : {}),
      needsMe: stopped && (can.recordResults || can.delay),
      ...(can.score ? { primary: "score" as const } : {}),
    };
  }
  const next = now ?? entry.next;
  if (next) {
    const called = callWords(desk, next);
    const late = delayed(next);
    const time = next.scheduledAt ? clock(next.scheduledAt, tz) : undefined;
    const waitingTeams = next.state === "waiting";
    const canCall = can.callTeams && next.state === "ready";
    return {
      ...base,
      kind: "next",
      match: next,
      title: versus(next),
      detail:
        called ??
        [
          waitingTeams ? "Waiting on an earlier result" : "Up next",
          // A delayed match's time is its new one: say so.
          time ? (late ? `now ${time}` : time) : undefined,
        ]
          .filter(Boolean)
          .join(", "),
      ...(late
        ? { chip: { tone: "warn" as const, text: `Delayed ${late} min` } }
        : next.state === "called"
          ? { chip: { tone: "ok" as const, text: "Called" } }
          : {}),
      needsMe:
        (late > 0 && can.delay) ||
        (canCall && due(next, nowMs)) ||
        (next.state === "called" && can.score),
      ...(canCall
        ? { primary: "call" as const }
        : can.score && next.state === "called"
          ? { primary: "score" as const }
          : {}),
    };
  }
  const ready = can.assignCourts ? readyFor(desk, entry.court.id) : undefined;
  return {
    ...base,
    kind: "open",
    title: "Open",
    detail: ready
      ? `${matchWords(ready.match)} is ready: ${versus(ready.match)}`
      : "No match waiting for this court",
    ...(ready ? { ready, primary: "assign" as const } : {}),
    needsMe: Boolean(ready),
  };
}

export function courtRows(desk: LiveDesk, nowMs: number): CourtRow[] {
  return desk.courts.map((entry) => courtRow(desk, entry, nowMs));
}

export function filterRows(
  rows: readonly CourtRow[],
  filter: CourtFilter,
): CourtRow[] {
  switch (filter) {
    case "needs":
      return rows.filter((row) => row.needsMe);
    case "live":
      return rows.filter((row) => row.kind === "live");
    case "next":
      return rows.filter((row) => row.kind === "next");
    case "open":
      return rows.filter((row) => row.kind === "open");
  }
}

export interface DeskCounts {
  readonly live: number;
  readonly delayed: number;
  /** How late the latest match that should have started is, in minutes. */
  readonly minutesBehind: number;
  readonly open: number;
  readonly next: number;
  readonly needs: number;
}

/**
 * Minutes behind: the lateness of the most overdue match whose teams are
 * known and that has not started. Zero when nothing is overdue.
 */
export function minutesBehind(desk: LiveDesk, nowMs: number): number {
  let worst = 0;
  const consider = (match: LiveMatchCard | undefined) => {
    if (!match?.scheduledAt) return;
    if (match.state !== "ready" && match.state !== "called") return;
    worst = Math.max(worst, nowMs - Date.parse(match.scheduledAt));
  };
  for (const entry of desk.queue) consider(entry.match);
  for (const entry of desk.courts) {
    consider(entry.now);
    consider(entry.next);
  }
  return Math.max(0, Math.floor(worst / 60_000));
}

export function deskCounts(
  desk: LiveDesk,
  rows: readonly CourtRow[],
  nowMs: number,
): DeskCounts {
  const delayed = new Set(
    desk.delays
      .filter(
        (delay) =>
          delay.match.state !== "decided" && delay.match.state !== "live",
      )
      .map((delay) => delay.match.id),
  );
  return {
    live: rows.filter((row) => row.kind === "live").length,
    delayed: delayed.size,
    minutesBehind: minutesBehind(desk, nowMs),
    open: rows.filter((row) => row.kind === "open").length,
    next: rows.filter((row) => row.kind === "next").length,
    needs:
      rows.filter((row) => row.needsMe).length +
      (desk.can.recordResults ? desk.needsDecision.length : 0),
  };
}

/** The band's facts, in words: "6 live", "1 delayed", "12 min behind". */
export function countChips(counts: DeskCounts): string[] {
  return [
    `${counts.live} live`,
    ...(counts.delayed ? [`${counts.delayed} delayed`] : []),
    counts.minutesBehind > 0 ? `${counts.minutesBehind} min behind` : "On time",
  ];
}

/** What a person may do about a court's match. Only what `can` allows. */
export function actionsFor(
  row: CourtRow,
  can: DeskCan,
  phase?: string,
): CourtAction[] {
  const actions: CourtAction[] = [];
  const match = row.match;
  // A finished event: no score sheet and no call to court (M-LIVE-2). A
  // late result is still recorded by the people who record results.
  if (phase === "finished" || phase === "confirmed") {
    if (
      phase === "finished" &&
      can.recordResults &&
      match?.sideA.team &&
      match.sideB.team
    )
      actions.push("result");
    return actions;
  }
  if (row.kind === "open") {
    if (can.assignCourts && row.ready) actions.push("assign");
    return actions;
  }
  if (!match) return actions;
  const started = match.state === "live" || match.state === "stopped";
  const hasTeams = Boolean(match.sideA.team && match.sideB.team);
  if (can.score && hasTeams) actions.push("score");
  if (can.callTeams && hasTeams && !started) actions.push("call");
  if (can.assignCourts && !started) actions.push("move");
  if (can.delay && !started) actions.push("delay");
  if (can.recordResults && hasTeams) actions.push("result", "forfeit");
  return actions;
}

export const ACTION_LABELS: Record<CourtAction, string> = {
  score: "Enter a score",
  call: "Call teams",
  assign: "Assign",
  move: "Move to another court",
  delay: "Delay",
  forfeit: "Forfeit",
  result: "End match",
};

/** What the queue entry waits on, in words. */
export function waitingWords(entry: QueueEntry, desk: LiveDesk): string {
  if (entry.free) return "Ready for a court";
  const on = entry.waitingOn;
  if (!on) return "Waiting";
  if (on.reason === "held") return "Held until its new time";
  const other = [
    ...desk.queue.map((item) => item.match),
    ...desk.courts.flatMap((court) => [court.now, court.next]),
  ].find((match) => match?.id === on.matchId);
  if (on.reason === "team-on-court")
    return other?.court
      ? `A team is playing on ${other.court.name}`
      : "A team is on court";
  return other
    ? `A team plays ${other.label} first`
    : "A team has an earlier match";
}

/** Matches waiting for a court (none planned), in the desk's order. */
export function waitingQueue(desk: LiveDesk): QueueEntry[] {
  if (desk.scope === "assigned") return [];
  return desk.queue.filter((entry) => !entry.match.court);
}

/** Courts with nothing on them: where a match can be assigned or moved. */
export function openCourts(desk: LiveDesk, exceptCourtId?: string) {
  return desk.courts
    .filter(
      (entry) => !entry.now && !entry.next && entry.court.id !== exceptCourtId,
    )
    .map((entry) => entry.court);
}

/** Every court but the match's own: where it can be moved (the server checks). */
export function otherCourts(desk: LiveDesk, exceptCourtId?: string) {
  return desk.courts
    .filter((entry) => entry.court.id !== exceptCourtId)
    .map((entry) => ({ ...entry.court, open: !entry.now && !entry.next }));
}

/** The matches a person can open the score sheet for, live first. */
export function scorableMatches(desk: LiveDesk): LiveMatchCard[] {
  if (!desk.can.score) return [];
  const seen = new Set<string>();
  const out: LiveMatchCard[] = [];
  const add = (match: LiveMatchCard | undefined) => {
    if (!match || seen.has(match.id)) return;
    if (!match.sideA.team || !match.sideB.team || match.heat) return;
    if (!["live", "stopped", "called", "ready"].includes(match.state)) return;
    seen.add(match.id);
    out.push(match);
  };
  for (const entry of desk.courts) add(entry.now);
  for (const entry of desk.courts) if (entry.next?.court) add(entry.next);
  return out.sort(
    (a, b) => Number(b.state === "live") - Number(a.state === "live"),
  );
}

/** Proposals as the card says them. */
export function proposalLines(desk: LiveDesk): {
  readonly matchId: string;
  readonly courtId: string;
  readonly text: string;
}[] {
  if (!desk.can.assignCourts) return [];
  return desk.proposals.flatMap((proposal) => {
    const match =
      desk.queue.find((entry) => entry.match.id === proposal.matchId)?.match ??
      desk.courts
        .flatMap((court) => [court.now, court.next])
        .find((candidate) => candidate?.id === proposal.matchId);
    const court = desk.courts.find(
      (entry) => entry.court.id === proposal.courtId,
    )?.court;
    if (!match || !court) return [];
    return [
      {
        matchId: proposal.matchId,
        courtId: proposal.courtId,
        text: `${court.name}: ${matchWords(match)}, ${versus(match)}`,
      },
    ];
  });
}

/** An event the club runs that is live or on today's date. */
export interface ClubEventReach {
  readonly sessionId: string;
  readonly title: string;
  readonly live: boolean;
}

export function clubEventsToday(
  sessions: readonly {
    readonly id: string;
    readonly title: string;
    readonly kind: string;
    readonly status: string;
    readonly startsAt?: string;
    readonly endsAt?: string;
    readonly timezone?: string;
  }[],
  nowMs: number,
): ClubEventReach[] {
  const day = (ms: number, timezone?: string) =>
    new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      ...(timezone ? { timeZone: timezone } : {}),
    }).format(new Date(ms));
  return sessions
    .filter(
      (session) => session.kind === "tournament" || session.kind === "league",
    )
    .filter((session) => {
      if (session.status === "live") return true;
      if (session.status === "cancelled" || session.status === "completed")
        return false;
      if (!session.startsAt) return false;
      const today = day(nowMs, session.timezone);
      const start = day(Date.parse(session.startsAt), session.timezone);
      const end = day(
        Date.parse(session.endsAt ?? session.startsAt),
        session.timezone,
      );
      return start <= today && today <= end;
    })
    .map((session) => ({
      sessionId: session.id,
      title: session.title,
      live: session.status === "live",
    }))
    .sort((a, b) => Number(b.live) - Number(a.live));
}
