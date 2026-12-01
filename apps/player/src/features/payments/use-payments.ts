/**
 * One way to pay with the native sheet, for every purchase in the app: the
 * sheet may open only for the server's quote, closing it cancels on the
 * server, the answer comes from the server's order, and a payment still
 * being confirmed is remembered and resumed on the next open.
 */
import type { PaymentCharge } from "@duna/core";
import { report } from "@duna/observability";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useRef } from "react";
import { Alert } from "react-native";
import {
  presentNativePayment,
  type NativePaymentSheet,
} from "../../../native-payments";
import { usePlayerRuntime } from "../../../runtime";
import {
  addPendingPayment,
  pendingPaymentKey,
  resumePendingPayments,
  settlePayment,
  singleFlight,
  type PaymentResult,
  type PendingPayment,
  type ServerOutcome,
} from "./payment-flow";

const PENDING_KEY = "duna.payments.pending.v1";

async function readPending(): Promise<readonly PendingPayment[]> {
  try {
    const stored = await AsyncStorage.getItem(PENDING_KEY);
    const parsed: unknown = stored ? JSON.parse(stored) : [];
    return Array.isArray(parsed) ? (parsed as PendingPayment[]) : [];
  } catch {
    return [];
  }
}

async function writePending(list: readonly PendingPayment[]) {
  await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(list)).catch(
    () => undefined,
  );
}

export interface PaymentRequest {
  readonly title: string;
  readonly sheet: NativePaymentSheet;
  /** The server's quote the buyer was shown. The sheet must match it. */
  readonly quote?: PaymentCharge;
  /** The order the answer is read from (and cancelled through). */
  readonly orderId?: string;
  readonly customerName?: string;
  readonly onConfirming?: () => void;
  /**
   * The screen showed a price before tax: confirm the taxed total first.
   * Screens with their own review of the server's charge leave this off.
   */
  readonly confirmTax?: boolean;
}

type CheckoutReference =
  { readonly orderId: string } | { readonly paymentIntentId: string };

function referenceOf(request: {
  readonly orderId?: string;
  readonly paymentIntentId?: string;
}): CheckoutReference | undefined {
  if (request.orderId) return { orderId: request.orderId };
  if (request.paymentIntentId) {
    return { paymentIntentId: request.paymentIntentId };
  }
  return undefined;
}

export function usePaymentRunner() {
  const { client } = usePlayerRuntime();
  const flight = useRef(singleFlight<PaymentResult>()).current;

  const readOutcome = useCallback(
    async (reference: CheckoutReference): Promise<ServerOutcome> => {
      if (!client) throw new Error("Sign in to see this purchase.");
      return client.player.paymentOutcome.query(reference);
    },
    [client],
  );

  /** Opens the sheet for one purchase and resolves from the server. */
  const pay = useCallback(
    (request: PaymentRequest): Promise<PaymentResult> =>
      flight(async () => {
        const reference = referenceOf({
          orderId: request.orderId,
          paymentIntentId: request.sheet.paymentIntentId,
        });
        if (!client || !reference) {
          throw new Error("Payment is not available right now.");
        }
        const pending: PendingPayment = {
          ...reference,
          title: request.title,
          startedAt: new Date().toISOString(),
        };
        const result = await settlePayment({
          present: async () => {
            if (
              request.confirmTax &&
              !(await confirmTaxedTotal(request.quote))
            ) {
              return "cancelled";
            }
            return presentNativePayment({
              paymentSheet: request.sheet,
              customerName: request.customerName,
              quote: request.quote,
            });
          },
          readOutcome: () => readOutcome(reference),
          cancel: () => client.player.cancelCheckout.mutate(reference),
          onConfirming: () => {
            // Remembered before the wait, so killing the app here loses
            // nothing: the next open asks the server again.
            void readPending().then((list) =>
              writePending(addPendingPayment(list, pending)),
            );
            request.onConfirming?.();
          },
        });
        if (result.kind !== "confirming") {
          const list = await readPending();
          await writePending(
            list.filter(
              (entry) =>
                pendingPaymentKey(entry) !== pendingPaymentKey(pending),
            ),
          );
        }
        return result;
      }),
    [client, flight, readOutcome],
  );

  /**
   * Opens the sheet for a payment that is only authorised now (taken later,
   * when the membership it depends on is paid). No outcome is read here.
   */
  const authorise = useCallback(
    (request: Pick<PaymentRequest, "sheet" | "quote">) =>
      presentNativePayment({
        paymentSheet: request.sheet,
        quote: request.quote,
      }),
    [],
  );

  /** Tells the server the buyer backed out before the sheet opened. */
  const abandon = useCallback(
    async (reference: {
      readonly orderId?: string;
      readonly paymentIntentId?: string;
    }) => {
      const target = referenceOf(reference);
      if (!client || !target) return;
      await client.player.cancelCheckout
        .mutate(target)
        .catch((error: unknown) => {
          report(error, { event: "player.payment.abandon_failed" });
        });
    },
    [client],
  );

  /** Asks the server about payments that were still being confirmed. */
  const resume = useCallback(async () => {
    if (!client) return [];
    const list = await readPending();
    if (list.length === 0) return [];
    const result = await resumePendingPayments({
      list,
      now: Date.now(),
      readOutcome: (payment) => {
        const reference = referenceOf(payment);
        if (!reference) throw new Error("No reference");
        return readOutcome(reference);
      },
    });
    await writePending(result.remaining);
    return result.resolved;
  }, [client, readOutcome]);

  return { pay, authorise, abandon, resume, readOutcome };
}

function formatMoney(amountMinor: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  }).format(amountMinor / 100);
}

/**
 * When tax was added to the price the buyer saw, the new total is shown and
 * confirmed before the sheet opens. Resolves true at once when no tax was
 * added. Declining charges nothing.
 */
export function confirmTaxedTotal(
  charge: PaymentCharge | undefined,
): Promise<boolean> {
  if (!charge || charge.taxMinor <= 0) return Promise.resolve(true);
  return new Promise((resolve) => {
    Alert.alert(
      `Total with tax: ${formatMoney(charge.totalMinor, charge.currency)}`,
      [
        ...charge.lines.map(
          (line) =>
            `${line.label}: ${formatMoney(line.amountMinor, charge.currency)}`,
        ),
        `Tax: ${formatMoney(charge.taxMinor, charge.currency)}`,
        "Nothing has been charged yet.",
      ].join("\n"),
      [
        { text: "Not now", style: "cancel", onPress: () => resolve(false) },
        {
          text: `Pay ${formatMoney(charge.totalMinor, charge.currency)}`,
          onPress: () => resolve(true),
        },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}
