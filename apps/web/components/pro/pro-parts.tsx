import { Icon, StatusChip } from "@duna/ui/tideline";
import type { ReactNode } from "react";
import { formatPredictionAmount } from "@/lib/prediction-position";
import Link from "@/components/site/site-link";
import {
  percentage,
  playerHref,
  type RowMatch,
  type RowPlayer,
  setsWon,
  statusWords,
} from "./pro-model";

/**
 * Shared parts of the Pro Tour pages: the country chip, the players of a
 * team with their Duna links, and the match row every list uses. Server
 * components; nothing here needs script.
 */

/** A country as its code in a small outlined chip (no flag sheet). */
export function CountryChip({ code }: { readonly code?: string }) {
  if (!code) return null;
  return (
    <span className="pro-country" title={code}>
      {code}
    </span>
  );
}

/** "A / B", each name a link to the player's page when there is one. */
export function TeamPlayers({
  players,
  linked = true,
}: {
  readonly players: readonly RowPlayer[];
  readonly linked?: boolean;
}) {
  return (
    <span className="pro-players">
      {players.map((player, index) => {
        const href = linked ? playerHref(player) : undefined;
        return (
          <span key={`${player.name}-${index}`}>
            {index > 0 ? <span aria-hidden="true"> / </span> : null}
            {href ? (
              <Link href={href} prefetch={false}>
                {player.name}
              </Link>
            ) : (
              player.name
            )}
          </span>
        );
      })}
    </span>
  );
}

function RowTeamLine({
  match,
  side,
}: {
  readonly match: RowMatch;
  readonly side: "A" | "B";
}) {
  const team = side === "A" ? match.teams[0] : match.teams[1];
  const winner = match.winner === side;
  return (
    <span className="pro-mrow__team" data-winner={winner ? "" : undefined}>
      <CountryChip code={team.countryCode} />
      <span className="pro-mrow__name">
        {team.label}
        {winner ? <span className="td-sr">, winners</span> : null}
      </span>
      {winner ? (
        <span aria-hidden="true" className="pro-mrow__check">
          <Icon name="check" size="chip" />
        </span>
      ) : null}
      <span className="pro-mrow__sets td-num">
        {match.sets.length > 0 ? (
          <>
            <span className="td-sr">Sets: </span>
            {match.sets.map((set, index) => {
              const score = side === "A" ? set.a : set.b;
              const won = side === "A" ? set.a > set.b : set.b > set.a;
              return (
                <span
                  data-current={
                    match.status === "live" && match.currentSet === index + 1
                      ? ""
                      : undefined
                  }
                  data-won={won ? "" : undefined}
                  key={index}
                >
                  {score}
                </span>
              );
            })}
            <b className="pro-mrow__total">
              <span className="td-sr">, sets won </span>
              {setsWon(match.sets, side)}
            </b>
          </>
        ) : null}
      </span>
    </span>
  );
}

/** One match: its state, round and time, both teams with their set scores. */
export function MatchRow({ match }: { readonly match: RowMatch }) {
  const body = (
    <>
      <span className="pro-mrow__top">
        {match.status === "live" ? (
          <StatusChip tone="live">Live</StatusChip>
        ) : (
          <span className="pro-mrow__state">{statusWords(match.status)}</span>
        )}
        <span className="pro-mrow__round">
          {[match.round, match.context].filter(Boolean).join(" · ")}
        </span>
        {match.when ? (
          <span className="pro-mrow__when td-num">{match.when}</span>
        ) : null}
      </span>
      <RowTeamLine match={match} side="A" />
      <RowTeamLine match={match} side="B" />
      {match.sets.length === 0 && match.status !== "completed" ? (
        <span className="pro-mrow__note">
          {match.status === "live"
            ? "Waiting for the first point"
            : "Not started"}
        </span>
      ) : null}
      {match.market ? (
        <span className="pro-mrow__market td-num">
          Crowd: {match.market.yesLabel} {percentage(match.market.yesPriceBps)},{" "}
          {match.market.noLabel} {percentage(match.market.noPriceBps)} ·{" "}
          {match.market.participantCount}{" "}
          {match.market.participantCount === 1 ? "predictor" : "predictors"}
          {match.market.mine
            ? ` · your position ${formatPredictionAmount(match.market.mine)} credits`
            : ""}
        </span>
      ) : null}
    </>
  );
  return match.href ? (
    <Link
      className="pro-mrow pro-mrow--link"
      data-status={match.status}
      href={match.href}
      prefetch={false}
    >
      {body}
    </Link>
  ) : (
    <div className="pro-mrow" data-status={match.status}>
      {body}
    </div>
  );
}

/** A grid of match rows. */
export function MatchRows({
  matches,
  label,
}: {
  readonly matches: readonly RowMatch[];
  readonly label: string;
}) {
  return (
    <ul aria-label={label} className="pro-mrows">
      {matches.map((match) => (
        <li key={match.id}>
          <MatchRow match={match} />
        </li>
      ))}
    </ul>
  );
}

/** "See all 24 …": more rows behind a disclosure that works without script. */
export function More({
  summary,
  children,
}: {
  readonly summary: string;
  readonly children: ReactNode;
}) {
  return (
    <details className="pro-more">
      <summary>
        <span>{summary}</span>
        <Icon name="chevron-down" size="inline" />
      </summary>
      {children}
    </details>
  );
}

/** A quiet line for a section with nothing to show yet. */
export function Quiet({ children }: { readonly children: ReactNode }) {
  return <p className="pro-quiet">{children}</p>;
}

/** An outbound link that says it opens a new tab. */
export function OutLink({
  href,
  children,
  className = "site-link",
}: {
  readonly href: string;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <a className={className} href={href} rel="noreferrer" target="_blank">
      <span>{children}</span>
      <span className="td-sr"> (opens in a new tab)</span>
      <Icon name="chevron-right" size="inline" />
    </a>
  );
}
