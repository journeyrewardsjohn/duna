/**
 * The scan station's words and decisions with no React in them
 * (docs/product/check-in.md). Everything a card says comes from here, so the
 * station, the sheet that pops anywhere in HQ and the tests agree.
 */
import type {
  CheckInBlocker,
  CheckInMatch,
  CheckInMembership,
  CheckInResolve,
} from "@duna/api";
import { hqHref } from "@duna/core/hq-routes";

/** What the person at the desk hears and sees: one of three. */
export type Cue = "success" | "attention" | "not-found";

export type Method = "scanner" | "camera" | "search" | "typed-code";

/** The cue for a resolve answer, before anything is confirmed. */
export function cueFor(resolve: CheckInResolve): Cue | undefined {
  if (resolve.outcome !== "matched") return "not-found";
  const best = resolve.matches[0];
  if (!best || best.state === "blocked") return "attention";
  // Ready (or already in): the success cue plays when it is confirmed.
  return undefined;
}

/** Exactly one ready match, and the club turned auto-confirm on. */
export function autoConfirmMatch(
  resolve: CheckInResolve,
): CheckInMatch | undefined {
  if (resolve.outcome !== "matched" || !resolve.settings.autoConfirm) {
    return undefined;
  }
  const ready = resolve.matches.filter((match) => match.state === "ready");
  return ready.length === 1 ? ready[0] : undefined;
}

const OUTCOME_WORDS: Record<
  Exclude<CheckInResolve["outcome"], "matched">,
  { readonly title: string; readonly body: string }
> = {
  "not-found": {
    title: "Not a pass we know",
    body: "Ask them to open their pass in the Duna app, or find them by name.",
  },
  "pass-revoked": {
    title: "This pass was replaced",
    body: "Their Duna app shows the new one. An old screenshot or card no longer works.",
  },
  "not-at-this-club": {
    title: "Not a member or guest here",
    body: "This is a real Duna pass, but its holder has nothing booked at this club and is not on its list.",
  },
  "not-on-your-sessions": {
    title: "Not on your sessions",
    body: "You can check in the people on sessions you coach. The front desk can check in anyone.",
  },
};

export function outcomeWords(
  outcome: Exclude<CheckInResolve["outcome"], "matched">,
) {
  return OUTCOME_WORDS[outcome];
}

export function formatAmount(amountMinor: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: amountMinor % 100 === 0 ? 0 : 2,
  }).format(amountMinor / 100);
}

/** "5:00 – 6:00 PM" in the club's zone. */
export function timeRange(
  match: Pick<CheckInMatch, "startsAt" | "endsAt">,
  timeZone: string,
): string {
  const format = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  });
  return format.formatRange(new Date(match.startsAt), new Date(match.endsAt));
}

export function timeOf(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(new Date(iso));
}

/** "Starts in 20 min", "Started 10 min ago", "Starts at 5:00 PM". */
export function startsWords(
  match: Pick<CheckInMatch, "startsAt" | "endsAt">,
  now: number,
  timeZone: string,
): string {
  const minutes = Math.round((Date.parse(match.startsAt) - now) / 60_000);
  if (minutes > 90) return `Starts at ${timeOf(match.startsAt, timeZone)}`;
  if (minutes > 1) return `Starts in ${minutes} min`;
  if (minutes >= -1) return "Starting now";
  if (Date.parse(match.endsAt) < now) {
    return `Ended at ${timeOf(match.endsAt, timeZone)}`;
  }
  return `Started ${-minutes} min ago`;
}

const LABELS: Record<CheckInMatch["label"], string> = {
  session: "Session",
  lesson: "Lesson",
  class: "Class",
  event: "Event",
  "open-play": "Open play",
  "court-booking": "Court booking",
  match: "Match",
  coaching: "Coaching",
};

export const labelOf = (match: Pick<CheckInMatch, "label">) =>
  LABELS[match.label];

