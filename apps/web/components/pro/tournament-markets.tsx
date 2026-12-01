"use client";

import type { PredictionMarketView, PredictionWallet } from "@duna/api";
import { Icon } from "@duna/ui/tideline";
import { useId, useState } from "react";
import {
  buildViewerPredictionSummary,
  formatPredictionAmount,
} from "@/lib/prediction-position";
import { CountryChip } from "./pro-parts";
import { percentage } from "./pro-model";
import { ProMarket } from "./pro-market";

function teamName(market: PredictionMarketView) {
  return market.yesLabel.replace(/ wins$/, "");
}

/**
 * "Who wins it all?": every team's contract with the crowd's chance and how
 * it moved, the viewer's own positions, then the chosen contract's market
 * and ticket. The list is rendered by the server, so the prices read without
 * script; choosing a contract needs it. Free play credits only.
 */
export function TournamentMarkets({
  entries,
  eventSlug,
  markets,
  returnTo,
  targetKind = "pro-event-team",
  wallet,
}: {
  readonly entries: readonly {
    readonly externalTeamId: string;
    readonly label: string;
    readonly countryCode?: string;
  }[];
  readonly eventSlug: string;
  readonly markets: readonly PredictionMarketView[];
  readonly returnTo: string;
  readonly targetKind?: "pro-event-team" | "event-team";
  readonly wallet?: PredictionWallet;
}) {
  const initial =
    markets.find((market) => buildViewerPredictionSummary(market)) ??
    markets[0];
  const [selectedId, setSelectedId] = useState(initial?.id);
  const [side, setSide] = useState<"yes" | "no">(
    initial
      ? (buildViewerPredictionSummary(initial)?.sides[0]?.side ?? "yes")
      : "yes",
  );
  const listId = useId();
  const selected =
    markets.find((market) => market.id === selectedId) ?? markets[0];
  if (!selected) return null;
  const entryOf = (market: PredictionMarketView) =>
    entries.find((entry) =>
      market.subjectId.endsWith(`:${entry.externalTeamId}`),
    );
  const externalTeamId = entryOf(selected)?.externalTeamId;
  const choose = (market: PredictionMarketView, next?: "yes" | "no") => {
    setSelectedId(market.id);
    setSide(
      next ?? buildViewerPredictionSummary(market)?.sides[0]?.side ?? "yes",
    );
  };
  return (
    <div className="pro-tmarkets">
      <div className="pro-tmarkets__list">
        <p className="site-meta" id={listId}>
          <span className="td-num">{markets.length}</span> contracts. Choose a
          team to see its market.
        </p>
        <ul aria-labelledby={listId} className="pro-contracts">
          {markets.map((market) => {
            const entry = entryOf(market);
            const first = market.history[0]?.yesPriceBps ?? market.yesPriceBps;
            const trend = market.yesPriceBps - first;
            const mine = buildViewerPredictionSummary(market);
            const chosen = market.id === selected.id;
            return (
              <li key={market.id}>
                <button
                  aria-pressed={chosen}
                  className="pro-contract"
                  onClick={() => choose(market)}
                  type="button"
                >
                  <CountryChip code={entry?.countryCode} />
                  <span className="pro-contract__name">
                    {entry?.label ?? teamName(market)}
                    {mine ? (
                      <span className="site-meta td-num">
                        Your position{" "}
                        {formatPredictionAmount(mine.totalCommittedCredits)}{" "}
                        credits
                      </span>
                    ) : null}
                  </span>
                  <span className="pro-contract__trend site-meta td-num">
                    {trend === 0
                      ? "Steady"
                      : `${trend > 0 ? "+" : "−"}${Math.abs(trend / 100).toFixed(1)} pts`}
                  </span>
                  <b className="pro-contract__price td-num">
                    {percentage(market.yesPriceBps)}
                  </b>
                  {chosen ? (
                    <Icon name="check" size="chip" />
                  ) : (
                    <Icon name="chevron-right" size="chip" />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="pro-tmarkets__chosen">
        <h3 className="site-h4">{teamName(selected)}</h3>
        {externalTeamId ? (
          <ProMarket
            defaultSide={side}
            key={`${selected.id}:${side}`}
            market={selected}
            returnTo={returnTo}
            target={{ kind: targetKind, eventSlug, externalTeamId }}
            wallet={wallet}
          />
        ) : (
          <p className="site-meta">
            This contract is not linked to a team on the entry list yet.
          </p>
        )}
      </div>
    </div>
  );
}
