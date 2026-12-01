import type {
  CommunityCommentSummary,
  PredictionMarketView,
  PredictionWallet,
} from "@duna/api";
import { StatusChip } from "@duna/ui/tideline";
import Link from "@/components/site/site-link";
import { ArrowLink } from "@/components/site/link-button";
import {
  buildViewerPredictionSummary,
  formatPredictionAmount,
  viewerPredictionStateLabel,
} from "@/lib/prediction-position";
import {
  CommunityThread,
  type ThreadAccess,
} from "@/components/public/community-thread";
import { ProTicket, type ProOrderTarget } from "./pro-ticket";

function percentage(priceBps: number) {
  return `${(priceBps / 100).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
}

function marketState(market: PredictionMarketView): {
  readonly words: string;
  readonly detail: string;
} {
  const winner =
    market.resolvedSide === "yes"
      ? market.yesLabel
      : market.resolvedSide === "no"
        ? market.noLabel
        : undefined;
  if (market.status === "settled") {
    return {
      words: "Determined",
      detail: `Winning outcome: ${winner ?? "the verified result"}. Open orders are closed and credits are settled.`,
    };
  }
  if (market.status === "locked") {
    return {
      words: "Closed",
      detail: "Orders are closed while the final result is verified.",
    };
  }
  if (market.status === "void") {
    return {
      words: "Void",
      detail:
        "This market did not determine an outcome. Eligible credits were returned.",
    };
  }
  return {
    words: "Open",
    detail: "Orders stay open until the posted close time.",
  };
}

function stamp(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short",
  }).format(new Date(value));
}

/** The crowd's chance for the first outcome over time, as a quiet line. */
function MarketLine({ market }: { readonly market: PredictionMarketView }) {
  const points = market.history.length
    ? market.history
    : [{ recordedAt: "", yesPriceBps: market.yesPriceBps }];
  const series = points.length === 1 ? [points[0]!, points[0]!] : points;
  const width = 640;
  const height = 160;
  const pad = 10;
  const x = (index: number) =>
    pad + (index / Math.max(1, series.length - 1)) * (width - pad * 2);
  const y = (bps: number) =>
    pad + ((10_000 - bps) / 10_000) * (height - pad * 2);
  const path = series
    .map(
      (point, index) =>
        `${index === 0 ? "M" : "L"}${x(index).toFixed(1)},${y(point.yesPriceBps).toFixed(1)}`,
    )
    .join(" ");
  const first = series[0]!.yesPriceBps;
  const last = series.at(-1)!.yesPriceBps;
  return (
    <svg
      aria-label={`${market.yesLabel}: ${percentage(first)} at the start, ${percentage(last)} now, across ${market.history.length} recorded ${market.history.length === 1 ? "price" : "prices"}.`}
      className="pro-market__line"
      role="img"
      viewBox={`0 0 ${width} ${height}`}
    >
      <line
        className="pro-market__grid"
        x1={pad}
        x2={width - pad}
        y1={y(5_000)}
        y2={y(5_000)}
      />
      <path className="pro-market__path" d={path} />
    </svg>
  );
}

/**
 * A Pro Tour market (a match, or one team winning the tournament): the two
 * outcomes with the crowd's chance,
 * its state, the viewer's own position, the order ticket (or the way to
 * sign in, or where the final result lives), the rules it resolves by,
 * who predicted what, and its own conversation. Free play credits only.
 */
export function ProMarket({
  market,
  target,
  defaultSide,
  returnTo,
  wallet,
  conversation,
}: {
  readonly market: PredictionMarketView;
  readonly target: ProOrderTarget;
  readonly defaultSide?: "yes" | "no";
  readonly returnTo: string;
  readonly wallet?: PredictionWallet;
  /** The market's own conversation; tournament markets have none. */
  readonly conversation?: {
    readonly access?: ThreadAccess;
    readonly comments: readonly CommunityCommentSummary[];
  };
}) {
  const state = marketState(market);
  const position = buildViewerPredictionSummary(market);
  const when = market.determinedAt ?? market.locksAt;
  return (
    <div className="pro-market">
      <div className="pro-market__main">
        <div className="pro-market__state">
          <StatusChip tone={market.status === "settled" ? "ok" : "neutral"}>
            {state.words}
          </StatusChip>
          <span className="site-meta">
            {state.detail}
            {when ? (
              <>
                {" "}
                <time className="td-num" dateTime={when}>
                  {stamp(when)}
                </time>
              </>
            ) : null}
          </span>
        </div>
        <ul className="pro-market__odds">
          {(
            [
              ["yes", market.yesLabel, market.yesPriceBps],
              ["no", market.noLabel, market.noPriceBps],
            ] as const
          ).map(([side, label, bps]) => (
            <li key={side}>
              <span className="pro-market__label">{label}</span>
              <b className="td-num">{percentage(bps)}</b>
              <span aria-hidden="true" className="pro-market__bar">
                <span style={{ inlineSize: `${bps / 100}%` }} />
              </span>
            </li>
          ))}
        </ul>
        <MarketLine market={market} />
        <p className="site-meta td-num">
          {market.participantCount}{" "}
          {market.participantCount === 1 ? "predictor" : "predictors"},{" "}
          {formatPredictionAmount(market.volumeCredits)} credits traded.
        </p>
        {position ? (
          <div className="pro-market__mine">
            <p>
              <b>Your position</b>{" "}
              <span className="td-num">
                {formatPredictionAmount(position.totalCommittedCredits)} credits
                committed
              </span>
            </p>
            <ul className="pub-rows">
              {position.sides.map((side) => (
                <li className="pub-row" key={side.side}>
                  <span className="pub-row__main">
                    <b>{side.label}</b>
                    <span className="site-meta td-num">
                      {[
                        side.matchedShares > 0
                          ? `${formatPredictionAmount(side.matchedShares)} shares matched`
                          : undefined,
                        side.openCredits > 0
                          ? `${formatPredictionAmount(side.openCredits)} credits open`
                          : undefined,
                        side.payoutCredits > 0
                          ? `${formatPredictionAmount(side.payoutCredits)} credits settled`
                          : undefined,
                        side.listedShares > 0
                          ? `${formatPredictionAmount(side.listedShares)} shares listed`
                          : undefined,
                      ]
                        .filter(Boolean)
                        .join(", ")}
                    </span>
                  </span>
                  <span className="pub-row__end">
                    {viewerPredictionStateLabel(side.state)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <div className="pro-market__side">
        {market.status !== "open" ? (
          <p className="site-body">
            {market.viewer.authenticated
              ? "Your final position and credit result are in Predictions. "
              : "Sign in to review your prediction history. "}
            <Link
              href={
                market.viewer.authenticated
                  ? "/app/wallet/predictions"
                  : `/sign-in?returnTo=${encodeURIComponent(returnTo)}`
              }
              prefetch={false}
            >
              {market.viewer.authenticated
                ? "Open predictions"
                : "Sign in to review"}
            </Link>
          </p>
        ) : market.viewer.authenticated ? (
          <ProTicket
            defaultSide={defaultSide}
            market={market}
            target={target}
            returnTo={returnTo}
            wallet={wallet}
          />
        ) : (
          <div className="pro-ticket">
            <p className="site-body">
              Every Duna account starts with 1,000 free prediction credits.
              Credits have no cash value and cannot be bought or redeemed.
            </p>
            <ArrowLink
              href={`/sign-in?returnTo=${encodeURIComponent(returnTo)}`}
            >
              Sign in to predict
            </ArrowLink>
          </div>
        )}
      </div>

      <div className="pub-two pro-market__info">
        <section
          aria-labelledby={`${market.id}-rules`}
          className="pro-market__block"
        >
          <h3 className="site-h4" id={`${market.id}-rules`}>
            How it resolves
          </h3>
          <dl className="pub-facts">
            <div>
              <dt>Resolution</dt>
              <dd>{market.rules.resolutionCriteria}</dd>
            </div>
            <div>
              <dt>Verified from</dt>
              <dd>{market.rules.resolutionSource}</dd>
            </div>
            <div>
              <dt>Close</dt>
              <dd>{market.rules.closePolicy}</dd>
            </div>
            <div>
              <dt>Rules version</dt>
              <dd className="td-num">{market.rules.version}</dd>
            </div>
          </dl>
          {market.rules.publicNote ? (
            <p className="site-meta">{market.rules.publicNote}</p>
          ) : null}
        </section>
        <section
          aria-labelledby={`${market.id}-who`}
          className="pro-market__block"
        >
          <h3 className="site-h4" id={`${market.id}-who`}>
            Who predicted what
          </h3>
          {market.predictors.length ? (
            <ul className="pub-rows">
              {market.predictors.map((predictor, index) => (
                <li
                  className="pub-row"
                  key={[predictor.handle, predictor.side, index].join(":")}
                >
                  <span className="pub-row__main">
                    <Link
                      href={`/players/${predictor.handle}`}
                      prefetch={false}
                    >
                      @{predictor.handle}
                    </Link>
                    <span className="site-meta">
                      {predictor.side === "yes"
                        ? market.yesLabel
                        : market.noLabel}
                    </span>
                  </span>
                  <span className="pub-row__fig">
                    <small>
                      {predictor.status === "open"
                        ? "Open"
                        : predictor.status === "won"
                          ? "Won"
                          : predictor.status === "lost"
                            ? "Lost"
                            : "Void"}
                    </small>
                    <span className="td-num">
                      {formatPredictionAmount(predictor.shares)} shares
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="site-meta">No positions yet.</p>
          )}
          <p className="site-meta">
            Prediction activity is public by handle because credits have no cash
            value and cannot be bought or redeemed.
          </p>
        </section>
      </div>

      {conversation ? (
        <CommunityThread
          access={conversation.access}
          comments={conversation.comments}
          returnTo={returnTo}
          subject={{ type: "prediction-market", id: market.id }}
          title="Prediction conversation"
        />
      ) : null}
    </div>
  );
}
