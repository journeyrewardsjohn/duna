/**
 * What happens around a native payment sheet, for every kind of purchase.
 * Pure: the sheet, the server reads and the clock are passed in.
 *
 * - The sheet opens once per attempt, however often the button is tapped.
 * - Closing the sheet tells the server, which makes the payment unpayable
 *   and releases what was held. If a payment had gone through after all, the
 *   answer is "paid", never "cancelled".
 * - After the sheet completes, the answer comes from the server's order: paid
 *   (with its receipt), not charged, or still being confirmed after a bounded
 *   wait. A payment still being confirmed is remembered and picked up again
 *   the next time the app opens.
 */
import type { PaymentCharge } from "@duna/core";

export interface ServerOutcome {
  readonly orderId: string;
  readonly outcome: "paid" | "pending" | "cancelled" | "failed";
  readonly receipt: PaymentCharge & { readonly creditsApplied: number };
  readonly followOn?: "waiting" | "needs-credits";
  readonly heldUntil?: string;
}

export type PaymentResult =
  | { readonly kind: "paid"; readonly outcome: ServerOutcome }
  /** The buyer closed the sheet, or the payment did not go through. */
  | { readonly kind: "not-charged"; readonly reason: "cancelled" | "declined" }
  /** Not known yet. The purchase appears by itself once it is. */
  | { readonly kind: "confirming"; readonly outcome?: ServerOutcome };

export const CONFIRM_WAIT_MS = 25_000;

export function confirmDelayMs(attempt: number): number {
  return attempt < 4 ? 700 : 1_500;
}

export async function settlePayment(input: {
  readonly present: () => Promise<"completed" | "cancelled">;
  readonly readOutcome: () => Promise<ServerOutcome>;
  readonly cancel: () => Promise<ServerOutcome>;
  readonly onConfirming?: () => void;
  readonly maxWaitMs?: number;
  readonly sleep?: (milliseconds: number) => Promise<void>;
  readonly now?: () => number;
}): Promise<PaymentResult> {
  const sleep =
    input.sleep ??
    ((milliseconds: number) =>
      new Promise<void>((resolve) => setTimeout(resolve, milliseconds)));
  const now = input.now ?? Date.now;
  const presented = await input.present();
  if (presented === "cancelled") {
    try {
      const cancelled = await input.cancel();
      if (cancelled.outcome === "paid") {
        return { kind: "paid", outcome: cancelled };
      }
      if (cancelled.outcome === "pending") {
        return { kind: "confirming", outcome: cancelled };
      }
    } catch {
      // The hold ends by itself when it expires; nothing was charged.
    }
    return { kind: "not-charged", reason: "cancelled" };
  }
  input.onConfirming?.();
  const deadline = now() + (input.maxWaitMs ?? CONFIRM_WAIT_MS);
  let last: ServerOutcome | undefined;
  for (let attempt = 0; ; attempt += 1) {
    try {
      last = await input.readOutcome();
      if (last.outcome === "paid") return { kind: "paid", outcome: last };
      if (last.outcome === "failed" || last.outcome === "cancelled") {
        return { kind: "not-charged", reason: "declined" };
      }
    } catch {
      // A failed read is not an answer; keep asking until the wait is up.
    }
    if (now() + confirmDelayMs(attempt) > deadline) break;
    await sleep(confirmDelayMs(attempt));
  }
  return { kind: "confirming", outcome: last };
}

/**
 * Runs one attempt at a time: a second tap while the first is in flight gets
 * the first attempt's result instead of opening a second payment.
 */
export function singleFlight<Result>() {
  let running: Promise<Result> | undefined;
  return (attempt: () => Promise<Result>): Promise<Result> => {
    running ??= attempt().finally(() => {
      running = undefined;
    });
    return running;
  };
}

/** A payment the app could not confirm before the person moved on. */
export interface PendingPayment {
  readonly orderId?: string;
  readonly paymentIntentId?: string;
  readonly title: string;
  readonly startedAt: string;
}

const PENDING_KEEP_MS = 3 * 24 * 60 * 60_000;

export function pendingPaymentKey(payment: PendingPayment): string {
  return payment.orderId ?? payment.paymentIntentId ?? payment.startedAt;
}

export function addPendingPayment(
  list: readonly PendingPayment[],
  payment: PendingPayment,
): readonly PendingPayment[] {
  const key = pendingPaymentKey(payment);
  return [
    ...list.filter((entry) => pendingPaymentKey(entry) !== key),
    payment,
  ];
}

/**
 * Asks the server about each remembered payment once. Those with an answer
 * are returned and forgotten; those still unknown are kept, until they are
 * too old to matter (the server has ended them by then).
 */
export async function resumePendingPayments(input: {
  readonly list: readonly PendingPayment[];
  readonly readOutcome: (payment: PendingPayment) => Promise<ServerOutcome>;
  readonly now: number;
}): Promise<{
  readonly remaining: readonly PendingPayment[];
  readonly resolved: readonly {
    readonly payment: PendingPayment;
    readonly outcome: ServerOutcome;
  }[];
}> {
  const remaining: PendingPayment[] = [];
  const resolved: { payment: PendingPayment; outcome: ServerOutcome }[] = [];
  for (const payment of input.list) {
    if (input.now - Date.parse(payment.startedAt) > PENDING_KEEP_MS) continue;
    try {
      const outcome = await input.readOutcome(payment);
      if (outcome.outcome === "pending") remaining.push(payment);
      else resolved.push({ payment, outcome });
    } catch {
      remaining.push(payment);
    }
  }
  return { remaining, resolved };
}

/** The words for a result, the same on every screen. */
export function paymentResultCopy(
  result: PaymentResult,
  title: string,
): { readonly heading: string; readonly body: string } {
  if (result.kind === "paid") {
    return { heading: "Confirmed", body: `${title} is paid and confirmed.` };
  }
  if (result.kind === "not-charged") {
    return result.reason === "cancelled"
      ? {
          heading: "Payment not made",
          body: "You closed the payment sheet. Nothing was charged.",
        }
      : {
          heading: "Payment did not go through",
          body: "Your payment method was not charged. You can try again.",
        };
  }
  return result.outcome?.followOn === "needs-credits"
    ? {
        heading: "Membership active, booking held",
        body: "Your membership is paid. Your credits were used elsewhere before the booking could complete, so it is held for now. Add credits to finish it.",
      }
    : {
        heading: "Your payment is being confirmed",
        body: `This is taking longer than usual. You do not need to pay again: ${title} will appear by itself as soon as it is confirmed.`,
      };
}
