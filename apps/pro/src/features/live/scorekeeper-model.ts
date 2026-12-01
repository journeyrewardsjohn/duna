/**
 * Who is keeping score on a court, and what the club may do about it
 * (M-LIVE-2): Take over scoring, Remove scorekeeper, Lock to staff and
 * Override score. Pure. Only people who record results (`can.recordResults`:
 * `matches:score` and `sessions:write`) get any of them; a coach, the front
 * desk and a scorer get none. Each confirmation says what the other person
 * will see.
 */
import { capacityWords, type ScoreSide } from "@duna/tideline-core/scorekeeper";
import type { DeskCan, LiveMatchCard } from "./types";

export type KeeperAction =
  "take-over" | "remove" | "lock" | "unlock" | "override";

const SURFACES = {
  player: "the Player app",
  pro: "Duna Pro",
  hq: "HQ",
  web: "the web",
} as const;

function clock(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(iso));
}

export interface KeeperView {
  /** "Mara Lewis" or, for a person who is not named, "A player in the match". */
  readonly who: string;
  /** "officiating team". */
  readonly capacity: string;
  /** "From the Player app. Last heard 10:42 AM." (staff answers only). */
  readonly detail?: string;
  /** One line for a court row. */
  readonly line: string;
}

/** The scorekeeper of a match, exactly as the server returned them. */
export function keeperView(
  match: LiveMatchCard | undefined,
  timezone: string,
): KeeperView | null {
  const keeper = match?.scorekeeper;
  if (!keeper) return null;
  const capacity = capacityWords(keeper.capacity);
  const who =
    keeper.displayName ??
    (keeper.capacity === "staff"
      ? "Club staff"
      : keeper.capacity === "officiating_team"
        ? "The officiating team"
        : keeper.capacity === "entrant"
          ? "A player in the match"
          : "A Duna member");
  const detail = [
    keeper.surface ? `From ${SURFACES[keeper.surface]}.` : null,
    keeper.lastSeenAt
      ? `Last heard ${clock(keeper.lastSeenAt, timezone)}.`
      : null,
  ]
    .filter(Boolean)
    .join(" ");
  return {
    who,
    capacity,
    ...(detail ? { detail } : {}),
    line: keeper.displayName
      ? `${keeper.displayName} keeping score (${capacity})`
      : `${who} keeping score`,
  };
}

/** A match in play nobody is scoring: said, so someone picks it up. */
export function keeperLine(
  match: LiveMatchCard | undefined,
  timezone: string,
): string | null {
  if (!match || (match.state !== "live" && match.state !== "stopped"))
    return null;
  return keeperView(match, timezone)?.line ?? "Nobody is keeping score";
}

/** What the club may do about a match's scoring. Only what `can` allows. */
export function keeperActions(
  match: LiveMatchCard | undefined,
  can: DeskCan,
  phase?: string,
): KeeperAction[] {
  if (!match || !can.recordResults) return [];
  if (phase === "finished" || phase === "confirmed") return [];
  if (!match.sideA.team || !match.sideB.team) return [];
  const open =
    match.state === "live" ||
    match.state === "stopped" ||
    match.state === "ready" ||
    match.state === "called";
  if (!open) return [];
  const actions: KeeperAction[] = [];
  const staffKeeps = match.scorekeeper?.capacity === "staff";
  if (match.scorekeeper && !staffKeeps) actions.push("take-over");
  if (match.scorekeeper) actions.push("remove");
  actions.push(match.scoringLockedToStaff ? "unlock" : "lock");
  if (match.state === "live" || match.state === "stopped")
    actions.push("override");
  return actions;
}

export const KEEPER_LABELS: Record<KeeperAction, string> = {
  "take-over": "Take over scoring",
  remove: "Remove scorekeeper",
  lock: "Lock to staff",
  unlock: "Unlock scoring",
  override: "Override score",
};

export interface KeeperConfirm {
  readonly title: string;
  readonly verb: string;
  /** What happens, and what the other person will see. */
  readonly description: string;
  readonly reasons: readonly string[];
  /** Take over may go without a reason; the rest need one. */
  readonly reasonRequired: boolean;
}

/** The confirmation of each action, in plain words. */
export function keeperConfirm(
  action: KeeperAction,
  match: LiveMatchCard,
  timezone: string,
): KeeperConfirm {
  const keeper = keeperView(match, timezone);
  const them = keeper?.who ?? "The scorekeeper";
  switch (action) {
    case "take-over":
      return {
        title: "Take over scoring?",
        verb: "Take over scoring",
        description: `You become this match's scorekeeper on this phone. ${them} sees "The club has taken over scoring" and gets one notice; points they had not sent can only be put aside. People watching see that the club took over, never a name.`,
        reasons: ["Score is wrong", "Scorekeeper left", "Final stages"],
        reasonRequired: false,
      };
    case "remove":
      return {
        title: "Remove the scorekeeper?",
        verb: "Remove scorekeeper",
        description: `${them} sees that the club ended their turn and gets one notice; points they had not sent can only be put aside. Nobody keeps score until someone starts again.`,
        reasons: ["Score is wrong", "Not at the court", "Asked to stop"],
        reasonRequired: true,
      };
    case "lock":
      return {
        title: "Lock this match to staff?",
        verb: "Lock to staff",
        description:
          keeper && match.scorekeeper?.capacity !== "staff"
            ? `Only club staff can keep this match's score. ${them} is removed and sees "The club now keeps this score itself". Anyone else who tries is told it is locked.`
            : "Only club staff can keep this match's score. Anyone else who tries is told the club has locked it.",
        reasons: ["Final stages", "Disputed score", "Streamed match"],
        reasonRequired: true,
      };
    case "unlock":
      return {
        title: "Unlock scoring?",
        verb: "Unlock scoring",
        description:
          "The event's own rule for who may keep score applies to this match again.",
        reasons: ["No longer needed", "Locked by mistake"],
        reasonRequired: true,
      };
    default:
      return {
        title: "Override the score?",
        verb: "Set the score",
        description: keeper
          ? `The set in play is set to the score you enter, in your name. ${them} keeps their turn: their sheet reloads with your score, and everyone watching sees that the club set the score.`
          : "The set in play is set to the score you enter, in your name. Everyone watching sees that the club set the score.",
        reasons: [
          "Score entered wrong",
          "Agreed with both teams",
          "Referee's call",
        ],
        reasonRequired: true,
      };
  }
}

/** Both numbers are whole, 0 to 99. */
export function parseSetScore(
  a: string,
  b: string,
): { readonly a: number; readonly b: number } | null {
  const one = /^\d{1,2}$/.test(a.trim()) ? Number(a) : NaN;
  const two = /^\d{1,2}$/.test(b.trim()) ? Number(b) : NaN;
  return Number.isInteger(one) && Number.isInteger(two)
    ? { a: one, b: two }
    : null;
}

/** The point log, as far as a court shows it: the last points, in words. */
export function pointLogWords(
  points: readonly { readonly winner: ScoreSide }[],
  names: { readonly a: string; readonly b: string },
  shown = 8,
): string | null {
  const last = points.slice(-shown);
  if (!last.length) return null;
  return `Last ${last.length === 1 ? "point" : `${last.length} points`}: ${last
    .map((point) => (point.winner === "A" ? names.a : names.b))
    .join(", ")}.`;
}
