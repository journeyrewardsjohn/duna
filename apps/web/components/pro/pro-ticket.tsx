"use client";

import type { PredictionMarketView, PredictionWallet } from "@duna/api";
import { predictionMarketLiquidityQuote } from "@duna/core";
import { Button, Field, Icon, NumberInput } from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import {
  placeEventTeamPredictionOrderAction,
  placePredictionSellOrderAction,
  placeProEventTeamPredictionOrderAction,
  placeProMatchPredictionOrderAction,
} from "@/app/predictions/actions";
import { formatPredictionAmount } from "@/lib/prediction-position";
import { tradablePredictionPriceBps } from "@/lib/prediction-market-pricing";

function percentage(priceBps: number) {
  return `${(priceBps / 100).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
}

type Receipt = {
  readonly orderId: string;
  readonly status: string;
  readonly title: string;
  readonly detail: string;
};

/** What an order is for: a pro match, or one team winning a tournament. */
export type ProOrderTarget =
  | {
      readonly kind: "pro-match";
      readonly eventSlug: string;
      readonly matchId: string;
    }
  | {
      readonly kind: "pro-event-team" | "event-team";
      readonly eventSlug: string;
      readonly externalTeamId: string;
    };

/**
 * The order ticket of an open Pro Tour market (a match, or a team winning
 * the tournament), for a signed-in member: buy or
 * sell, the side, the amount, an estimate, then a review step that states
 * the order is final before Confirm records it in the prediction ledger.
 * Free play credits only. The server prices, checks and records every
 * order; this part only gathers the choice.
 */
export function ProTicket({
  market,
  target,
  defaultSide = "yes",
  returnTo,
  wallet,
}: {
  readonly market: PredictionMarketView;
  readonly target: ProOrderTarget;
  readonly defaultSide?: "yes" | "no";
  readonly returnTo: string;
  readonly wallet?: PredictionWallet;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"buy" | "sell">("buy");
  const [side, setSide] = useState<"yes" | "no">(defaultSide);
  const [credits, setCredits] = useState(1);
  const [shares, setShares] = useState(1);
  const [reviewing, setReviewing] = useState(false);
  const [message, setMessage] = useState("");
  const [availableOverride, setAvailableOverride] = useState<number>();
  const [receipt, setReceipt] = useState<Receipt>();
  const [pending, startTransition] = useTransition();
  const sidesId = useId();
  const selectedLabel = side === "yes" ? market.yesLabel : market.noLabel;
  const currentPriceBps =
    side === "yes" ? market.yesPriceBps : market.noPriceBps;
  const quote = predictionMarketLiquidityQuote({
    currentYesPriceBps: tradablePredictionPriceBps(market.yesPriceBps),
    side,
    credits,
  });
  const askBps =
    side === "yes"
      ? (market.yesAskBps ?? currentPriceBps)
      : (market.noAskBps ?? currentPriceBps);
  const buyLimitPriceBps = Math.min(
    9_900,
    Math.max(askBps, quote.executionSidePriceBps + 25),
  );
  const priceBps =
    mode === "buy"
      ? buyLimitPriceBps
      : side === "yes"
        ? (market.bestYesBidBps ?? currentPriceBps)
        : (market.bestNoBidBps ?? currentPriceBps);
  const available = Math.floor(
    availableOverride ?? wallet?.availableCredits ?? 0,
  );
  const availableShares = (option: "yes" | "no") =>
    market.viewer.positions
      .filter(
        (position) => position.side === option && position.status === "open",
      )
      .reduce((sum, position) => sum + position.availableShares, 0);
  const sideShares = availableShares(side);
  const anyShares = availableShares("yes") + availableShares("no");
  const estimatedShares =
    credits /
    ((mode === "buy" ? quote.executionSidePriceBps : priceBps) / 10_000);
  const estimatedProceeds = shares * (priceBps / 10_000);
  const invalid =
    mode === "buy"
      ? credits < 1 || credits > available
      : shares <= 0 || shares > sideShares;

  const chooseMode = (next: "buy" | "sell") => {
    setMode(next);
    setReviewing(false);
    setMessage("");
    if (next === "sell") {
      const nextSide =
        availableShares(side) > 0 ? side : side === "yes" ? "no" : "yes";
      setSide(nextSide);
      setShares(Math.min(1, availableShares(nextSide) || 1));
    }
  };

  const place = () => {
    setMessage("");
    startTransition(async () => {
      if (mode === "sell") {
        const result = await placePredictionSellOrderAction({
          marketId: market.id,
          side,
          shares,
          limitPriceBps: priceBps,
          idempotencyKey: crypto.randomUUID(),
          returnTo,
        });
        if (!result.ok) {
          setMessage(result.error);
          return;
        }
        setReceipt({
          orderId: result.result.orderId,
          status:
            result.result.status === "filled"
              ? "Sale completed"
              : result.result.status === "partially-filled"
                ? "Partly sold"
                : "Sell order open",
          title: `${formatPredictionAmount(shares)} shares, ${selectedLabel}`,
          detail: [
            result.result.proceedsCredits > 0
              ? `${formatPredictionAmount(result.result.proceedsCredits)} credits received`
              : undefined,
            result.result.openShares > 0
              ? `${formatPredictionAmount(result.result.openShares)} shares listed`
              : undefined,
          ]
            .filter(Boolean)
            .join(", "),
        });
        setAvailableOverride(result.result.availableCredits);
        setReviewing(false);
        router.refresh();
        return;
      }
      const shared = {
        credits,
        limitPriceBps: priceBps,
        idempotencyKey: crypto.randomUUID(),
      };
      const result =
        target.kind === "pro-match"
          ? await placeProMatchPredictionOrderAction({
              ...shared,
              eventSlug: target.eventSlug,
              matchId: target.matchId,
              side: side === "yes" ? "A" : "B",
            })
          : target.kind === "pro-event-team"
            ? await placeProEventTeamPredictionOrderAction({
                ...shared,
                eventSlug: target.eventSlug,
                externalTeamId: target.externalTeamId,
                side,
              })
            : await placeEventTeamPredictionOrderAction({
                ...shared,
                eventSlug: target.eventSlug,
                externalTeamId: target.externalTeamId,
                side,
              });
      if (!result.ok) {
        setMessage(result.error);
        return;
      }
      setReviewing(false);
      setReceipt({
        orderId: result.result.orderId,
        status:
          result.result.status === "filled"
            ? "Position confirmed"
            : result.result.status === "partially-filled"
              ? "Position partly confirmed"
              : "Position open in the order book",
        title: `${credits} credits, ${selectedLabel}`,
        detail: [
          result.result.filledShares > 0
            ? `${formatPredictionAmount(result.result.filledShares)} shares matched`
            : undefined,
          result.result.openShares > 0
            ? `${formatPredictionAmount(result.result.openShares)} shares open`
            : undefined,
        ]
          .filter(Boolean)
          .join(", "),
      });
      setAvailableOverride(result.result.availableCredits);
      router.refresh();
    });
  };

  return (
    <div className="pro-ticket">
      <p className="pro-ticket__credits">
        <span className="site-meta">Prediction credits</span>
        <b className="td-num">{available.toLocaleString("en-US")} available</b>
      </p>
      {receipt ? (
        <p
          className="pro-ticket__receipt"
          data-order-id={receipt.orderId}
          role="status"
        >
          <Icon name="success" size="control" />
          <span>
            <b>{receipt.status}</b>
            <span className="site-meta">
              {receipt.title}
              {receipt.detail ? `. ${receipt.detail}.` : "."}
            </span>
          </span>
        </p>
      ) : null}
      <div aria-label="Buy or sell" className="pro-ticket__seg" role="group">
        <button
          aria-pressed={mode === "buy"}
          onClick={() => chooseMode("buy")}
          type="button"
        >
          Buy
        </button>
        <button
          aria-pressed={mode === "sell"}
          disabled={anyShares <= 0}
          onClick={() => chooseMode("sell")}
          title={
            anyShares > 0
              ? "Sell matched shares"
              : "You need matched shares before you can sell"
          }
          type="button"
        >
          Sell
        </button>
      </div>
      <div aria-labelledby={sidesId} className="pro-ticket__sides" role="group">
        <span className="td-sr" id={sidesId}>
          Outcome
        </span>
        {(["yes", "no"] as const).map((option) => (
          <button
            aria-pressed={side === option}
            disabled={mode === "sell" && availableShares(option) <= 0}
            key={option}
            onClick={() => {
              setSide(option);
              setReviewing(false);
            }}
            type="button"
          >
            <span>{option === "yes" ? market.yesLabel : market.noLabel}</span>
            <b className="td-num">
              {percentage(
                option === "yes" ? market.yesPriceBps : market.noPriceBps,
              )}
            </b>
            {mode === "sell" ? (
              <small className="td-num">
                {formatPredictionAmount(availableShares(option))} available
              </small>
            ) : null}
          </button>
        ))}
      </div>
      {mode === "buy" ? (
        <Field label="Credits to use">
          <NumberInput
            max={Math.max(1, available)}
            min={1}
            onValueChange={(value) =>
              setCredits(Math.max(1, Math.min(available, value ?? 1)))
            }
            value={credits}
          />
        </Field>
      ) : (
        <Field label="Shares to sell">
          <NumberInput
            max={Math.max(0, sideShares)}
            min={0.001}
            onValueChange={(value) =>
              setShares(Math.min(sideShares, Math.max(0.001, value ?? 0.001)))
            }
            step={0.001}
            value={shares}
          />
        </Field>
      )}
      <p className="pro-ticket__estimate">
        <span className="site-meta">
          {mode === "buy" ? "Estimated position" : "Estimated return"}
        </span>
        <b className="td-num">
          {mode === "buy"
            ? `${formatPredictionAmount(estimatedShares)} shares`
            : `${formatPredictionAmount(estimatedProceeds)} credits`}
        </b>
        <span className="site-meta">
          {mode === "buy"
            ? `Estimated fill at ${percentage(quote.executionSidePriceBps)}. It moves this market to ${percentage(side === "yes" ? quote.nextYesPriceBps : 10_000 - quote.nextYesPriceBps)}.`
            : "What you receive depends on matching demand at this price."}
        </span>
      </p>
      {reviewing ? (
        <div className="pro-ticket__review">
          <p>
            <b>{mode === "buy" ? "Final position" : "Final sell order"}</b>
            <span className="td-num">
              {mode === "buy"
                ? `${credits} credits, ${selectedLabel}`
                : `${formatPredictionAmount(shares)} shares, ${selectedLabel}`}
            </span>
            <span className="site-meta">
              This order is final. It enters Duna’s prediction ledger and cannot
              be edited or transferred.
            </span>
          </p>
          <div className="site-actions">
            <Button loading={pending} onClick={place} variant="primary">
              Confirm
            </Button>
            <Button onClick={() => setReviewing(false)} variant="ghost">
              Back
            </Button>
          </div>
        </div>
      ) : (
        <Button
          block
          disabled={invalid}
          onClick={() => setReviewing(true)}
          variant="secondary"
        >
          {mode === "buy"
            ? `Review ${credits}-credit position`
            : `Review sale of ${formatPredictionAmount(shares)} shares`}
        </Button>
      )}
      <p className="site-meta">
        Free play credits only: no purchase, cash value, prizes, transfer or
        redemption. Your handle appears publicly once a position matches.
      </p>
      {message ? (
        <p className="site-meta" role="alert">
          {message}
        </p>
      ) : null}
    </div>
  );
}
