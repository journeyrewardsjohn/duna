/**
 * Shared court bookings in Duna Pro (SPLIT): the words for a booking's
 * split and for the club's balances owed. Pure; tested in
 * `shared-split-model.test.ts`.
 *
 * Money is decided on the server: amounts arrive only for a role that may
 * see them, the front desk gets paid / unpaid without amounts, coaches and
 * scorers get names only. This file renders what is present and never puts
 * a zero, a state or a total where the server sent nothing.
 */
import {
  formatMoneyMinor,
  formatVenueClock,
  formatVenueDateTime,
} from "@duna/core";
import type { GlyphName } from "@duna/ui/native";
import type { DunaApiClient } from "../../../mobile-api";

type OperatorShared = DunaApiClient["operator"]["sharedBookings"];
export type OperatorSplit = Awaited<
  ReturnType<OperatorShared["booking"]["query"]>
>;
export type BalanceOwed = Awaited<
  ReturnType<OperatorShared["balancesOwed"]["query"]>
>[number];
export type DeskMethod = Parameters<
  OperatorShared["recordDeskShare"]["mutate"]
>[0]["method"];
/** The one figure the desk collects (`deskShareQuote`, payments:collect). */
export type DeskShareQuote = Awaited<
  ReturnType<OperatorShared["deskShareQuote"]["query"]>
>;

export type SplitTone = "positive" | "warning" | "text-2";

export interface SplitRow {
  readonly participantId: string;
  readonly name: string;
  readonly state?: {
    readonly word: string;
    readonly icon: GlyphName;
    readonly tone: SplitTone;
  };
  readonly amount?: string;
  /** An unpaid share the desk may record as paid (the server decides). */
  readonly unpaid: boolean;
  /**
   * Whether "Record a share paid at the desk" is offered: `unpaid` when the
   * server said so; `ask` when it sent no state for this viewer (a coach
   * sees names only), so the desk sheet asks the server, which answers with
   * the one figure or refuses in words. Absent for the booker and for a
   * share the server said is settled.
   */
  readonly desk?: "unpaid" | "ask";
  readonly label: string;
}

const STATE: Readonly<
  Record<
    NonNullable<OperatorSplit["shares"][number]["state"]>,
    NonNullable<SplitRow["state"]>
  >
> = {
  paid: { word: "Paid", icon: "success", tone: "positive" },
  unpaid: { word: "Not paid", icon: "schedule", tone: "warning" },
  paying: { word: "Paying now", icon: "pay", tone: "text-2" },
  removed: { word: "Removed", icon: "close", tone: "text-2" },
  covered: { word: "Covered by the booker", icon: "verified", tone: "text-2" },
};

/** Each share as the server sent it: a coach's row is a name and no more. Pure. */
export function splitRows(split: OperatorSplit): readonly SplitRow[] {
  return split.shares.map((share) => {
    const state = share.state ? STATE[share.state] : undefined;
    const name = share.owner
      ? `${share.displayName} (booked it)`
      : share.displayName;
    const amount =
      share.shareMinor === undefined
        ? undefined
        : formatMoneyMinor(share.shareMinor, split.currency);
    return {
      participantId: share.participantId,
      name,
      ...(state ? { state } : {}),
      ...(amount ? { amount } : {}),
      unpaid: share.state === "unpaid",
      ...(share.state === "unpaid"
        ? { desk: "unpaid" as const }
        : share.state === undefined && !share.owner
          ? { desk: "ask" as const }
          : {}),
      label: [name, state?.word, amount].filter(Boolean).join(", "),
    };
  });
}

export interface SplitFacts {
  /** "2 of 4 paid", only with both counts. */
  readonly tally?: string;
  /** "$40.00 unpaid", only with the amount. */
  readonly unpaid?: string;
  /** "Shares are due Sat, Dec 5, 9:00 PM PST". */
  readonly deadline?: string;
  /** "$40.00 owed by the booker" and the like, only with the amount. */
  readonly settlement?: string;
}

const SETTLEMENT_WORDS: Readonly<
  Record<NonNullable<OperatorSplit["settlement"]>["status"], string>
> = {
  charging: "Charging the booker",
  charged: "Charged to the booker",
  "nothing-due": "Nothing due from the booker",
  "action-required": "The booker's bank needs a confirmation",
  owed: "Owed by the booker",
  cleared: "Balance cleared",
  waived: "Balance waived",
};

export function splitFacts(split: OperatorSplit): SplitFacts {
  const tally =
    split.paidCount !== undefined && split.unpaidCount !== undefined
      ? `${split.paidCount} of ${split.paidCount + split.unpaidCount} paid`
      : undefined;
  const unpaid =
    split.unpaidMinor !== undefined && split.unpaidMinor > 0
      ? `${formatMoneyMinor(split.unpaidMinor, split.currency)} unpaid`
      : undefined;
  const deadline = split.shareDeadlineAt
    ? `${split.afterDeadline ? "Shares were due" : "Shares are due"} ${formatVenueDateTime(new Date(split.shareDeadlineAt), split.timeZone)}`
    : undefined;
  const settlement = split.settlement
    ? [
        SETTLEMENT_WORDS[split.settlement.status],
        split.settlement.amountMinor !== undefined
          ? formatMoneyMinor(split.settlement.amountMinor, split.currency)
          : undefined,
      ]
        .filter(Boolean)
        .join(": ")
    : undefined;
  return {
    ...(tally ? { tally } : {}),
    ...(unpaid ? { unpaid } : {}),
    ...(deadline ? { deadline } : {}),
    ...(settlement ? { settlement } : {}),
  };
}

