/**
 * My picks on the web (`/app/wallet/predictions`): the words for a balance
 * of free-play credits and the picks made with them. Ported from the Player
 * app's `apps/player/src/features/predictions/pick-model.ts` (the pure parts
 * a page with no pick button uses); `pick-model.test.ts` fails when either
 * side changes a word.
 *
 * Credits are free-play only: never bought, sent to someone or exchanged
 * for anything. Nothing here shows a price, a value or a return as money.
 */

export type PickSide = "yes" | "no";

/** The sentence every screen with a balance or a pick carries. */
export const CREDITS_SENTENCE =
  "Credits are for fun. They are free, cannot be bought or sent to anyone, and have no cash value.";

export function creditsText(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return rounded.toLocaleString("en-US", { maximumFractionDigits: 1 });
}

/**
 * Where the people who picked lean, as two whole numbers out of 100. Null
 * until someone has picked: a starting price is not a crowd, and "50 / 50"
 * before anyone has picked would be made up.
 */
export function crowdSplit(market: {
  readonly yesPriceBps: number;
  readonly participantCount: number;
}): { readonly yes: number; readonly no: number } | null {
  if (market.participantCount <= 0) return null;
  const yes = Math.max(1, Math.min(99, Math.round(market.yesPriceBps / 100)));
  return { yes, no: 100 - yes };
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

/** Where a pick's row leads: its matchup's own page, when the path is ours. */
export function pickHref(marketPath: string | undefined): string | undefined {
  return marketPath && /^\/(?!\/)/.test(marketPath) ? marketPath : undefined;
}

export interface PickRow {
  readonly id: string;
  readonly title: string;
  readonly chip: {
    readonly tone: "neutral" | "ok" | "warn";
    readonly text: string;
  };
  readonly line: string;
  readonly href: string | undefined;
  /** The same in one sentence, as the Player app says it. */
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
    href: pickHref(pick.marketPath),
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
