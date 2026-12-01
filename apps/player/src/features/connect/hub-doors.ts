/**
 * The doors on the Improve and Connect roots (M-P7, M-LOOK): every route
 * Improve lists, except the Sand Rating (the band's hero), with its Tideline
 * icon and one line; and the one live fact a door may carry. Pure, so
 * `hub-doors.test.ts` proves no listed destination goes missing and no fact
 * is invented.
 */
import type { GlyphName } from "@duna/ui/native/icons";

export interface HubDoorSpec {
  /** A Tideline glyph, or the person's own photo or initials. */
  readonly icon: GlyphName | "avatar" | "crest";
  readonly line: string;
}

export const IMPROVE_DOORS = {
  video: { icon: "film", line: "Record, review and share your games" },
  health: { icon: "heart-rate", line: "Private readiness, sleep and recovery" },
  training: { icon: "whistle", line: "Programs and practice from your coach" },
  you: { icon: "avatar", line: "Your details, clubs and settings" },
} as const satisfies Record<string, HubDoorSpec>;

/** The routes Connect's band opens, in order. */
export const CONNECT_DOORS = ["messages", "ai", "wallet", "account"] as const;

export const CONNECT_DOOR_ICONS = {
  messages: "message",
  ai: "crest",
  wallet: "wallet",
  account: "you",
} as const satisfies Record<
  (typeof CONNECT_DOORS)[number],
  HubDoorSpec["icon"]
>;

const KIND_WORDS: Readonly<Record<string, string>> = {
  practice: "practice",
  tournament: "tournament",
  travel: "travel",
  recovery: "recovery",
  strength: "strength",
  conditioning: "conditioning",
  plyometrics: "plyometrics",
  film: "film session",
  meeting: "team meeting",
  assessment: "assessment",
  rest: "rest day",
};

/**
 * Training's fact: the next session still to come, as "Next: Thursday
 * practice" ("today" and "tomorrow" by the session's own calendar). Nothing
 * when no session is coming.
 */
export function nextTrainingFact(
  events:
    | readonly {
        readonly startsAt: string;
        readonly timezone: string;
        readonly kind: string;
      }[]
    | undefined,
  now: number,
): string | null {
  const next = [...(events ?? [])]
    .filter((event) => Date.parse(event.startsAt) >= now)
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0];
  if (!next) return null;
  const dayKey = (time: number) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: next.timezone }).format(time);
  const start = Date.parse(next.startsAt);
  const day =
    dayKey(start) === dayKey(now)
      ? "today's"
      : dayKey(start) === dayKey(now + 86_400_000)
        ? "tomorrow's"
        : new Intl.DateTimeFormat("en-US", {
            weekday: "long",
            timeZone: next.timezone,
          }).format(start);
  return `Next: ${day} ${KIND_WORDS[next.kind] ?? "session"}`;
}
