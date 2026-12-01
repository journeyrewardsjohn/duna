/**
 * What happens around Apple's purchase sheet when someone buys Duna Premium
 * in the app. Pure: the store (StoreKit), the server and the clock are
 * passed in, so every rule here is tested without a device.
 *
 * - Nothing is offered or started for someone who already has Premium from
 *   the web or as complimentary access.
 * - Apple's sheet opens once per attempt.
 * - Premium is on only when the SERVER says so: the app's copy of the
 *   transaction is evidence to present, never the answer.
 * - A transaction is finished with StoreKit only after the server has given
 *   a definite answer. While the server cannot confirm, it stays unfinished,
 *   so StoreKit hands it over again the next time the app opens.
 * - Every way it can end has its own words: bought, restored, waiting for
 *   approval (Ask to Buy), closed, failed, still being confirmed, another
 *   account's subscription, already Premium on the web.
 */
import type { PremiumIapProduct } from "@duna/core";

export type PlanId = PremiumIapProduct["plan"];
export type Interval = PremiumIapProduct["interval"];

/** A product as StoreKit describes it. The price is always StoreKit's string. */
export interface StoreProduct {
  readonly productId: string;
  readonly displayPrice: string;
}

export type StorePurchase =
  | {
      readonly kind: "purchased";
      /** The transaction as Apple signed it. */
      readonly signedTransaction: string;
      readonly productId: string;
      /** Tells StoreKit the purchase has been dealt with. */
      readonly finish: () => Promise<void>;
    }
  /** Waiting for someone else: Ask to Buy, or the bank's approval. */
  | { readonly kind: "pending" }
  | { readonly kind: "cancelled" }
  | { readonly kind: "failed"; readonly code?: string };

export interface PremiumStore {
  readonly products: (
    productIds: readonly string[],
  ) => Promise<readonly StoreProduct[]>;
  readonly purchase: (input: {
    readonly productId: string;
    readonly appAccountToken: string;
  }) => Promise<StorePurchase>;
  /** The subscriptions this Apple Account holds, after syncing with Apple. */
  readonly restore: () => Promise<
    readonly Extract<StorePurchase, { kind: "purchased" }>[]
  >;
  /** Apple's own "Manage subscription" sheet. */
  readonly manage: () => Promise<void>;
  /** Transactions that arrive outside a purchase (an approval, a replay). */
  readonly subscribe: (
    listener: (purchase: Extract<StorePurchase, { kind: "purchased" }>) => void,
  ) => () => void;
}

/** The server's answer to a presented transaction (`player.premium.verify`). */
export interface ServerVerdict {
  readonly outcome:
    | "active"
    | "inactive"
    | "confirming"
    | "other_account"
    | "invalid"
    | "unavailable"
    | "wrong_environment";
  readonly message: string;
  readonly plan?: PlanId;
  readonly interval?: Interval;
  readonly expiresAt?: string | null;
  /** Bought in Apple's test environment: nothing was charged. */
  readonly testPurchase?: boolean;
}

/** What the server says the person has now (`player.premium.status`). */
export interface PremiumStanding {
  readonly purchaseAvailable: boolean;
  readonly unavailableMessage?: string;
  readonly active: boolean;
  readonly plan: "free" | PlanId;
  readonly source: "web" | "app_store" | "complimentary" | "none";
  /** The App Store product held now, when the App Store is the source. */
  readonly appStoreProductId?: string;
}

export type PurchasePhase =
  | { readonly phase: "idle" }
  /** Apple's sheet is open. */
  | { readonly phase: "purchasing"; readonly productId: string }
  /** Apple took the purchase; the server is checking it. */
  | { readonly phase: "confirming" }
  | {
      readonly phase: "done";
      readonly how: "bought" | "restored";
      readonly plan: PlanId;
      readonly interval?: Interval;
      readonly expiresAt?: string | null;
      readonly testPurchase?: boolean;
    }
  | { readonly phase: "pending" }
  | { readonly phase: "cancelled" }
  | { readonly phase: "failed"; readonly message: string }
  /** Taken by Apple, not confirmed by the server within the wait. */
  | { readonly phase: "still-confirming"; readonly message: string }
  | {
      readonly phase: "refused";
      readonly why:
        | "web"
        | "complimentary"
        | "already"
        | "other_account"
        | "not_available"
        | "not_verified"
        | "test_purchase"
        | "ended"
        | "nothing_to_restore";
      readonly message: string;
    };

