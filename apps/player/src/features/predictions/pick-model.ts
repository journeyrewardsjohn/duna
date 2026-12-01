/**
 * Picks (M-TOUR): one question on a matchup, answered with free-play
 * credits. Pure: the pick card, "My picks" and the tests read the same
 * state.
 *
 * The rules are the server's (`packages/api/src/prediction-market.ts`):
 * credits are free-play only (never bought, sent to someone or exchanged for
 * anything), a confirmed pick cannot be edited, and a pick is offered only
 * where the server says the event allows it. Nothing here widens them: a
 * junior match never yields a pick card, whatever else is true.
 */
import {
  PREDICTION_PRICE_SCALE,
  predictionMarketLiquidityQuote,
} from "@duna/core";

export type PickSide = "yes" | "no";

/** The part of a market the pick card reads (the API's market is assignable). */
export interface PickMarket {
  readonly id: string;
  readonly subjectType: string;
  readonly subjectId: string;
  readonly title: string;
  readonly yesLabel: string;
  readonly noLabel: string;
  readonly status: "open" | "locked" | "settled" | "void";
  readonly yesPriceBps: number;
  readonly noPriceBps: number;
  readonly lastYesPriceBps: number;
  readonly participantCount: number;
  readonly locksAt?: string;
  readonly resolvedSide?: PickSide;
  readonly history?: readonly {
    readonly recordedAt: string;
    readonly yesPriceBps: number;
  }[];
  readonly viewer: {
    readonly authenticated: boolean;
    readonly positions: readonly {
      readonly side: PickSide;
      readonly shares: number;
      readonly costCredits: number;
      readonly payoutCredits: number;
      readonly status: string;
    }[];
    readonly orders: readonly {
      readonly intent: "buy" | "sell";
      readonly side: PickSide;
      readonly openCredits: number;
      readonly status: string;
    }[];
  };
}

/** What the server said about picks on a match or an event. */
export interface PicksPolicy {
  readonly allowed: boolean;
  readonly reason?: "junior" | "not-competitive" | "unavailable";
}

/** The amounts a pick can be made with, in credits. */
export const PICK_STAKES = [10, 25, 50] as const;
export const DEFAULT_PICK_STAKE = PICK_STAKES[0];

/** The sentence every screen with a balance or a pick carries. */
export const CREDITS_SENTENCE =
  "Credits are for fun. They are free, cannot be bought or sent to anyone, and have no cash value.";

/**
 * Whether a pick card may be drawn at all. A junior match never has one:
 * the junior rule is checked first and nothing overrides it. Otherwise the
 * server's answer decides; no answer means no card.
 */
export function picksShown(input: {
  readonly junior: boolean;
  readonly policy: PicksPolicy | undefined;
}): boolean {
  if (input.junior) return false;
  return input.policy?.allowed === true;
}

export function creditsText(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return rounded.toLocaleString("en-US", { maximumFractionDigits: 1 });
}

function clampPrice(priceBps: number): number {
  return Math.max(100, Math.min(9_900, Math.round(priceBps)));
}

/**
 * Where the people who picked lean, as two whole numbers out of 100. Null
 * until someone has picked: a starting price is not a crowd, and "50 / 50"
 * before anyone has picked would be made up.
 */
export function crowdSplit(
  market: Pick<PickMarket, "yesPriceBps" | "participantCount">,
): { readonly yes: number; readonly no: number } | null {
  if (market.participantCount <= 0) return null;
  const yes = Math.max(1, Math.min(99, Math.round(market.yesPriceBps / 100)));
  return { yes, no: 100 - yes };
}

/**
 * What a pick of `credits` on `side` costs and returns. The price is the one
 * the server fills at when nobody else's pick is waiting (its own formula,
 * shared from `@duna/core`); the limit leaves a little room for a pick that
 * lands a moment earlier. Unused credits come back, so "returns" is "about".
 */
export function pickQuote(
  market: Pick<PickMarket, "lastYesPriceBps">,
  side: PickSide,
  credits: number,
): { readonly limitPriceBps: number; readonly returnsCredits: number } {
  const quote = predictionMarketLiquidityQuote({
    currentYesPriceBps: clampPrice(market.lastYesPriceBps),
    side,
    credits,
  });
  const price = clampPrice(quote.executionSidePriceBps);
  return {
    limitPriceBps: clampPrice(price + 200),
    returnsCredits: Math.floor((credits * PREDICTION_PRICE_SCALE) / price),
  };
}

export interface ViewerPick {
  readonly side: PickSide;
  readonly label: string;
  /** Credits put on it. */
  readonly credits: number;
  /** Credits it returns if it is right (one for each share held). */
  readonly returns: number;
  readonly paid: number;
  readonly status: "open" | "won" | "lost" | "void";
}

