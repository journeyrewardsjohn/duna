/**
 * Members-only entry, finished / confirmed events, final placings and prize
 * money on the web (SITE-LIVE-2), as pure words. Every number and name here
 * is one the server returned: a price is never worked out, a prize is never
 * stated that the server did not publish, and a membership is named, never
 * priced.
 */
import {
  formatMoney,
  ticketSalesState,
  type TicketSalesState,
} from "@duna/core";
import { ordinal } from "./live-model";
import type {
  LiveDivisionPrize,
  LiveEntryAccess,
  LiveEntryRule,
  LiveFinalResults,
  LivePrizes,
} from "./live-types";

export type LivePhase = "upcoming" | "live" | "finished" | "confirmed";

/** The chip of an event that is over, from the live answer's phase. */
export const FINISHED_WORDS: Readonly<
  Record<"finished" | "confirmed", string>
> = {
  finished: "Finished",
  confirmed: "Results confirmed",
};

/** One sentence under the title of a finished event. */
export function finishedLead(phase: LivePhase | undefined): string | undefined {
  if (phase === "finished") {
    return "Play has finished. The club is confirming the results.";
  }
  if (phase === "confirmed") {
    return "The results are confirmed and final.";
  }
  return undefined;
}

/**
 * One sentence for an event whose schedule is out before it goes live
 * (LIVE-FINISH): courts and times can be read, and may still move.
 */
export function scheduleLead(
  event:
    | { readonly phase?: LivePhase; readonly schedulePublishedAt?: string }
    | undefined,
): string | undefined {
  if (!event?.schedulePublishedAt || event.phase !== "upcoming")
    return undefined;
  return "The schedule is out: courts and match times are on this page. They can still change before play starts.";
}

/**
 * A ticket's sales window in words, by the rule checkout enforces
 * (`ticketSalesState`). Nothing for a ticket that is simply on sale.
 */
export function ticketSalesWords(
  ticket: { readonly salesStartsAt?: string; readonly salesEndsAt?: string },
  now: Date,
  timeZone: string,
): { readonly state: TicketSalesState; readonly words?: string } {
  const state = ticketSalesState(ticket, now);
  const when = (iso: string) =>
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  if (state === "ended") return { state, words: "Sales ended" };
  if (state === "not-yet")
    return { state, words: `On sale ${when(ticket.salesStartsAt!)}` };
  return ticket.salesEndsAt
    ? { state, words: `On sale until ${when(ticket.salesEndsAt)}` }
    : { state };
}

function listWords(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
}

/** The rule that applies to a division: its own, or the event's. */
export function divisionRule(
  access: LiveEntryAccess | undefined,
  divisionId: string,
): LiveEntryRule | undefined {
  if (!access) return undefined;
  return (
    access.divisions.find((division) => division.divisionId === divisionId) ??
    access.event
  );
}

export const isMembersOnly = (rule: LiveEntryRule | undefined) =>
  rule?.access === "members_only";

/**
 * Who may enter, in words: "For members of Golden Hour Beach Club. A
 * Founders membership qualifies. Every player on the team needs one." The
 * memberships are named exactly as the server names them; none is priced.
 */
export function membersOnlyWords(
  rule: LiveEntryRule,
  club: LiveEntryAccess["club"],
): string {
  const names = rule.memberships;
  const which =
    rule.narrowed && names.length
      ? `${names.length === 1 ? `A ${names[0]} membership` : `A ${listWords(names)} membership`} qualifies.`
      : names.length
        ? `Any ${club.name} membership qualifies (${names.join(", ")}).`
        : `Any ${club.name} membership qualifies.`;
  const who =
    rule.teamRule === "captain_only"
      ? "Only the team's captain needs one."
      : "Every player on the team needs one.";
  return `For members of ${club.name}. ${which} ${who}`;
}

/** "$144" or "$28.80": the amount as published, whole dollars without cents. */
export function prizeMoney(amountMinor: number, currency: string): string {
  return formatMoney(amountMinor, currency).replace(/\.00$/, "");
}

/** "1st", "3rd–4th". */
export function placeRange(row: { from: number; to: number }): string {
  return row.from === row.to
    ? ordinal(row.from)
    : `${ordinal(row.from)}–${ordinal(row.to)}`;
}

/**
 * "Projected at 12 entries" while the pool still moves with registration
 * (the server's `basis` and `entries`); nothing once it is fixed.
 */