export const PURCHASE_WORDS = {
  web: "You already have Premium, billed through duna.coach. There is nothing to buy here: a second subscription would charge you twice.",
  complimentary:
    "You already have complimentary Premium+. There is nothing to buy.",
  already: "You already have this plan through the App Store.",
  not_available:
    "Buying Premium in the app is not available yet. Nothing was charged.",
  pending:
    "Your purchase is waiting for approval. Nothing has been charged yet. Premium turns on by itself as soon as it is approved: you do not need to buy again.",
  cancelled: "You closed Apple's sheet. Nothing was charged.",
  failed: "Apple could not complete the purchase. Nothing was charged.",
  still_confirming:
    "Apple has taken your purchase and Duna is still confirming it. You do not need to buy again: Premium turns on by itself, usually within a minute.",
  nothing_to_restore:
    "There is no Duna Premium subscription on this Apple Account to restore.",
  restore_failed:
    "Apple could not be reached to restore purchases. Nothing changed.",
} as const;

export const CONFIRM_WAIT_MS = 25_000;

export function confirmDelayMs(attempt: number): number {
  return attempt < 4 ? 700 : 1_500;
}

/**
 * Why a purchase must not start, if it must not. `undefined` means Apple's
 * sheet may open. Changing plan inside the App Store (Premium to Premium+,
 * monthly to yearly) is allowed: Apple treats it as one subscription.
 */
export function purchaseBlock(
  standing: PremiumStanding,
  productId: string,
): Extract<PurchasePhase, { phase: "refused" }> | undefined {
  if (standing.active && standing.source === "web") {
    return { phase: "refused", why: "web", message: PURCHASE_WORDS.web };
  }
  if (standing.active && standing.source === "complimentary") {
    return {
      phase: "refused",
      why: "complimentary",
      message: PURCHASE_WORDS.complimentary,
    };
  }
  if (!standing.purchaseAvailable) {
    return {
      phase: "refused",
      why: "not_available",
      message: standing.unavailableMessage ?? PURCHASE_WORDS.not_available,
    };
  }
  if (
    standing.active &&
    standing.source === "app_store" &&
    standing.appStoreProductId === productId
  ) {
    return {
      phase: "refused",
      why: "already",
      message: PURCHASE_WORDS.already,
    };
  }
  return undefined;
}

/** Whether the screen offers a purchase at all. */
export function offersPurchase(standing: PremiumStanding): boolean {
  if (!standing.purchaseAvailable) return false;
  return !(
    standing.active &&
    (standing.source === "web" || standing.source === "complimentary")
  );
}

function refusal(
  verdict: ServerVerdict,
): Extract<PurchasePhase, { phase: "refused" }> {
  const why =
    verdict.outcome === "other_account"
      ? ("other_account" as const)
      : verdict.outcome === "wrong_environment"
        ? ("test_purchase" as const)
        : verdict.outcome === "unavailable"
          ? ("not_available" as const)
          : verdict.outcome === "inactive"
            ? ("ended" as const)
            : ("not_verified" as const);
  return { phase: "refused", why, message: verdict.message };
}

/**
 * A server answer that settles the transaction: StoreKit may forget it.
 * "invalid", "unavailable" and "confirming" do not: the transaction is kept
 * so it can be presented again.
 */
function settles(outcome: ServerVerdict["outcome"]): boolean {
  return (
    outcome === "active" ||
    outcome === "inactive" ||
    outcome === "other_account" ||
    outcome === "wrong_environment"
  );
}

interface Timing {
  readonly maxWaitMs?: number;
  readonly sleep?: (milliseconds: number) => Promise<void>;
  readonly now?: () => number;
}