function positionStatus(value: string): ViewerPick["status"] {
  return value === "won" || value === "lost" || value === "void"
    ? value
    : "open";
}

/** The viewer's picks on this market, the side they hold most of first. */
export function viewerPicks(market: PickMarket): readonly ViewerPick[] {
  return market.viewer.positions
    .filter((position) => position.shares > 0 || position.status !== "open")
    .map((position) => ({
      side: position.side,
      label: position.side === "yes" ? market.yesLabel : market.noLabel,
      credits: position.costCredits,
      returns: position.shares,
      paid: position.payoutCredits,
      status: positionStatus(position.status),
    }))
    .sort((a, b) => b.credits - a.credits);
}

/** Credits of the viewer's that wait for someone to take the other side. */
export function waitingCredits(market: PickMarket): number {
  return market.viewer.orders
    .filter(
      (order) =>
        order.intent === "buy" &&
        (order.status === "open" || order.status === "partially-filled"),
    )
    .reduce((total, order) => total + order.openCredits, 0);
}

export type PickPhase =
  /** Open: a pick can be made. */
  | "open"
  /** Play began (or the posted time passed): no new picks, none settled. */
  | "closed"
  | "settled"
  | "void";

export function pickPhase(market: Pick<PickMarket, "status">): PickPhase {
  switch (market.status) {
    case "open":
      return "open";
    case "locked":
      return "closed";
    case "settled":
      return "settled";
    default:
      return "void";
  }
}

/**
 * A result changed after picks were settled. The server settles once and
 * keeps it (`ALREADY_SETTLED`), so the pick stays as it was paid and the
 * screen says so instead of quietly showing a pick that disagrees with the
 * score beside it.
 */
export function settledOnEarlierResult(input: {
  readonly market: Pick<PickMarket, "status" | "resolvedSide">;
  /** The side the match shows as the winner now. */
  readonly winner: PickSide | undefined;
}): boolean {
  return (
    input.market.status === "settled" &&
    input.market.resolvedSide !== undefined &&
    input.winner !== undefined &&
    input.market.resolvedSide !== input.winner
  );
}

/** What happened to one pick, in a sentence. */
export function pickOutcomeText(
  pick: ViewerPick,
  options: { readonly corrected?: boolean; readonly settledOn?: string } = {},
): string {
  const credits = `${creditsText(pick.credits)} ${pick.credits === 1 ? "credit" : "credits"}`;
  const corrected = options.corrected
    ? ` The result was corrected after picks were settled${options.settledOn ? ` on ${options.settledOn}` : ""}. Your pick stays as it was settled.`
    : "";
  switch (pick.status) {
    case "won":
      return `You were right. ${credits} returned ${creditsText(pick.paid)}.${corrected}`;
    case "lost":
      return `Not this time. ${credits} on ${pick.label} did not return.${corrected}`;
    case "void":
      return `This match was voided. Your ${credits} came back to your balance.`;
    default:
      return `Your pick: ${credits} on ${pick.label}. Right returns ${creditsText(pick.returns)}.`;
  }
}

/** The line under the two sides when the viewer has not picked. */
export function pickPromptText(market: PickMarket, phase: PickPhase): string {
  if (phase === "closed") return "Picks closed when play began.";
  if (phase === "settled") {
    const winner =
      market.resolvedSide === "yes"
        ? market.yesLabel
        : market.resolvedSide === "no"
          ? market.noLabel
          : undefined;
    return winner ? `Settled: ${winner}.` : "Settled.";
  }
  if (phase === "void")
    return "This match was voided. Every pick on it was returned.";
  const split = crowdSplit(market);
  return split
    ? "Where people who picked lean, out of 100."
    : "Nobody has picked yet.";
}

/* ---------- My picks ---------- */

/** The part of a wallet position "My picks" reads. */
export interface WalletPick {
  readonly id: string;
  readonly marketId: string;
  readonly title: string;
  readonly selectedLabel: string;
  readonly resolvedLabel?: string;
  readonly side: PickSide;
  readonly shares: number;
  readonly costCredits: number;
  readonly payoutCredits: number;
  readonly status: "open" | "won" | "lost" | "void";
  readonly marketStatus: "open" | "locked" | "settled" | "void";
  readonly subjectType: string;
  readonly subjectId: string;
  readonly marketPath: string;
  readonly determinedAt?: string;
  readonly updatedAt: string;
}