/** "Pier Courts · Court 3", or undefined when the place is not known. */
export function placeWords(
  match: Pick<CheckInMatch, "placeName" | "courtName">,
): string | undefined {
  const parts = [match.placeName, match.courtName].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

export function membershipWords(membership: CheckInMembership | undefined): {
  readonly words: string;
  readonly tone: "positive" | "warning" | "neutral";
} {
  if (!membership || membership.state === "none") {
    return { words: "No membership", tone: "neutral" };
  }
  if (membership.state === "staff") return { words: "Staff", tone: "neutral" };
  const plan = membership.planName ?? "Membership";
  return membership.state === "active"
    ? { words: `${plan} · active`, tone: "positive" }
    : { words: `${plan} · lapsed`, tone: "warning" };
}

export interface BlockerLine {
  /** What is wrong, in plain words (with the amount when the role sees it). */
  readonly words: string;
  /** What to do about it. */
  readonly todo?: string;
  /** A link that does it. */
  readonly href?: string;
  /** A QR to show the member (a waiver to sign on their own phone). */
  readonly qr?: { readonly url: string; readonly label: string };
}

/** One blocker as the card says it. */
export function blockerLine(
  blocker: CheckInBlocker,
  match: Pick<CheckInMatch, "payment" | "startsAt">,
  options: {
    readonly personId: string;
    readonly timeZone: string;
    readonly opensMinutesBefore: number;
  },
): BlockerLine {
  switch (blocker.code) {
    case "payment-owed": {
      const amount =
        match.payment?.amountMinor && match.payment.currency
          ? formatAmount(match.payment.amountMinor, match.payment.currency)
          : undefined;
      const words = amount ? `${amount} owed` : "Payment owed";
      return blocker.action?.kind === "take-payment"
        ? {
            words,
            todo: "Take payment",
            href: `${hqHref("schedule")}?date=${blocker.action.localDate}&open=${encodeURIComponent(`${blocker.action.scheduleSource}:${blocker.action.scheduleItemId}`)}`,
          }
        : {
            words,
            todo: "The front desk or the owner can take payment. They can also pay in the Duna app.",
          };
    }
    case "desk-hold":
      return {
        words: "The front desk needs to see them first",
        todo: "Send them to the desk before they play.",
      };
    case "waiver-unsigned":
      return blocker.action?.kind === "sign-waiver"
        ? {
            words: "Waiver not signed",
            todo: "Show them this code to sign on their phone, then scan their pass again.",
            qr: {
              url: blocker.action.url,
              label: `Sign ${blocker.action.documentTitle}`,
            },
          }
        : { words: "Waiver not signed" };
    case "membership-lapsed":
      return {
        words: "Membership has lapsed",
        ...(blocker.action?.kind === "renew-membership"
          ? {
              todo: "Open their memberships",
              href: hqHref("memberMemberships", { personId: options.personId }),
            }
          : { todo: "The front desk can renew it." }),
      };
    case "too-early": {
      const opens = new Date(
        Date.parse(match.startsAt) - options.opensMinutesBefore * 60_000,
      ).toISOString();
      return {
        words: "Too early",
        todo: `Check-in opens at ${timeOf(opens, options.timeZone)}.`,
      };
    }
    case "too-late":
      return { words: "This has ended", todo: "Check-in closed at the end." };
  }
}

/** The walk-in flow that already exists: Schedule's "New booking". */
export const walkInHref = `${hqHref("schedule")}?intent=book`;

/** Roles that may open the station (the server narrows it further). */
export function mayCheckIn(scopes: readonly string[]): boolean {
  const has = (scope: string) => scopes.includes("*") || scopes.includes(scope);
  return has("sessions:write") || (has("sessions:read") && has("members:read"));
}

/**
 * The place the station sends with a scan: the one this device remembers,
 * when the club has more than one place and still has that one. A club with
 * one place sends none (there is nothing to rank by).
 */
export function deskPlace(
  places: readonly { readonly id: string }[],
  remembered: string | null | undefined,
): string | undefined {
  if (places.length < 2 || !remembered) return undefined;
  return places.some((place) => place.id === remembered)
    ? remembered
    : undefined;
}