export function projectedWords(
  prize: Pick<LiveDivisionPrize, "basis" | "entries">,
): string | undefined {
  if (prize.basis !== "projected") return undefined;
  return prize.entries === undefined
    ? "Projected"
    : `Projected at ${prize.entries} ${prize.entries === 1 ? "entry" : "entries"}`;
}

/** The divisions that publish prize money, as the server lists them. */
export function prizeDivisions(
  prizes: LivePrizes | undefined,
): readonly LiveDivisionPrize[] {
  return (prizes?.divisions ?? []).filter(
    (division) => division.mode !== "none" && division.table.length > 0,
  );
}

export function prizeOf(
  prizes: LivePrizes | undefined,
  divisionId: string,
): LiveDivisionPrize | undefined {
  return prizeDivisions(prizes).find(
    (division) => division.divisionId === divisionId,
  );
}

/** "Total prize pool $288", with "projected" while any pool still moves. */
export function totalPoolWords(prizes: LivePrizes | undefined) {
  const total = prizes?.total;
  if (!total || prizeDivisions(prizes).length === 0) return undefined;
  return {
    amount: prizeMoney(total.poolMinor, total.currency),
    projected: total.projected,
  };
}

/**
 * The prize beside a final placing: the published amount of the table row
 * the place falls in. Teams sharing a place split the places they span, so
 * when those places are not all in one row the amount is not one the server
 * published and nothing is shown.
 */
export function placingPrize(
  prize: LiveDivisionPrize | undefined,
  placing: { readonly place: number; readonly tied: boolean },
  sharedBy: number,
): string | undefined {
  if (!prize) return undefined;
  const last = placing.place + Math.max(1, sharedBy) - 1;
  const row = prize.table.find(
    (candidate) => candidate.from <= placing.place && last <= candidate.to,
  );
  if (!row || row.amountMinor <= 0) return undefined;
  return prizeMoney(row.amountMinor, prize.currency);
}

export interface PlacingRow {
  readonly teamId: string;
  readonly team: string;
  readonly place: string;
  /** The place as a number: 1 to 3 earn a medal beside the row. */
  readonly rank: number;
  readonly shared: boolean;
  readonly champion: boolean;
  readonly prize?: string;
}

/** A division's final placings as rows, with the prize where one is published. */
export function placingRows(
  division: LiveFinalResults["divisions"][number],
  prize: LiveDivisionPrize | undefined,
): PlacingRow[] {
  const sharedBy = new Map<number, number>();
  for (const placing of division.placings) {
    sharedBy.set(placing.place, (sharedBy.get(placing.place) ?? 0) + 1);
  }
  return [...division.placings]
    .sort((left, right) => left.place - right.place)
    .map((placing) => {
      const amount = placingPrize(
        prize,
        placing,
        sharedBy.get(placing.place) ?? 1,
      );
      return {
        teamId: placing.team.id,
        team: placing.team.name,
        place: ordinal(placing.place),
        rank: placing.place,
        shared: placing.tied,
        champion: placing.place === 1 && !placing.tied,
        ...(amount ? { prize: amount } : {}),
      };
    });
}

/** A person's own final place in a division, with the words that say it. */
export interface OwnPlacing {
  readonly divisionId: string;
  readonly place: number;
  readonly tied: boolean;
  /** "You finished 3rd (shared) in Open." */
  readonly sentence: string;
}

/**
 * A person's own teams' final places, once the club has confirmed the
 * results: never before, so no medal can show early.
 */
export function ownPlacingRows(
  results: LiveFinalResults | undefined,
  teamIds: readonly string[],
  who: "You" | string = "You",
): OwnPlacing[] {
  if (!results || results.phase !== "confirmed") return [];
  const mine = new Set(teamIds);
  return results.divisions.flatMap((division) =>
    division.placings
      .filter((placing) => mine.has(placing.team.id))
      .map((placing) => ({
        divisionId: division.id,
        place: placing.place,
        tied: placing.tied,
        sentence: `${who} finished ${ordinal(placing.place)}${placing.tied ? " (shared)" : ""} in ${division.name}.`,
      })),
  );
}

/** "You finished 3rd (shared) in Open." for a person's own teams. */
export function ownPlacings(
  results: LiveFinalResults | undefined,
  teamIds: readonly string[],
  who: "You" | string = "You",
): string[] {
  return ownPlacingRows(results, teamIds, who).map((row) => row.sentence);
}

/** The day a confirmation was made, in the event's time zone. */
export function confirmedOn(
  iso: string | undefined,
  timeZone: string,
): string | undefined {
  if (!iso) return undefined;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return undefined;
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    timeZone,
  }).format(at);
}
