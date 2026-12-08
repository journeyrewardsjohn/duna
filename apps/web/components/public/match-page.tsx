import type {
  CommunityCommentSummary,
  MatchJournalWorkspace,
  PredictionMarketView,
  PredictionWallet,
  VideoSummary,
} from "@duna/api";
import type { MatchSummary } from "@duna/core";
import { Chip, Icon, ProBadge, SectionHeadline } from "@duna/ui/tideline";
import { LaterAvatar } from "@/components/site/kit/later";
import { ArrowLink } from "@/components/site/link-button";
import Link from "@/components/site/site-link";
import { compactPlayerName } from "@/lib/player-name";
import { CommunityThread, type ThreadAccess } from "./community-thread";
import { formatFullDay, publicSourceUrl } from "./format";
import { MatchJournal } from "./match-journal";
import { ProfileSection } from "./section";
import { PredictionMarket } from "./prediction-market";
import { ScoreBoard } from "./score-board";
import { VideoTiles } from "./video-tiles";

export function teamLabel(
  players: readonly { readonly displayName: string }[],
  compact = false,
): string {
  return players
    .map((player) =>
      compact ? compactPlayerName(player.displayName) : player.displayName,
    )
    .join(" / ");
}

const VERIFICATION: Record<MatchSummary["verification"], string> = {
  "live-scored": "Scored live",
  desk: "Entered by the event desk",
  "both-confirmed": "Confirmed by both sides",
  "auto-accepted": "Accepted from the official source",
  "self-reported": "Reported by a player",
  "group-confirmed": "Confirmed by the group",
};

/**
 * A verified match (`/matches/[matchId]`), presented like a Duna Live
 * match: the teams as the headline, the scoreboard on Night court, then the
 * players, the prediction market, film, the private journal and the public
 * conversation. Everything comes from the server; the journal, market and
 * conversation check who may do what on the server.
 */