/** Presents one transaction to the server until it answers or the wait is up. */
export async function confirmWithServer(
  input: {
    readonly purchase: Extract<StorePurchase, { kind: "purchased" }>;
    readonly verify: (signedTransaction: string) => Promise<ServerVerdict>;
    readonly how: "bought" | "restored";
  } & Timing,
): Promise<PurchasePhase> {
  const sleep =
    input.sleep ??
    ((milliseconds: number) =>
      new Promise<void>((resolve) => setTimeout(resolve, milliseconds)));
  const now = input.now ?? Date.now;
  const deadline = now() + (input.maxWaitMs ?? CONFIRM_WAIT_MS);
  let last: ServerVerdict | undefined;
  for (let attempt = 0; ; attempt += 1) {
    try {
      last = await input.verify(input.purchase.signedTransaction);
    } catch {
      // A request that did not get through is not an answer; keep asking.
      last = undefined;
    }
    if (last && last.outcome !== "confirming") break;
    if (now() + confirmDelayMs(attempt) > deadline) break;
    await sleep(confirmDelayMs(attempt));
  }
  if (!last || last.outcome === "confirming") {
    return {
      phase: "still-confirming",
      message: PURCHASE_WORDS.still_confirming,
    };
  }
  if (settles(last.outcome)) {
    try {
      await input.purchase.finish();
    } catch {
      // StoreKit hands it over again later; the server's answer stands.
    }
  }
  if (last.outcome === "active" && last.plan) {
    return {
      phase: "done",
      how: input.how,
      plan: last.plan,
      interval: last.interval,
      expiresAt: last.expiresAt,
      ...(last.testPurchase ? { testPurchase: true } : {}),
    };
  }
  return refusal(last);
}

export async function runPurchase(
  input: {
    readonly store: PremiumStore;
    readonly standing: PremiumStanding;
    readonly productId: string;
    readonly appAccountToken: string;
    readonly verify: (signedTransaction: string) => Promise<ServerVerdict>;
    readonly onPhase?: (phase: PurchasePhase) => void;
  } & Timing,
): Promise<PurchasePhase> {
  const blocked = purchaseBlock(input.standing, input.productId);
  if (blocked) return blocked;
  input.onPhase?.({ phase: "purchasing", productId: input.productId });
  let purchase: StorePurchase;
  try {
    purchase = await input.store.purchase({
      productId: input.productId,
      appAccountToken: input.appAccountToken,
    });
  } catch {
    purchase = { kind: "failed" };
  }
  if (purchase.kind === "cancelled") return { phase: "cancelled" };
  if (purchase.kind === "pending") return { phase: "pending" };
  if (purchase.kind === "failed") {
    return { phase: "failed", message: PURCHASE_WORDS.failed };
  }
  input.onPhase?.({ phase: "confirming" });
  return confirmWithServer({ ...input, purchase, how: "bought" });
}

const RESTORE_ORDER: readonly PurchasePhase["phase"][] = [
  "done",
  "still-confirming",
  "refused",
];

/**
 * "Restore purchases": every subscription this Apple Account holds is
 * presented to the server. One that is active for this account turns Premium
 * on; otherwise the most useful refusal is shown (another account's
 * subscription before "it has ended").
 */
export async function runRestore(
  input: {
    readonly store: PremiumStore;
    readonly verify: (signedTransaction: string) => Promise<ServerVerdict>;
    readonly onPhase?: (phase: PurchasePhase) => void;
  } & Timing,
): Promise<PurchasePhase> {
  input.onPhase?.({ phase: "confirming" });
  let held: Awaited<ReturnType<PremiumStore["restore"]>>;
  try {
    held = await input.store.restore();
  } catch {
    return { phase: "failed", message: PURCHASE_WORDS.restore_failed };
  }
  if (held.length === 0) {
    return {
      phase: "refused",
      why: "nothing_to_restore",
      message: PURCHASE_WORDS.nothing_to_restore,
    };
  }
  const results: PurchasePhase[] = [];
  for (const purchase of held) {
    const result = await confirmWithServer({
      ...input,
      purchase,
      how: "restored",
    });
    if (result.phase === "done") return result;
    results.push(result);
  }
  const rank = (phase: PurchasePhase) =>
    RESTORE_ORDER.indexOf(phase.phase) * 10 +
    (phase.phase === "refused" && phase.why === "other_account" ? 0 : 1);
  return [...results].sort((a, b) => rank(a) - rank(b))[0]!;
}

