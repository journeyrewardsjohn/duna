"use server";

import { notSetUpMessage } from "@/lib/setup-message";
import { log } from "@duna/observability";
import type { MoneyActionResult } from "@/components/money/money-action-result";
import { isNotConfiguredAnswer } from "@/components/money/money-data";
import { eventPermissions } from "@/components/events/events-data";
import type { PriceQuote } from "@/components/events/studio-readiness";
import { getHqSession } from "@/components/shell/hq-session";
import { getServerCaller, getServerContext } from "@/lib/api";
import { isPermissionDenied } from "@/lib/permission-denied";

/**
 * The event setup's reads (H-LIVE). What a buyer pays all-in and what the
 * club receives for each price in the draft, from the quote checkout itself
 * uses (`operator.fees.quote`, which only `payments:read` / `payments:write`
 * can call). Nothing is recorded and no rate lives in HQ. Anyone who may
 * not see money gets "denied" and the screen shows no figures.
 */
export async function quoteSetupPricesAction(input: {
  readonly currency: string;
  readonly pricesMinor: readonly number[];
}): Promise<
  MoneyActionResult<readonly { priceMinor: number; quote: PriceQuote }[]>
> {
  const { requestId } = await getServerContext();
  const session = await getHqSession();
  if (!eventPermissions(session).money) {
    return {
      ok: false,
      code: "denied",
      message: "Your role doesn't see the club's money.",
      reference: requestId,
    };
  }
  const prices = [
    ...new Set(
      input.pricesMinor.filter(
        (minor) => Number.isInteger(minor) && minor > 0 && minor <= 100_000_000,
      ),
    ),
  ].slice(0, 24);
  try {
    const caller = await getServerCaller();
    const quotes = await Promise.all(
      prices.map(async (priceMinor) => {
        const answer = await caller.operator.fees.quote({
          priceMinor,
          offeringType: "event",
          currency: input.currency,
          method: "card",
          quantity: 1,
        });
        const quote: PriceQuote =
          answer.status === "ok" && answer.unit === "money"
            ? {
                status: "ok",
                playerPaysMinor: answer.playerPays.amountMinor,
                clubReceivesMinor: answer.clubReceives.amountMinor,
              }
            : {
                status: "unavailable",
                message:
                  answer.status === "unavailable"
                    ? answer.message
                    : "This price can't be quoted in money.",
              };
        return { priceMinor, quote };
      }),
    );
    log.info("hq.events.setupQuote.succeeded", { prices: prices.length });
    return { ok: true, data: quotes };
  } catch (error) {
    if (isPermissionDenied(error)) {
      return {
        ok: false,
        code: "denied",
        message: "Your role doesn't see the club's money.",
        reference: requestId,
      };
    }
    if (isNotConfiguredAnswer(error)) {
      return {
        ok: false,
        code: "not-configured",
        message: await notSetUpMessage({ feature: "Fees" }),
        reference: requestId,
      };
    }
    log.warn("hq.events.setupQuote.failed", {});
    return {
      ok: false,
      code: "failed",
      message: "The fees didn't load. Nothing was changed.",
      reference: requestId,
    };
  }
}
