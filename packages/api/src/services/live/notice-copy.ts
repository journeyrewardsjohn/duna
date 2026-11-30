/**
 * Duna Live: the words of each notice. Pure. Every sentence is built from
 * facts the event holds (a court, a time, two team names, a result); nothing
 * is promised or guessed. Never logged.
 */
import { ordinal } from "./model";

export type LiveNoticeTrigger =
  | "event-live"
  | "up-soon"
  | "court-changed"
  | "time-changed"
  | "called-to-court"
  | "result-next";

/** Court moves, time moves and calls are operational: quiet hours do not hold them. */
export const OPERATIONAL_TRIGGERS: ReadonlySet<LiveNoticeTrigger> = new Set([
  "court-changed",
  "time-changed",
  "called-to-court",
]);

export interface LiveNoticeFacts {
  readonly trigger: LiveNoticeTrigger;
  readonly eventTitle: string;
  /** A guardian's copy: the junior's first name. */
  readonly forName?: string;
  /** A follower's copy: the team they follow. */
  readonly followedTeam?: string;
  readonly matchLabel?: string;
  readonly teams?: readonly [string, string];
  readonly court?: string;
  readonly fromCourt?: string;
  /** Already written in the event's time zone, "10:40 AM". */
  readonly time?: string;
  readonly won?: boolean;
  readonly next?:
    | {
        readonly kind: "match";
        readonly label: string;
        readonly court?: string;
        readonly time?: string;
      }
    | { readonly kind: "place"; readonly place: number; readonly tied: boolean }
    | { readonly kind: "champion" }
    | { readonly kind: "waiting" };
}

function versus(facts: LiveNoticeFacts): string {
  const parts = [
    facts.teams ? `${facts.teams[0]} vs ${facts.teams[1]}` : undefined,
    facts.matchLabel,
  ].filter(Boolean);
  return parts.join(" · ");
}

function join(...parts: (string | undefined)[]): string {
  return parts.filter(Boolean).join(" · ");
}

export function liveNoticeCopy(facts: LiveNoticeFacts): {
  readonly title: string;
  readonly body: string;
} {
  const copy = (() => {
    switch (facts.trigger) {
      case "event-live":
        return {
          title: facts.eventTitle,
          body: "Pools and match times are live. Open your day for your matches.",
        };
      case "up-soon":
        return {
          title: facts.court
            ? `You're up soon on ${facts.court}`
            : "You're up soon",
          body: join(versus(facts), facts.time),
        };
      case "court-changed":
        return {
          title:
            facts.fromCourt && facts.court
              ? `Court changed: ${facts.fromCourt} to ${facts.court}`
              : facts.court
                ? `Your court: ${facts.court}`
                : "Your court changed",
          body: join(versus(facts), facts.time),
        };
      case "time-changed":
        return {
          title: facts.time
            ? `New time: ${facts.time}`
            : "Your match time changed",
          body: join(versus(facts), facts.court),
        };
      case "called-to-court":
        return {
          title: facts.court
            ? `Go to ${facts.court} now`
            : "Go to your court now",
          body: versus(facts),
        };
      case "result-next": {
        const title = facts.followedTeam
          ? `${facts.followedTeam} ${facts.won ? "won" : "lost"}`
          : facts.won
            ? "You won"
            : "Result in";
        const next = facts.next;
        const body =
          next?.kind === "match"
            ? `Next: ${join(next.label, next.court, next.time)}`
            : next?.kind === "place"
              ? `Finished ${ordinal(next.place)}${next.tied ? " (shared)" : ""}.`
              : next?.kind === "champion"
                ? "Champions."
                : next?.kind === "waiting"
                  ? "The next match is set when other results are in."
                  : "Open the event for what comes next.";
        return { title: join(title, facts.matchLabel), body };
      }
    }
  })();
  const body = copy.body || facts.eventTitle;
  return {
    title: copy.title,
    body: facts.forName ? `${facts.forName}: ${body}` : body,
  };
}

export type LiveNoticeSkip =
  | "no-account"
  | "no-device"
  | "blocked"
  | "muted"
  | "quiet-hours"
  | "no-guardian"
  | "switched-off"
  | "expired";

export interface LiveNoticeRecipient {
  readonly hasAccount: boolean;
  readonly isMinor: boolean;
  readonly hasVerifiedGuardian: boolean;
  readonly blockedClub: boolean;
  readonly mutedClub: boolean;
  readonly inQuietHours: boolean;
  readonly deviceCount: number;
}

/**
 * The Concierge rules for the Duna channel (in-app and push):
 * a block always wins; a junior is reached only with a verified guardian
 * (who gets the same notice); a muted club and quiet hours hold everything
 * except operational notices (a court or time change, a call to court),
 * which are never delayed either: held means not sent.
 */
export function decideLiveNotice(
  trigger: LiveNoticeTrigger,
  recipient: LiveNoticeRecipient,
):
  | { readonly send: true }
  | { readonly send: false; readonly reason: LiveNoticeSkip } {
  if (!recipient.hasAccount) return { send: false, reason: "no-account" };
  if (recipient.blockedClub) return { send: false, reason: "blocked" };
  if (recipient.isMinor && !recipient.hasVerifiedGuardian)
    return { send: false, reason: "no-guardian" };
  const operational = OPERATIONAL_TRIGGERS.has(trigger);
  if (recipient.mutedClub && !operational)
    return { send: false, reason: "muted" };
  if (recipient.inQuietHours && !operational)
    return { send: false, reason: "quiet-hours" };
  if (recipient.deviceCount === 0) return { send: false, reason: "no-device" };
  return { send: true };
}