/** The price line for a product: StoreKit's price string and the period. */
export function priceLine(displayPrice: string, interval: Interval): string {
  return `${displayPrice} a ${interval === "month" ? "month" : "year"}`;
}

/**
 * The subscription terms Apple requires beside the button: what it is, how
 * long, what it costs per period, that it renews, and how to cancel.
 */
export function disclosure(input: {
  readonly planName: string;
  readonly interval: Interval;
  readonly displayPrice: string;
}): string {
  const length = input.interval === "month" ? "1 month" : "1 year";
  return `${input.planName}, ${length}: ${priceLine(input.displayPrice, input.interval)}, charged to your Apple Account when you confirm. It renews automatically at the same price every ${input.interval === "month" ? "month" : "year"} until you cancel. Cancel at least 24 hours before the end of the period in your Apple Account's subscriptions (Manage subscription below); you keep Premium until the period you paid for ends.`;
}

/** Where the confirmation leads, by what the person was doing. */
export type PremiumReason =
  "stream" | "video" | "live" | "picks" | "journal" | "comments" | "alerts";

export function premiumReason(
  value: string | undefined,
): PremiumReason | undefined {
  return (
    [
      "stream",
      "video",
      "live",
      "picks",
      "journal",
      "comments",
      "alerts",
    ] as const
  ).find((reason) => reason === value);
}

export interface NextStep {
  readonly label: string;
  readonly line: string;
  readonly go: "back" | "video" | "predictions";
}

export function nextStep(
  reason: PremiumReason | undefined,
  backLabel: string,
): NextStep {
  const back = `Back to ${backLabel}`;
  switch (reason) {
    case "stream":
      return {
        label: back,
        line: "You can add your stream to this match now.",
        go: "back",
      };
    case "journal":
      return {
        label: back,
        line: "Your private match journal is open now.",
        go: "back",
      };
    case "comments":
      return {
        label: back,
        line: "You can comment on matches now.",
        go: "back",
      };
    case "alerts":
      return {
        label: back,
        line: "You can set more than one open-court alert now.",
        go: "back",
      };
    case "picks":
      return {
        label: "Open My picks",
        line: "Your larger monthly free-play credit arrives with the next grant.",
        go: "predictions",
      };
    case "live":
    case "video":
    default:
      return {
        label: "Open Film",
        line: "Your recording and live time are raised now. Record a match or go live.",
        go: "video",
      };
  }
}

/** The heading and line for a finished attempt, the same wherever it shows. */
export function resultCopy(
  phase: PurchasePhase,
  planName: (plan: PlanId) => string,
): { readonly heading: string; readonly body: string } | undefined {
  switch (phase.phase) {
    case "done":
      return {
        heading: `${planName(phase.plan)} is on`,
        body: phase.testPurchase
          ? "Test purchase, made in Apple's test environment. Nothing was charged, and it ends by itself."
          : phase.how === "restored"
            ? "Your App Store subscription is restored on this account."
            : "Apple confirmed your purchase and Duna has turned it on.",
      };
    case "pending":
      return { heading: "Waiting for approval", body: PURCHASE_WORDS.pending };
    case "cancelled":
      return { heading: "Purchase not made", body: PURCHASE_WORDS.cancelled };
    case "failed":
      return { heading: "That didn't go through", body: phase.message };
    case "still-confirming":
      return { heading: "Still confirming", body: phase.message };
    case "refused":
      return {
        heading:
          phase.why === "web" ||
          phase.why === "complimentary" ||
          phase.why === "already"
            ? "You already have Premium"
            : phase.why === "other_account"
              ? "This subscription belongs to another account"
              : phase.why === "nothing_to_restore"
                ? "Nothing to restore"
                : phase.why === "ended"
                  ? "That subscription is not active"
                  : phase.why === "not_available"
                    ? "Not available yet"
                    : "Premium was not turned on",
        body: phase.message,
      };
    default:
      return undefined;
  }
}