export type PickDestination =
  | {
      readonly kind: "pro-match";
      readonly eventSlug: string;
      readonly matchId: string;
    }
  | { readonly kind: "pro-event"; readonly eventSlug: string }
  /** A match of a Duna event: its event is looked up, then `eventMatch`. */
  | { readonly kind: "event-match"; readonly matchId: string }
  | { readonly kind: "event"; readonly eventSlug: string }
  | { readonly kind: "none" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** The screen a pick's row opens: the match it is on. */
export function pickDestination(
  pick: Pick<WalletPick, "subjectType" | "subjectId" | "marketPath">,
): PickDestination {
  const eventSlug = pick.marketPath.match(/^\/events\/([^/?#]+)/)?.[1];
  switch (pick.subjectType) {
    case "pro-match":
      return eventSlug && UUID.test(pick.subjectId)
        ? {
            kind: "pro-match",
            eventSlug: decode(eventSlug),
            matchId: pick.subjectId,
          }
        : { kind: "none" };
    case "pro-event-team":
      return eventSlug
        ? { kind: "pro-event", eventSlug: decode(eventSlug) }
        : { kind: "none" };
    case "match":
      return UUID.test(pick.subjectId)
        ? { kind: "event-match", matchId: pick.subjectId }
        : { kind: "none" };
    case "event-team":
      return eventSlug
        ? { kind: "event", eventSlug: decode(eventSlug) }
        : { kind: "none" };
    default:
      return { kind: "none" };
  }
}

/** The match a ledger line or a waiting pick is about, from its path alone. */
export function pathDestination(marketPath: string): PickDestination {
  const pro = marketPath.match(
    /^\/events\/([^/?#]+)\/match\/[^/?#]+\/([0-9a-f-]{36})(?:[/?#]|$)/i,
  );
  if (pro?.[1] && pro[2] && UUID.test(pro[2]))
    return { kind: "pro-match", eventSlug: decode(pro[1]), matchId: pro[2] };
  const own = marketPath.match(/^\/app\/matches\/([0-9a-f-]{36})(?:[/?#]|$)/i);
  if (own?.[1] && UUID.test(own[1]))
    return { kind: "event-match", matchId: own[1] };
  return { kind: "none" };
}

export interface PickRow {
  readonly id: string;
  readonly title: string;
  readonly chip: {
    readonly tone: "neutral" | "ok" | "warn";
    readonly text: string;
  };
  readonly line: string;
  readonly destination: PickDestination;
  /** One sentence for VoiceOver. */
  readonly sentence: string;
}

export function pickRow(pick: WalletPick): PickRow {
  const view: ViewerPick = {
    side: pick.side,
    label: pick.selectedLabel,
    credits: pick.costCredits,
    returns: pick.shares,
    paid: pick.payoutCredits,
    status: pick.status,
  };
  const chip: PickRow["chip"] =
    pick.status === "won"
      ? { tone: "ok", text: "You were right" }
      : pick.status === "lost"
        ? { tone: "neutral", text: "Not this time" }
        : pick.status === "void"
          ? { tone: "warn", text: "Voided, returned" }
          : pick.marketStatus === "locked"
            ? { tone: "neutral", text: "In play" }
            : { tone: "neutral", text: "Open" };
  // The wallet holds the pick as it was settled; a later correction of the
  // score is said on the match itself, where the score is.
  const line = pickOutcomeText(view);
  return {
    id: pick.id,
    title: pick.title,
    chip,
    line,
    destination: pickDestination(pick),
    sentence: `${pick.title}. ${chip.text}. ${line}`,
  };
}

export interface MyPicksView {
  readonly open: readonly PickRow[];
  readonly settled: readonly PickRow[];
  /** "4 right, 2 wrong"; null before any pick has settled. */
  readonly record: string | null;
  readonly wins: number;
  readonly losses: number;
  readonly voids: number;
}

export function myPicksView(positions: readonly WalletPick[]): MyPicksView {
  const open = positions.filter((pick) => pick.status === "open");
  const settled = positions.filter((pick) => pick.status !== "open");
  const wins = settled.filter((pick) => pick.status === "won").length;
  const losses = settled.filter((pick) => pick.status === "lost").length;
  const voids = settled.filter((pick) => pick.status === "void").length;
  return {
    open: open.map(pickRow),
    settled: settled.map(pickRow),
    record:
      wins + losses > 0
        ? `${wins} right, ${losses} wrong${voids ? `, ${voids} voided` : ""}`
        : voids
          ? `${voids} voided`
          : null,
    wins,
    losses,
    voids,
  };
}

/** A ledger line in plain words ("order-reserve" is not a word people use). */
export function ledgerKindText(kind: string): string {
  switch (kind) {
    case "initial-grant":
      return "Starting credits";
    case "monthly-grant":
      return "Monthly credits";
    case "order-reserve":
      return "Pick made";
    case "price-improvement-refund":
      return "Unused credits returned";
    case "void-refund":
      return "Returned";
    case "settlement-payout":
      return "Pick settled";
    // A corrected or set-aside result moved the pick to what it is owed now.
    case "admin-adjustment":
      return "Result corrected";
    case "share-sale":
      return "Pick sold";
    default:
      return kind.replaceAll("-", " ").replace(/^./, (c) => c.toUpperCase());
  }
}