export function MatchPage({
  match,
  matchId,
  returnTo,
  shareToken,
  videos,
  comments,
  market,
  marketComments,
  wallet,
  journal,
  access,
}: {
  readonly match: MatchSummary;
  readonly matchId: string;
  readonly returnTo: string;
  readonly shareToken?: string;
  readonly videos: readonly VideoSummary[];
  readonly comments: readonly CommunityCommentSummary[];
  readonly market?: PredictionMarketView;
  readonly marketComments: readonly CommunityCommentSummary[];
  readonly wallet?: PredictionWallet;
  readonly journal?: MatchJournalWorkspace;
  readonly access?: ThreadAccess;
}) {
  const teamA = teamLabel(match.teamA, true);
  const teamB = teamLabel(match.teamB, true);
  const source = publicSourceUrl(match.sourceUrl);
  const winnerName = match.winner === "A" ? teamA : teamB;
  const setsWon = match.score.filter(([a, b]) =>
    match.winner === "A" ? a > b : b > a,
  ).length;
  const prediction = match.prediction;
  const status = match.status ?? "verified";
  const live = videos.some((video) => video.status === "live");
  const chips = [
    match.roundLabel,
    match.formatSummary,
    VERIFICATION[match.verification],
  ].filter((chip): chip is string => Boolean(chip));

  return (
    <main
      className="pub-page pub-match"
      data-zone="athletic"
      id="main"
      tabIndex={-1}
    >
      <section aria-labelledby="match-title" className="site-wrap pub-mhero">
        <div className="pub-hero__copy td-rise">
          <p className="pub-byline">
            <Icon name="court" size="nav" />
            <span>
              {match.eventName ?? "Beach volleyball match"},{" "}
              {formatFullDay(match.playedAt)}
            </span>
          </p>
          <SectionHeadline id="match-title" level={1}>
            {`${teamA} vs ${teamB}`}
          </SectionHeadline>
          <ul aria-label="About this match" className="pub-chips">
            <li>
              <Chip kind="taxonomy">{match.venueName}</Chip>
            </li>
            {chips.map((chip) => (
              <li key={chip}>
                <Chip kind="taxonomy">{chip}</Chip>
              </li>
            ))}
          </ul>
          <div className="site-actions">
            <ArrowLink href="/pro#latest-match-updates">Pro Tour</ArrowLink>
            {source ? (
              <a
                className="site-link"
                href={source}
                rel="noreferrer"
                target="_blank"
              >
                <span>Official source</span>
                <span className="td-sr"> (opens in a new tab)</span>
                <Icon name="chevron-right" size="inline" />
              </a>
            ) : null}
          </div>
        </div>
        <div className="td-rise">
          <ScoreBoard
            context={match.venueName}
            lines={[
              `${winnerName} won, ${setsWon} ${setsWon === 1 ? "set" : "sets"} to ${match.score.length - setsWon}.`,
              prediction
                ? `${
                    prediction.outcome === "upset"
                      ? "An upset by the Duna Rating model"
                      : prediction.outcome === "predicted"
                        ? "The outcome the Duna Rating model expected"
                        : "An even matchup by the Duna Rating model"
                  }: ${prediction.teamA.toFixed(0)}% to ${prediction.teamB.toFixed(0)}% before the match.`
                : undefined,
            ]}
            sets={match.score}
            status={status}
            teams={[teamA, teamB]}
            winner={match.winner === "A" ? "home" : "away"}
          />
        </div>
      </section>

      <ProfileSection id="players-title" title="Players">
        <div className="pub-two">
          {(
            [
              ["A", match.teamA, teamA],
              ["B", match.teamB, teamB],
            ] as const
          ).map(([side, players, name]) => (
            <div className="pub-team" key={side}>
              <h3 className="site-h4">
                {name}
                {match.winner === side ? (
                  <span className="td-sr">, winners</span>
                ) : null}
              </h3>
              <ul className="pub-rows">
                {players.map((player) => {
                  const body = (
                    <>
                      <LaterAvatar
                        decorative
                        name={player.displayName}
                        size="md"
                        src={player.avatarUrl}
                      />
                      <span className="pub-row__main">
                        <b>
                          {player.displayName}{" "}
                          <ProBadge rating={player.rating.display} />
                        </b>
                        {player.homeMarket ? (
                          <span className="site-meta">{player.homeMarket}</span>
                        ) : null}
                      </span>
                      <span className="pub-row__fig">
                        <small>Duna Rating</small>
                        <span className="td-num">
                          {player.rating.display.toFixed(2)}
                        </span>
                      </span>
                    </>
                  );
                  return (
                    <li key={player.id}>
                      {player.publicPath ? (
                        <Link
                          className="pub-row pub-row--link pub-person"
                          href={player.publicPath}
                          prefetch={false}
                        >
                          {body}
                        </Link>
                      ) : (
                        <div className="pub-row pub-person">{body}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </ProfileSection>

      {market ? (
        <ProfileSection
          id="market-title"
          lead="What Duna members predicted with free play credits."
          title="Predictions"
        >
          <PredictionMarket
            conversation={{ access, comments: marketComments }}
            market={market}
            matchId={matchId}
            returnTo={returnTo}
            wallet={wallet}
          />
        </ProfileSection>
      ) : null}

      {videos.length ? (
        <ProfileSection
          id="film-title"
          lead="Player-published coverage connected to this match."
          title={live ? "Watch this match live" : "Match replays"}
        >
          <VideoTiles label="Videos of this match" videos={videos} />
        </ProfileSection>
      ) : null}

      <div className="site-wrap pub-sec">
        <MatchJournal
          accessKnown={Boolean(access)}
          matchId={matchId}
          returnTo={`${returnTo}${shareToken ? `?notes=${encodeURIComponent(shareToken)}` : ""}`}
          shareToken={shareToken}
          workspace={journal}
        />
      </div>

      <div className="site-wrap pub-sec">
        <CommunityThread
          access={access}
          comments={comments}
          returnTo={returnTo}
          subject={{ type: "match", id: matchId }}
        />
      </div>
    </main>
  );
}
