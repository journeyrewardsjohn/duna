/**
 * A match of an event, as its detail screen shows it (M-NAV). Pure: the
 * screen and the tests read the same view. Everything comes from the
 * event's public snapshot (`public.live.snapshot`), which already applies
 * the event's privacy (a junior is "First L."), so a match the snapshot does
 * not hold is simply "not available" to this viewer.
 */
import type { StatusTone } from "@duna/ui/native";
import { clockText, delayText, sideName } from "./day-model";
import type { EventSnapshot, LiveMatchCard } from "./types";

export interface EventMatchSide {
  readonly name: string;
  /** The team's page (`team:<id>`), when the side is a known team. */
  readonly teamId?: string;
  readonly won: boolean;
  /** Its points in each set played. */
  readonly sets: readonly number[];
}

export interface EventMatchView {
  readonly id: string;
  /** "Lewis / Park v Cruz / Diaz". */
  readonly title: string;
  /** "Quarter-final, Open". */
  readonly line: string;
  readonly status: { readonly tone: StatusTone; readonly text: string };
  readonly sides: readonly [EventMatchSide, EventMatchSide];
  readonly court?: { readonly id: string; readonly name: string };
  /** "10:40 AM", when the match has a planned time. */
  readonly time?: string;
  /** "Delayed 15 min, now 10:55 AM", while it has not started. */
  readonly delayed?: string;
  /** One sentence for VoiceOver. */
  readonly sentence: string;
}

/** The match in the snapshot, or undefined when this viewer has no such match. */
export function findEventMatch(
  snapshot: EventSnapshot | undefined,
  matchId: string | undefined,
): LiveMatchCard | undefined {
  if (!snapshot || !matchId) return undefined;
  for (const division of snapshot.divisions) {
    const found = division.matches.find((match) => match.id === matchId);
    if (found) return found;
  }
  return undefined;
}

function statusOf(match: LiveMatchCard): EventMatchView["status"] {
  switch (match.state) {
    case "live":
      return { tone: "live", text: "Live" };
    case "called":
      return { tone: "warn", text: "Called to court" };
    case "stopped":
      return { tone: "warn", text: "Stopped" };
    case "result-pending":
      return { tone: "warn", text: "Score to confirm" };
    case "disputed":
      return { tone: "warn", text: "Score disputed" };
    case "decided":
      return {
        tone: "ok",
        text: match.score?.forfeit ? "Forfeit" : "Final",
      };
    case "walkover":
      return { tone: "neutral", text: "Bye" };
    case "not-needed":
      return { tone: "neutral", text: "Not needed" };
    case "cancelled":
      return { tone: "neutral", text: "Cancelled" };
    case "ready":
      return { tone: "neutral", text: "Not started" };
    default:
      return { tone: "neutral", text: "Waiting on earlier matches" };
  }
}

export function eventMatchView(
  match: LiveMatchCard,
  timezone: string,
): EventMatchView {
  const winner = match.score?.winnerTeamId;
  const side = (which: "sideA" | "sideB", index: 0 | 1): EventMatchSide => {
    const team = match[which].team;
    return {
      name: sideName(match[which]),
      ...(team ? { teamId: team.id } : {}),
      won: Boolean(winner && team?.id === winner),
      sets: (match.score?.sets ?? []).map((set) => set[index]),
    };
  };
  const sides = [side("sideA", 0), side("sideB", 1)] as const;
  const status = statusOf(match);
  const time = match.scheduledAt
    ? clockText(match.scheduledAt, timezone)
    : undefined;
  const delayed = delayText(match, timezone);
  const line = [match.label, match.divisionName].filter(Boolean).join(", ");
  const score = sides[0].sets.length
    ? sides[0].sets
        .map((points, index) => `${points} to ${sides[1].sets[index] ?? 0}`)
        .join(", ")
    : null;
  const won = sides.find((entry) => entry.won);
  return {
    id: match.id,
    title: match.heat ? match.label : `${sides[0].name} v ${sides[1].name}`,
    line,
    status,
    sides,
    ...(match.court ? { court: match.court } : {}),
    ...(time ? { time } : {}),
    ...(delayed ? { delayed } : {}),
    sentence: [
      `${sides[0].name} against ${sides[1].name}`,
      line,
      status.text,
      delayed,
      score,
      won ? `${won.name} won` : null,
      match.court?.name,
      // A delay already says the new time.
      delayed ? null : time,
    ]
      .filter(Boolean)
      .join(". "),
  };
}
