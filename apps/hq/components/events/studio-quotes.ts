"use client";

import { report } from "@duna/observability";
import { useEffect, useMemo, useRef, useState } from "react";
import { quoteSetupPricesAction } from "@/app/(next)/(hq)/events/studio-actions";
import { pricesToQuote, type PriceQuote } from "./studio-readiness";
import type { StudioDraft } from "./studio-model";

export interface SetupQuotes {
  readonly quotes: ReadonlyMap<number, PriceQuote>;
  /** `off`: this person doesn't see money, so nothing is asked for. */
  readonly state: "off" | "idle" | "loading" | "ready" | "failed";
  readonly message?: string;
  readonly reference?: string;
  readonly retry: () => void;
}

/**
 * The all-in price and the club's amount for each price in the draft
 * (H-LIVE setup), asked for only when the person may see money and only
 * after typing pauses. Earlier answers stay on screen while new ones load.
 */
export function useSetupQuotes(
  draft: StudioDraft,
  options: { readonly currency: string; readonly enabled: boolean },
): SetupQuotes {
  const prices = useMemo(() => pricesToQuote(draft), [draft]);
  const wanted = prices.join(",");
  const [quotes, setQuotes] = useState<ReadonlyMap<number, PriceQuote>>(
    new Map(),
  );
  const [status, setStatus] = useState<
    Pick<SetupQuotes, "state" | "message" | "reference">
  >({ state: "idle" });
  const [attempt, setAttempt] = useState(0);
  const known = useRef(quotes);
  known.current = quotes;
  const request = useRef(0);
  useEffect(() => {
    if (!options.enabled) return;
    const missing = wanted
      .split(",")
      .filter(Boolean)
      .map(Number)
      .filter((price) => !known.current.has(price));
    if (missing.length === 0) {
      setStatus({ state: "ready" });
      return;
    }
    const current = ++request.current;
    setStatus({ state: "loading" });
    const timer = setTimeout(() => {
      quoteSetupPricesAction({
        currency: options.currency,
        pricesMinor: missing,
      })
        .then((result) => {
          if (current !== request.current) return;
          if (!result.ok) {
            setStatus({
              state: "failed",
              message: result.message,
              ...(result.reference ? { reference: result.reference } : {}),
            });
            return;
          }
          setQuotes((before) => {
            const next = new Map(before);
            for (const entry of result.data) {
              next.set(entry.priceMinor, entry.quote);
            }
            return next;
          });
          setStatus({ state: "ready" });
        })
        .catch((error: unknown) => {
          if (current !== request.current) return;
          const reference = report(error, {
            event: "hq.events.setupQuote.failed",
          });
          setStatus({
            state: "failed",
            message: "The fees didn't load. Nothing was changed.",
            reference,
          });
        });
    }, 400);
    return () => clearTimeout(timer);
  }, [wanted, options.enabled, options.currency, attempt]);
  return {
    quotes,
    ...(options.enabled ? status : { state: "off" as const }),
    retry: () => setAttempt((value) => value + 1),
  };
}
