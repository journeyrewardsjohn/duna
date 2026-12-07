import type {
  CommunityCommentSummary,
  PredictionMarketView,
  PredictionWallet,
  PublicProMatchDetail,
  VideoSummary,
} from "@duna/api";
import {
  Chip,
  Icon,
  ProBadge,
  SectionHeadline,
  StatusChip,
} from "@duna/ui/tideline";
import {
  CommunityThread,
  type ThreadAccess,
} from "@/components/public/community-thread";
import { ProfileSection } from "@/components/public/section";
import { VideoTiles } from "@/components/public/video-tiles";
import Link from "@/components/site/site-link";
import { professionalMatchJsonLd, serializeJsonLd } from "@/lib/pro-seo";
import { CountryChip, OutLink, Quiet } from "./pro-parts";
import { eventDates, longDay, playerHref } from "./pro-model";
import { ProLiveBoard, ProLiveProvider, ProLiveStats } from "./pro-live";
import { ProMarket } from "./pro-market";

type Match = PublicProMatchDetail["match"];

function TeamCard({
  team,
  winner,
}: {
  readonly team: Match["teamA"];
  readonly winner: boolean;
}) {
  return (
    <div className="pub-team">
      <h3 className="site-h4 pro-cell-team">
        <CountryChip code={team.countryCode} />
        {team.label}
        {winner ? <span className="td-sr">, winners</span> : null}
      </h3>
      <ul className="pub-rows">
        {(team.players.length ? team.players : [{ name: team.label }]).map(
          (player, index) => {
            const href = playerHref(player);
            const rating =
              "rating" in player && typeof player.rating === "number"
                ? player.rating
                : undefined;
            const body = (
              <>
                <span className="pub-row__main">
                  <b>
                    {player.name} <ProBadge rating={rating} />
                  </b>
                </span>
                <span className="pub-row__fig">
                  <small>Sand Rating</small>
                  <span className="td-num">
                    {rating !== undefined ? rating.toFixed(2) : "Pending"}
                  </span>
                </span>
              </>
            );
            return (
              <li key={`${player.name}-${index}`}>
                {href ? (
                  <Link
                    className="pub-row pub-row--link"
                    href={href}
                    prefetch={false}
                  >
                    {body}
                  </Link>
                ) : (
                  <div className="pub-row">{body}</div>
                )}
              </li>
            );
          },
        )}
      </ul>
    </div>
  );
}

/**
 * A professional match (`/events/[slug]/match/[matchSlug]/[matchId]`),
 * presented like a Duna Live match: the teams as the headline beside the
 * scoreboard on Night court (kept current from the official feed while the
 * match is in play), the box score, the players, the Sand Rating forecast,
 * the crowd market, head-to-head, where to watch, film and the public
 * conversation.
 */
