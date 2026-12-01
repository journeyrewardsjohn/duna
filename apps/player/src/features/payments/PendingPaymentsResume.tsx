/**
 * On every open of the app (and each return to it): payments that were
 * still being confirmed are asked about again, so a purchase the person paid
 * for appears by itself, and one that did not go through says so.
 */
import { useEffect, useRef } from "react";
import { Alert, AppState, Linking } from "react-native";
import { handlePaymentReturnUrl } from "../../../native-payments";
import { usePlayerRuntime } from "../../../runtime";
import { usePaymentRunner } from "./use-payments";

export function PendingPaymentsResume() {
  const { client, refresh } = usePlayerRuntime();
  const { resume } = usePaymentRunner();
  const running = useRef(false);

  useEffect(() => {
    if (!client) return;
    const run = async () => {
      if (running.current) return;
      running.current = true;
      try {
        const resolved = await resume();
        if (resolved.length === 0) return;
        await refresh();
        const paid = resolved.filter(
          (entry) => entry.outcome.outcome === "paid",
        );
        const unpaid = resolved.filter(
          (entry) => entry.outcome.outcome !== "paid",
        );
        const names = (entries: typeof resolved) =>
          entries.map((entry) => entry.payment.title).join(", ");
        Alert.alert(
          paid.length ? "Payment confirmed" : "Payment not made",
          [
            paid.length ? `${names(paid)}: paid and confirmed.` : undefined,
            unpaid.length
              ? `${names(unpaid)}: not paid. Nothing was charged.`
              : undefined,
          ]
            .filter(Boolean)
            .join("\n"),
        );
      } finally {
        running.current = false;
      }
    };
    void run();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void run();
    });
    return () => subscription.remove();
  }, [client, refresh, resume]);

  // A return from a bank's 3-D Secure page goes back to the open sheet.
  useEffect(() => {
    const subscription = Linking.addEventListener("url", ({ url }) => {
      void handlePaymentReturnUrl(url);
    });
    return () => subscription.remove();
  }, []);

  return null;
}