/** A split worth showing: a shared booking, not one paid in full. Pure. */
export function isShared(split: OperatorSplit | undefined): boolean {
  return Boolean(split && split.rule !== "full" && split.shares.length > 0);
}

/** What the desk sheet shows while, and after, it asks for the one figure. */
export type DeskQuoteState =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly quote: DeskShareQuote }
  /** The server's own words. */
  | { readonly kind: "refused"; readonly message: string };

export interface DeskConfirm {
  /** "Record $20.00 from Jonah Kim". */
  readonly title: string;
  /** "Record $20.00". */
  readonly verb: string;
  /** The verb can be pressed: the server sent a figure it will accept. */
  readonly ready: boolean;
  /** Why not, said beside the verb. */
  readonly hint?: string;
  /** The one amount, only from the server's quote (never from the list). */
  readonly amount?: string;
  readonly name: string;
}

/**
 * The desk sheet's words. The amount comes only from `deskShareQuote`: a
 * coach who may collect sees that one figure here and nowhere else, and a
 * refusal is the server's sentence. Pure.
 */
export function deskConfirm(
  state: DeskQuoteState | undefined,
  fallbackName: string,
): DeskConfirm {
  if (!state || state.kind === "loading")
    return {
      title: "Record a share paid at the desk",
      verb: "Record as paid",
      ready: false,
      hint: "Checking the amount with Duna…",
      name: fallbackName,
    };
  if (state.kind === "refused")
    return {
      title: "Record a share paid at the desk",
      verb: "Record as paid",
      ready: false,
      hint: state.message,
      name: fallbackName,
    };
  const amount = formatMoneyMinor(
    state.quote.amountMinor,
    state.quote.currency,
  );
  return {
    title: `Record ${amount} from ${state.quote.displayName}`,
    verb: `Record ${amount}`,
    ready: state.quote.payable,
    ...(state.quote.payable
      ? {}
      : {
          hint: `${state.quote.displayName}'s share is already paid, or can no longer be recorded at the desk.`,
        }),
    amount,
    name: state.quote.displayName,
  };
}

/** Duna's own sentence from a refusal, or a fallback that still helps. Pure. */
export function refusalWords(reason: unknown, fallback: string): string {
  const message = reason instanceof Error ? reason.message.trim() : "";
  return message && message.length <= 240 && !/[{}<>]/.test(message)
    ? message
    : fallback;
}

export const DESK_METHODS: readonly {
  readonly value: DeskMethod;
  readonly label: string;
}[] = [
  { value: "cash", label: "Cash" },
  { value: "card-at-desk-external", label: "Card at the desk" },
  { value: "other", label: "Other" },
];

export interface BalanceRow {
  readonly bookingId: string;
  readonly title: string;
  readonly meta: string;
  readonly amount: string;
  readonly status: { readonly word: string; readonly tone: SplitTone };
  readonly canWaive: boolean;
  readonly label: string;
}

const BALANCE_STATUS: Readonly<
  Record<BalanceOwed["status"], BalanceRow["status"]>
> = {
  owed: { word: "Owed", tone: "warning" },
  "action-required": { word: "Waiting on their bank", tone: "warning" },
  waived: { word: "Waived", tone: "text-2" },
};

/** The club's balances owed, oldest game first. Pure. */
export function balanceRows(
  rows: readonly BalanceOwed[],
): readonly BalanceRow[] {
  return [...rows]
    .sort(
      (a, b) =>
        new Date(a.bookingStartsAt).getTime() -
        new Date(b.bookingStartsAt).getTime(),
    )
    .map((row) => {
      const when = new Date(row.bookingStartsAt);
      const amount = formatMoneyMinor(row.amountMinor, row.currency);
      const status = BALANCE_STATUS[row.status];
      const meta = [
        `${row.courtName}, ${formatVenueDateTime(when, row.timeZone)}`,
        `${row.unpaidShares} unpaid ${row.unpaidShares === 1 ? "share" : "shares"}`,
        row.graceEndsAt && row.status !== "waived"
          ? `to pay by ${formatVenueClock(new Date(row.graceEndsAt), row.timeZone)}, ${new Intl.DateTimeFormat("en-US", { timeZone: row.timeZone, month: "short", day: "numeric" }).format(new Date(row.graceEndsAt))}`
          : undefined,
        row.waiveReason ? `Waived: ${row.waiveReason}` : undefined,
      ]
        .filter(Boolean)
        .join(" · ");
      return {
        bookingId: row.bookingId,
        title: row.ownerName,
        meta,
        amount,
        status,
        canWaive: row.status !== "waived",
        label: `${row.ownerName}, ${amount}, ${status.word}. ${meta}`,
      };
    });
}

/** The server needs a reason of at least three characters. Pure. */
export function waiveReasonReady(reason: string): boolean {
  return reason.trim().length >= 3;
}

/** A refusal for lack of permission: the section hides instead. Pure. */
export function refusedForRole(reason: unknown): boolean {
  const code = (
    reason as { readonly data?: { readonly code?: unknown } } | undefined
  )?.data?.code;
  return code === "FORBIDDEN" || code === "UNAUTHORIZED";
}