export function ProMatchView({
  detail,
  videos,
  market,
  wallet,
  comments,
  marketComments,
  access,
}: {
  readonly detail: PublicProMatchDetail;
  readonly videos: readonly VideoSummary[];
  readonly market?: PredictionMarketView;
  readonly wallet?: PredictionWallet;
  readonly comments: readonly CommunityCommentSummary[];
  readonly marketComments: readonly CommunityCommentSummary[];
  readonly access?: ThreadAccess;
}) {
  const { event, match } = detail;
  const status = match.liveScore?.status ?? match.status;
  const live = status === "live";
  const eventShort =
    event.name.replace(/^BPT\s+(?:Elite16|Challenge|Futures)\s+/i, "").trim() ||
    event.name;
  const day = match.playedAt
    ? longDay(match.playedAt, match.timezone ?? "UTC")
    : event.startsOn
      ? eventDates(event.startsOn)
      : "Date to be confirmed";
  const prediction = match.prediction;
  const streaming = videos.some((video) => video.status === "live");
  return (
    <main
      className="pub-page pro-page"
      data-zone={live ? "live" : "athletic"}
      id="main"
      tabIndex={-1}
    >
      <script
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(professionalMatchJsonLd(detail)),
        }}
        type="application/ld+json"
      />
      <ProLiveProvider match={match}>
        <section aria-labelledby="match-title" className="site-wrap pub-mhero">
          <div className="pub-hero__copy td-rise">
            {live ? <StatusChip tone="live">Live</StatusChip> : null}
            <SectionHeadline id="match-title" level={1}>
              {`${match.teamA.label} vs ${match.teamB.label}`}
            </SectionHeadline>
            <ul aria-label="About this match" className="pub-chips">
              <li>
                <Chip kind="taxonomy">{match.roundLabel}</Chip>
              </li>
              {match.leagueTeamAName && match.leagueTeamBName ? (
                <li>
                  <Chip kind="taxonomy">
                    {match.leagueTeamAName} vs {match.leagueTeamBName}
                  </Chip>
                </li>
              ) : null}
              <li>
                <Chip kind="taxonomy">
                  {day}
                  {match.time ? `, ${match.time}` : ""}
                </Chip>
              </li>
              <li>
                <Chip kind="taxonomy">
                  {match.court ?? event.location ?? "Court to be confirmed"}
                </Chip>
              </li>
            </ul>
            <p className="site-lead">
              Official set-by-set scoring, the box score and Sand Rating context
              for {event.name}.
            </p>
            <div className="site-actions">
              <Link
                className="site-link"
                href={`/events/${event.slug}`}
                prefetch={false}
              >
                <Icon name="chevron-left" size="inline" />
                <span>{eventShort}</span>
              </Link>
            </div>
          </div>
          <div className="td-rise">
            <ProLiveBoard
              eventName={event.name}
              genderCategory={event.genderCategory}
            />
          </div>
        </section>
        <ProLiveStats />
      </ProLiveProvider>

      <ProfileSection id="players-title" title="The teams">
        <div className="pub-two">
          <TeamCard team={match.teamA} winner={match.winnerSide === "A"} />
          <TeamCard team={match.teamB} winner={match.winnerSide === "B"} />
        </div>
      </ProfileSection>

      <ProfileSection
        id="forecast-title"
        lead={
          prediction.outcome === "upset"
            ? "An upset: the result went against the Sand Rating favourite."
            : prediction.outcome === "predicted"
              ? "The result matched the Sand Rating favourite."
              : prediction.basis === "SandRating"
                ? "From the latest mapped Duna Sand Ratings. A forecast, not a guarantee."
                : "Both teams have an even prior: their mapped rating data is incomplete."
        }
        title="The Sand Rating forecast"
      >
        <ul className="pro-forecast">
          {(
            [
              [match.teamA.label, prediction.teamA],
              [match.teamB.label, prediction.teamB],
            ] as const
          ).map(([label, chance]) => (
            <li key={label}>
              <span className="pro-forecast__name">{label}</span>
              <b className="pro-forecast__value td-num">{chance.toFixed(0)}%</b>
              <span aria-hidden="true" className="pro-forecast__bar">
                <span style={{ inlineSize: `${chance}%` }} />
              </span>
            </li>
          ))}
        </ul>
      </ProfileSection>

      {market ? (
        <ProfileSection
          id="market-title"
          lead="What Duna members predict with free play credits."
          title="Predictions"
        >
          <ProMarket
            conversation={{ access, comments: marketComments }}
            market={market}
            returnTo={match.canonicalPath}
            target={{
              kind: "pro-match",
              eventSlug: event.slug,
              matchId: match.id,
            }}
            wallet={wallet}
          />
        </ProfileSection>
      ) : null}

      <ProfileSection id="h2h-title" title="Head to head">
        {detail.headToHead.total > 0 ? (
          <>
            <dl className="pub-figures">
              <div>
                <dt>{match.teamA.label}</dt>
                <dd>
                  <span className="pub-figures__value td-num">
                    {detail.headToHead.teamAWins}
                  </span>
                  <span className="site-meta">wins</span>
                </dd>
              </div>
              <div>
                <dt>{match.teamB.label}</dt>
                <dd>
                  <span className="pub-figures__value td-num">
                    {detail.headToHead.teamBWins}
                  </span>
                  <span className="site-meta">wins</span>
                </dd>
              </div>
            </dl>
            <ul aria-label="Earlier meetings" className="pub-rows">
              {detail.headToHead.meetings.map((meeting) => {
                const body = (
                  <>
                    <span className="pub-row__main">
                      <b>
                        {meeting.teamALabel}
                        {meeting.winnerSide === "A" ? (
                          <span className="td-sr"> (won)</span>
                        ) : null}{" "}
                        vs {meeting.teamBLabel}
                        {meeting.winnerSide === "B" ? (
                          <span className="td-sr"> (won)</span>
                        ) : null}
                      </b>
                      <span className="site-meta">
                        {[
                          meeting.eventName,
                          meeting.roundLabel,
                          meeting.playedAt
                            ? longDay(meeting.playedAt)
                            : undefined,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <span className="pub-row__fig">
                      <small>
                        {meeting.winnerSide === "A"
                          ? `${meeting.teamALabel} won`
                          : meeting.winnerSide === "B"
                            ? `${meeting.teamBLabel} won`
                            : "Result"}
                      </small>
                      <span className="td-num">
                        {meeting.sets.length > 0
                          ? meeting.sets
                              .map((set) => `${set.a}–${set.b}`)
                              .join(", ")
                          : "Recorded"}
                      </span>
                    </span>
                  </>
                );
                return (
                  <li key={meeting.id}>
                    {meeting.canonicalPath ? (
                      <Link
                        className="pub-row pub-row--link"
                        href={meeting.canonicalPath}
                        prefetch={false}
                      >
                        {body}
                      </Link>
                    ) : meeting.sourceUrl ? (
                      <a
                        className="pub-row pub-row--link"
                        href={meeting.sourceUrl}
                        rel="noreferrer"
                        target="_blank"
                      >
                        {body}
                        <span className="td-sr"> (opens in a new tab)</span>
                      </a>
                    ) : (
                      <div className="pub-row">{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <Quiet>
            No earlier verified meetings between these two teams yet.
          </Quiet>
        )}
      </ProfileSection>

      <ProfileSection id="watch-title" title="How to watch">
        {match.watchOptions.length > 0 ? (
          <ul aria-label="Where this match is shown" className="pub-rows">
            {match.watchOptions.map((option) => {
              const body = (
                <>
                  <span className="pub-row__main">
                    <b>{option.label}</b>
                    <span className="site-meta">
                      {option.channelName ??
                        (option.url
                          ? "Open the stream"
                          : option.kind === "youtube"
                            ? "Direct link coming soon"
                            : option.kind === "vbtv"
                              ? "Subscription service"
                              : "Live TV")}
                    </span>
                  </span>
                  <span className="pub-row__end">
                    <Icon
                      name={option.kind === "youtube" ? "video" : "media-play"}
                      size="control"
                    />
                  </span>
                </>
              );
              return (
                <li key={option.id}>
                  {option.url ? (
                    <a
                      className="pub-row pub-row--link"
                      href={option.url}
                      rel="noreferrer"
                      target="_blank"
                    >
                      {body}
                      <span className="td-sr"> (opens in a new tab)</span>
                    </a>
                  ) : (
                    <div className="pub-row">{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <Quiet>
            This match follows the event’s broadcast guide. A match link or TV
            channel appears here once it is set.
          </Quiet>
        )}
      </ProfileSection>

      {videos.length > 0 ? (
        <ProfileSection
          id="film-title"
          lead="Player-streamed angles and published replays of this match."
          title={streaming ? "Watch this match live" : "Match replays"}
        >
          <VideoTiles label="Videos of this match" videos={videos} />
        </ProfileSection>
      ) : null}

      <div className="site-wrap pub-sec">
        <CommunityThread
          access={access}
          comments={comments}
          returnTo={match.canonicalPath}
          subject={{ type: "match", id: match.id }}
          title={live ? "Live match conversation" : "Match conversation"}
        />
      </div>

      <nav aria-label="Related" className="site-wrap pub-sec site-actions">
        <Link
          className="site-link"
          href={`/events/${event.slug}`}
          prefetch={false}
        >
          <Icon name="chevron-left" size="inline" />
          <span>All results from {eventShort}</span>
        </Link>
        {match.sourceUrl ? (
          <OutLink href={match.sourceUrl}>Official match source</OutLink>
        ) : null}
      </nav>
    </main>
  );
}
