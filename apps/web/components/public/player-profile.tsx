import type {
  PublicPlayerIntelligence,
  PublicPlayerPerformance,
  PublicWorldRankingPlayer,
  VideoSummary,
} from "@duna/api";
import type { PublicCompetition } from "@duna/api";
import { competitionLevelLabel, type PersonSummary } from "@duna/core";
import {
  Chip,
  Icon,
  ProBadge,
  RatingRing,
  SectionHeadline,
  StatusChip,
  Surface,
} from "@duna/ui/tideline";
import { ratingLastPlayed, ringProps } from "@/components/player/result-copy";
import { LaterAvatar } from "@/components/site/kit/later";
import { ArrowLink } from "@/components/site/link-button";
import Link from "@/components/site/site-link";
import { countryName } from "@/lib/country-flag";
import { FollowButton } from "./follow-button";
import { formatDay, formatSpan, publicSourceUrl, signed } from "./format";
import {
  currency,
  matchScore,
  matchup,
  predictedWinProbability,
  profileStateLabel,
  tourLabel,
  type Played,
  type PlayerFacts,
} from "./player-model";
import { ProfileSection } from "./section";
import { TrendLine, type TrendPoint } from "./trend-line";
import { VideoTiles } from "./video-tiles";

function country(code?: string): string | undefined {
  return code ? (countryName(code) ?? code.toUpperCase()) : undefined;
}

function resultWords(result: Played["result"]): string {
  return result === "win" ? "Won" : result === "loss" ? "Lost" : "Result";
}

/** The figures under the headline: a label over a tabular number. */
function Figures({
  items,
}: {
  readonly items: readonly {
    readonly label: string;
    readonly value: string;
    readonly detail?: string;
  }[];
}) {
  return (
    <dl className="pub-figures">
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd>
            <span className="td-num pub-figures__value">{item.value}</span>
            {item.detail ? (
              <span className="site-meta">{item.detail}</span>
            ) : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * A Duna player's public profile in the site's language: the portrait small
 * beside one line, the name as the page's one headline, the Duna Rating
 * ring, then the record in sections, each with one light headline. Only
 * what the server returns is shown; a missing fact is left out, never zero.
 */
export function PlayerProfile({
  player,
  canonicalPath,
  facts,
  performance,
  intelligence,
  videos,
  editorial,
  followState,
  competition,
}: {
  readonly player: PersonSummary;
  readonly canonicalPath: string;
  readonly facts: PlayerFacts;
  readonly performance?: PublicPlayerPerformance;
  readonly intelligence?: PublicPlayerIntelligence;
  readonly videos: readonly VideoSummary[];
  readonly editorial?: string;
  readonly followState?: Parameters<typeof FollowButton>[0]["initialState"];
  /** Competition background and Instagram (adults with a public profile). */
  readonly competition?: PublicCompetition | null;
}) {
  const enrichment = intelligence?.profile;
  const background = competition
    ? [
        competitionLevelLabel(competition.level),
        competition.proTours.map((tour) => tour.shortName).join(", ") || null,
        competition.collegeName,
        typeof competition.yearsPlaying === "number"
          ? `${competition.yearsPlaying} ${competition.yearsPlaying === 1 ? "year" : "years"} playing`
          : null,
      ].filter((part): part is string => Boolean(part))
    : [];
  const worldRanking = performance?.worldRanking;
  const statistics = performance?.professionalStatistics;
  const countryCode = enrichment?.countryCode ?? worldRanking?.countryCode;
  const portrait = enrichment?.cutoutImageUrl ?? player.avatarUrl;
  const place = enrichment?.hometown ?? player.homeMarket;
  const firstName = player.displayName.split(" ")[0] ?? player.displayName;
  const { history, recent } = facts;
  const ring = ringProps({ rating: player.rating });
  const lastPlayed = ratingLastPlayed(player.rating);
  const line = player.isProfessional
    ? [
        "Professional beach player",
        country(countryCode),
        enrichment?.playingRole,
      ]
        .filter(Boolean)
        .join(", ")
    : place
      ? `Beach player, ${place}`
      : "Beach player on Duna";
  const chips = [
    player.profileClaimStatus && player.profileClaimStatus !== "unclaimed"
      ? profileStateLabel(player.profileClaimStatus)
      : undefined,
    player.profileClaimStatus === "claimed" ? `@${player.handle}` : undefined,
    player.isProfessional && place ? place : undefined,
    enrichment?.collegeName,
    worldRanking ? `World ${worldRanking.rank}` : undefined,
  ].filter((chip): chip is string => Boolean(chip));
  const trend: TrendPoint[] = facts.chronological.map(({ event, result }) => {
    const { opponents } = matchup(event, player.id);
    return {
      id: event.id,
      occurredAt: event.occurredAt,
      value: event.afterDisplay,
      before: event.beforeDisplay,
      result,
      label: `${formatDay(event.occurredAt)}: ${resultWords(result).toLowerCase()} against ${opponents || "an unconfirmed team"}, Duna Rating ${event.afterDisplay.toFixed(2)} (${signed(event.delta)}).`,
    };
  });
  const careerStats = enrichment?.careerStats ?? {};
  const career = [
    careerStats.events !== undefined
      ? { label: "Events", value: String(careerStats.events) }
      : undefined,
    careerStats.wins !== undefined
      ? { label: "Wins", value: String(careerStats.wins) }
      : undefined,
    careerStats.podiums !== undefined
      ? { label: "Podiums", value: String(careerStats.podiums) }
      : undefined,
    careerStats.earningsMinor !== undefined
      ? {
          label: "Earnings",
          value: currency(
            careerStats.earningsMinor,
            careerStats.earningsCurrency,
          ),
        }
      : undefined,
  ].filter((item): item is { label: string; value: string } => Boolean(item));
  const newest = [...facts.chronological].reverse();
  const earlier = newest.slice(10);

  return (
    <main
      className="pub-page pub-player"
      data-zone="athletic"
      id="main"
      tabIndex={-1}
    >
      <section aria-labelledby="player-title" className="site-wrap pub-hero">
        <div className="pub-hero__copy td-rise">
          <p className="pub-byline">
            {portrait ? (
              <img
                alt=""
                className="pub-byline__photo"
                decoding="async"
                fetchPriority="high"
                src={portrait}
              />
            ) : (
              <LaterAvatar decorative name={player.displayName} size="lg" />
            )}
            <span>{line}</span>
            <ProBadge rating={player.rating.display} size="lg" />
          </p>
          <SectionHeadline id="player-title" level={1}>
            {player.displayName}
          </SectionHeadline>
          {background.length || competition?.instagramHandle ? (
            <p className="site-meta pub-background">
              {background.join(" · ")}
              {background.length && competition?.instagramHandle ? " · " : null}
              {competition?.instagramHandle ? (
                <a
                  href={`https://instagram.com/${competition.instagramHandle}`}
                  rel="noopener noreferrer me"
                  target="_blank"
                >
                  @{competition.instagramHandle}
                </a>
              ) : null}
            </p>
          ) : null}
          {enrichment?.shortBio ? (
            <p className="site-lead">{enrichment.shortBio}</p>
          ) : null}
          {chips.length ? (
            <ul aria-label="About this player" className="pub-chips">
              {chips.map((chip) => (
                <li key={chip}>
                  <Chip kind="taxonomy">{chip}</Chip>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="site-actions">
            <FollowButton
              handle={canonicalPath.replace("/players/", "")}
              initialState={followState}
              playerPersonId={player.id}
            />
            <ArrowLink href="#results">
              {history.length ? "See every result" : "Results"}
            </ArrowLink>
          </div>
        </div>
        <div className="pub-hero__side td-rise">
          <RatingRing
            animate={false}
            label="Duna Rating"
            reliability={ring.reliability}
            size={200}
            value={ring.value}
            {...(history.length && ring.delta !== undefined
              ? { delta: ring.delta }
              : {})}
          />
          <p className="site-meta pub-hero__note">
            {history.length
              ? `${player.rating.confidence} rating from ${history.length} verified ${history.length === 1 ? "result" : "results"}.`
              : "No verified results on Duna yet."}{" "}
            <Link href="/duna-rating" prefetch={false}>
              How it works
            </Link>
          </p>
          {lastPlayed ? (
            <p className="site-meta pub-hero__note td-num">
              {lastPlayed.text}
              {lastPlayed.inactive ? (
                <>
                  {" "}
                  <StatusChip>Inactive</StatusChip>
                </>
              ) : null}
            </p>
          ) : null}
        </div>
      </section>

      {enrichment?.heroImageUrl || enrichment?.heroVideoUrl ? (
        <div className="site-wrap pub-photo td-rise">
          {enrichment.heroVideoUrl ? (
            <video
              aria-label={`${player.displayName} beach volleyball profile reel`}
              controls
              muted
              playsInline
              poster={enrichment.heroImageUrl}
              preload="none"
              src={enrichment.heroVideoUrl}
            />
          ) : (
            <img
              alt={enrichment.imageAlt ?? player.displayName}
              decoding="async"
              src={enrichment.heroImageUrl}
            />
          )}
        </div>
      ) : null}

      <section aria-label="Record" className="site-wrap pub-sec pub-sec--tight">
        <Figures
          items={[
            history.length
              ? {
                  label: "Verified record",
                  value: `${facts.wins}–${facts.losses}`,
                  detail: `${history.length} rated ${history.length === 1 ? "match" : "matches"}`,
                }
              : {
                  label: "Verified record",
                  value: "None yet",
                  detail: "First verified result pending",
                },
            ...(history.length
              ? [
                  {
                    label: "Win rate",
                    value: `${facts.winRate.toFixed(0)}%`,
                    detail: `${facts.recentWins} of the last ${recent.length} won`,
                  },
                  {
                    label: "Movement",
                    value: signed(facts.netRatingChange),
                    detail: "Across the verified record",
                  },
                ]
              : []),
            worldRanking
              ? {
                  label: "World ranking",
                  value: `#${worldRanking.rank}`,
                  detail: `${worldRanking.points.toFixed(0)} tour points, ${formatDay(worldRanking.rankingDate, true)}`,
                }
              : {
                  label: "World ranking",
                  value: "Not ranked",
                  detail: "No world ranking connected",
                },
          ]}
        />
      </section>

      {player.profileClaimStatus === "unclaimed" ? (
        <section
          aria-labelledby="claim-title"
          className="site-wrap pub-sec pub-sec--tight"
        >
          <Surface className="pub-callout" variant="first-light">
            <div>
              <h2 className="site-h3" id="claim-title">
                Is this your competition record?
              </h2>
              <p className="site-body">
                Claim the profile to manage your photo, biography, social links
                and public identity. Results and ratings stay with the evidence.
              </p>
            </div>
            <ArrowLink
              href={`/app/onboarding?claimProfile=${encodeURIComponent(player.handle)}`}
            >
              Claim this profile
            </ArrowLink>
          </Surface>
        </section>
      ) : null}

      {editorial ? (
        <ProfileSection id="story-title" title="The story in the results">
          <div className="pub-story">
            <p className="pub-story__text">{editorial}</p>
            <div className="pub-form">
              <p className="site-meta" id="form-label">
                Recent form, oldest first
              </p>
              <ol aria-labelledby="form-label" className="pub-form__marks">
                {recent
                  .slice(0, 8)
                  .reverse()
                  .map(({ event, result }) => (
                    <li data-result={result} key={event.id}>
                      <span aria-hidden="true">
                        {result === "win" ? "W" : result === "loss" ? "L" : "–"}
                      </span>
                      <span className="td-sr">
                        {resultWords(result)}, {formatDay(event.occurredAt)}
                      </span>
                    </li>
                  ))}
              </ol>
              <p className="site-meta">
                Written from the verified record. It changes when the evidence
                does.
              </p>
            </div>
          </div>
        </ProfileSection>
      ) : null}

      <ProfileSection
        anchor="results"
        id="results-title"
        lead={
          history.length
            ? "Every approved result behind the rating, newest first."
            : undefined
        }
        title="Results"
      >
        {history.length ? (
          <>
            <ResultRows personId={player.id} rows={newest.slice(0, 10)} />
            {earlier.length ? (
              <details className="pub-more">
                <summary>
                  Show {earlier.length} earlier{" "}
                  {earlier.length === 1 ? "result" : "results"}
                </summary>
                <ResultRows personId={player.id} rows={earlier} />
              </details>
            ) : null}
          </>
        ) : (
          <p className="site-body pub-none">
            No approved results yet. A result appears here once both sides
            confirm it. <Link href="/add-score">Add a score</Link>
          </p>
        )}
      </ProfileSection>

      {(intelligence?.upcomingEvents.length ?? 0) > 0 ? (
        <ProfileSection
          id="next-title"
          title={`Where to see ${firstName} next`}
        >
          <ul className="pub-rows">
            {intelligence!.upcomingEvents.slice(0, 4).map((event) => (
              <li key={event.id}>
                <Link
                  className="pub-row pub-row--link"
                  href={`/events/${event.slug}`}
                  prefetch={false}
                >
                  <span className="pub-row__when td-num">
                    {formatSpan(event.startsOn, event.endsOn)}
                  </span>
                  <span className="pub-row__main">
                    <b>{event.name}</b>
                    <span className="site-meta">
                      {[
                        tourLabel(event.tour),
                        event.location,
                        event.watchOptions[0]?.label,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <span className="pub-row__end">
                    {event.status === "live" ? (
                      <StatusChip tone="live">Live now</StatusChip>
                    ) : (
                      <StatusChip>
                        {event.entryStatus ?? "Registered"}
                      </StatusChip>
                    )}
                    <Icon name="chevron-right" size="inline" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <ArrowLink href="/pro">Full Pro Tour</ArrowLink>
        </ProfileSection>
      ) : null}

      {facts.partners.length ? (
        <ProfileSection
          anchor="partnerships"
          id="partners-title"
          title="Partners"
        >
          <ul className="pub-rows">
            {facts.partners.slice(0, 8).map((partner) => (
              <li key={partner.personId}>
                <Link
                  className="pub-row pub-row--link pub-partner"
                  href={partner.publicPath}
                  prefetch={false}
                >
                  <LaterAvatar
                    decorative
                    name={partner.name}
                    size="md"
                    src={partner.avatarUrl}
                  />
                  <span className="pub-row__main">
                    <b>
                      {partner.name} <ProBadge rating={partner.dunaRating} />
                    </b>
                    <span className="site-meta td-num">
                      {partner.matches}{" "}
                      {partner.matches === 1 ? "match" : "matches"} together,{" "}
                      {partner.wins}–{partner.losses}
                      {partner.homeMarket ? ` · ${partner.homeMarket}` : ""}
                    </span>
                  </span>
                  <span className="pub-row__fig">
                    <small>Together</small>
                    <span className="td-num">{signed(partner.movement)}</span>
                  </span>
                  {partner.dunaRating !== undefined ? (
                    <span className="pub-row__fig pub-wide">
                      <small>Duna Rating</small>
                      <span className="td-num">
                        {partner.dunaRating.toFixed(2)}
                      </span>
                    </span>
                  ) : null}
                  <Icon name="chevron-right" size="inline" />
                </Link>
              </li>
            ))}
          </ul>
        </ProfileSection>
      ) : null}

      {trend.length ? (
        <ProfileSection
          id="trend-title"
          lead="Each step is a verified result, on the day it was played."
          title="Rating trend"
        >
          <TrendLine name="Duna Rating" points={trend} />
          <Figures
            items={[
              {
                label: "Started at",
                value: (
                  facts.earliest?.beforeDisplay ?? player.rating.display
                ).toFixed(2),
              },
              {
                label: "Now",
                value: (
                  facts.latest?.afterDisplay ?? player.rating.display
                ).toFixed(2),
              },
              {
                label: "Most played with",
                value: facts.partners[0]?.name ?? "No partner yet",
                detail: facts.partners[0]
                  ? `${facts.partners[0].matches} matches`
                  : undefined,
              },
            ]}
          />
          {facts.biggestWin || facts.toughestLoss ? (
            <ul className="pub-rows" aria-label="Results that moved the story">
              {[
                facts.biggestWin
                  ? { label: "Biggest upset", played: facts.biggestWin }
                  : undefined,
                facts.toughestLoss
                  ? { label: "Toughest loss", played: facts.toughestLoss }
                  : undefined,
              ]
                .filter((item) => item !== undefined)
                .map(({ label, played }) => (
                  <li className="pub-row" key={label}>
                    <span className="pub-row__main">
                      <b>{label}</b>
                      <span className="site-meta">
                        Against{" "}
                        {matchup(played.event, player.id).opponents ||
                          "an unconfirmed team"}
                        ,{" "}
                        <span className="td-num">
                          {matchScore(played.event)}
                        </span>
                      </span>
                    </span>
                    <span className="pub-row__fig">
                      <small>Pre-match chance</small>
                      <span className="td-num">
                        {(predictedWinProbability(played.event) * 100).toFixed(
                          0,
                        )}
                        %
                      </span>
                    </span>
                    <span className="pub-row__fig">
                      <small>Rating</small>
                      <span className="td-num">
                        {signed(played.event.delta)}
                      </span>
                    </span>
                  </li>
                ))}
            </ul>
          ) : null}
        </ProfileSection>
      ) : null}

      {enrichment?.biography || career.length ? (
        <ProfileSection id="about-title" title={`About ${firstName}`}>
          <div className="pub-about">
            {enrichment?.biography || enrichment?.shortBio ? (
              <p className="site-body pub-about__bio">
                {enrichment.biography ?? enrichment.shortBio}
              </p>
            ) : null}
            <dl className="pub-facts">
              {countryCode ? (
                <div>
                  <dt>Competes for</dt>
                  <dd>{country(countryCode)}</dd>
                </div>
              ) : null}
              {enrichment?.collegeName ? (
                <div>
                  <dt>College</dt>
                  <dd>{enrichment.collegeName}</dd>
                </div>
              ) : null}
              {enrichment?.playingRole ? (
                <div>
                  <dt>Playing role</dt>
                  <dd>{enrichment.playingRole}</dd>
                </div>
              ) : null}
              {career.map((item) => (
                <div key={item.label}>
                  <dt>{item.label}</dt>
                  <dd className="td-num">{item.value}</dd>
                </div>
              ))}
            </dl>
            {enrichment?.sourceLabel ? (
              <p className="site-meta">
                {enrichment.sourceLabel}
                {enrichment.evidenceCount
                  ? `, ${enrichment.evidenceCount} reviewed sources`
                  : ""}
              </p>
            ) : null}
          </div>
        </ProfileSection>
      ) : null}

      {videos.length ? (
        <ProfileSection
          id="videos-title"
          lead={`${player.displayName}’s public streams and replays.`}
          title="Watch"
        >
          <VideoTiles label={`${player.displayName} videos`} videos={videos} />
        </ProfileSection>
      ) : null}

      {statistics ? (
        <ProfileSection
          anchor="pro-statistics"
          id="stats-title"
          lead={`Official Elite box scores from ${statistics.matches} ${statistics.matches === 1 ? "match" : "matches"}.`}
          title="How the game is changing"
        >
          <ul className="pub-stats">
            {(
              [
                {
                  key: "hittingEfficiency",
                  label: "Hitting efficiency",
                  value:
                    statistics.hittingEfficiency !== undefined
                      ? `${statistics.hittingEfficiency.toFixed(1)}%`
                      : "Not recorded",
                  detail: `${statistics.attackPoints} kills from ${statistics.attackAttempts} attacks`,
                  digits: 1,
                  suffix: "%",
                },
                {
                  key: "acesPerSet",
                  label: "Aces per set",
                  value: statistics.acesPerSet.toFixed(2),
                  detail: `${statistics.aces} aces`,
                  digits: 2,
                  suffix: "",
                },
                {
                  key: "blocksPerSet",
                  label: "Blocks per set",
                  value: statistics.blocksPerSet.toFixed(2),
                  detail: `${statistics.blocks} blocks`,
                  digits: 2,
                  suffix: "",
                },
                {
                  key: "digsPerSet",
                  label: "Digs per set",
                  value: statistics.digsPerSet.toFixed(2),
                  detail: `${statistics.digs} digs`,
                  digits: 2,
                  suffix: "",
                },
              ] as const
            ).map((metric) => (
              <li className="pub-stat" key={metric.key}>
                <span className="site-meta">{metric.label}</span>
                <span className="td-num pub-figures__value">
                  {metric.value}
                </span>
                <span className="site-meta">{metric.detail}</span>
                <TrendLine
                  compact
                  digits={metric.digits}
                  name={metric.label}
                  points={statistics.trends.flatMap((point) => {
                    const value = point[metric.key];
                    return value !== undefined && Number.isFinite(value)
                      ? [
                          {
                            id: point.matchId,
                            occurredAt: point.occurredAt,
                            value,
                            result: point.result,
                            label: `${formatDay(point.occurredAt)}, ${point.eventName}, against ${point.opponent}: ${value.toFixed(metric.digits)}${metric.suffix}.`,
                          },
                        ]
                      : [];
                  })}
                  suffix={metric.suffix}
                />
              </li>
            ))}
          </ul>
        </ProfileSection>
      ) : null}

      {(enrichment?.news.length ?? 0) > 0 ? (
        <ProfileSection id="news-title" title="In the news">
          <ul className="pub-rows">
            {enrichment!.news.slice(0, 6).map((item) => (
              <li key={item.url}>
                <a
                  className="pub-row pub-row--link"
                  href={item.url}
                  rel="noreferrer"
                  target="_blank"
                >
                  <span className="pub-row__main">
                    <b>{item.title}</b>
                    <span className="site-meta">
                      {item.publisher ?? "News"}
                      {item.publishedAt ? `, ${item.publishedAt}` : ""}
                    </span>
                  </span>
                  <span className="pub-row__end site-meta">
                    Read<span className="td-sr"> (opens in a new tab)</span>
                    <Icon name="chevron-right" size="inline" />
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </ProfileSection>
      ) : null}

      <section
        aria-labelledby="trust-title"
        className="site-wrap pub-sec pub-sec--last"
      >
        <Surface className="pub-callout" variant="first-light">
          <div>
            <h2 className="site-h3" id="trust-title">
              Evidence first, always
            </h2>
            <p className="site-body">
              Every rating movement keeps who played, where the result came
              from, the pre-match forecast, the score and how it was verified.
              Imported results are never accepted silently.
            </p>
          </div>
          <ArrowLink href="/duna-rating">How Duna Rating works</ArrowLink>
        </Surface>
      </section>
    </main>
  );
}

/** Results as hairline rows: the score in tabular Geist, then the rating. */
function ResultRows({
  rows,
  personId,
}: {
  readonly rows: readonly Played[];
  readonly personId: string;
}) {
  return (
    <ol className="pub-rows pub-results">
      {rows.map(({ event, result }) => {
        const { partners, opponents } = matchup(event, personId);
        const source = publicSourceUrl(event.sourceUrl);
        return (
          <li className="pub-result" data-result={result} key={event.id}>
            <span className="pub-result__when">
              <StatusChip tone={result === "win" ? "ok" : "neutral"}>
                {resultWords(result)}
              </StatusChip>
              <span className="site-meta td-num">
                {formatDay(event.occurredAt, true)}
              </span>
            </span>
            <span className="pub-row__main">
              <b>
                {partners ? `With ${partners}` : "Match"} against{" "}
                {opponents || "an unconfirmed team"}
              </b>
              <span className="site-meta">{event.matchTitle}</span>
              {event.resultStory.summary ? (
                <span className="site-meta pub-result__story">
                  {event.resultStory.summary}
                </span>
              ) : null}
              <span className="pub-result__links">
                {event.canonicalMatchPath ? (
                  <Link href={event.canonicalMatchPath} prefetch={false}>
                    Match details
                  </Link>
                ) : null}
                {source ? (
                  <a href={source} rel="noreferrer" target="_blank">
                    Official source
                    <span className="td-sr"> (opens in a new tab)</span>
                  </a>
                ) : null}
              </span>
            </span>
            <span className="pub-result__score td-num">
              {matchScore(event) || "Score pending"}
            </span>
            <span className="pub-row__fig">
              <small>
                {(predictedWinProbability(event) * 100).toFixed(0)}% forecast
              </small>
              <span className="td-num">
                {event.beforeDisplay.toFixed(2)} →{" "}
                {event.afterDisplay.toFixed(2)}
              </span>
              <small className="td-num">{signed(event.delta)}</small>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * A world-ranked athlete whose Duna identity is still connecting: the
 * official ranking snapshot exactly as the tour publishes it, and nothing
 * Duna has not verified (no Duna Rating is derived from tour points).
 */
export function RankedPlayerProfile({
  profile,
}: {
  readonly profile: PublicWorldRankingPlayer;
}) {
  const { competitions, ranking, team } = profile;
  const movement =
    ranking.previousRank === undefined
      ? undefined
      : ranking.previousRank - ranking.rank;
  const genderLabel = ranking.genderCategory === "men" ? "Men’s" : "Women’s";
  const counting = competitions.filter((entry) => !entry.faded);
  const visible = [
    ...counting,
    ...competitions.filter((entry) => entry.faded),
  ].slice(0, 12);
  const rankingsHref = `/rankings?view=world&gender=${ranking.genderCategory}${ranking.countryCode ? `&country=${ranking.countryCode}` : ""}`;
  const chips = [
    team.name,
    team.partnerName ? `With ${team.partnerName}` : undefined,
    team.federationName,
    `Snapshot ${formatDay(ranking.rankingDate, true)}`,
  ].filter((chip): chip is string => Boolean(chip));
  return (
    <main
      className="pub-page pub-player"
      data-zone="athletic"
      id="main"
      tabIndex={-1}
    >
      <section aria-labelledby="player-title" className="site-wrap pub-hero">
        <div className="pub-hero__copy td-rise">
          <p className="pub-byline">
            <LaterAvatar decorative name={ranking.displayName} size="lg" />
            <span>
              {[
                `${genderLabel} world ranking`,
                country(ranking.countryCode) ?? "International",
              ].join(", ")}
            </span>
          </p>
          <SectionHeadline id="player-title" level={1}>
            {ranking.displayName}
          </SectionHeadline>
          <p className="site-lead">
            World ranked #{ranking.rank} with {ranking.points.toFixed(0)}{" "}
            official tour points. Duna adds a verified match record and Sand
            Rating once this athlete’s identity is safely linked.
          </p>
          <ul aria-label="About this player" className="pub-chips">
            {chips.map((chip) => (
              <li key={chip}>
                <Chip kind="taxonomy">{chip}</Chip>
              </li>
            ))}
          </ul>
          <div className="site-actions">
            <ArrowLink href={rankingsHref}>Back to rankings</ArrowLink>
            <ArrowLink href="/duna-rating">How Duna Rating works</ArrowLink>
          </div>
        </div>
        <div className="pub-hero__side td-rise">
          <p className="pub-bigrank">
            <span className="td-num">#{ranking.rank}</span>
            <span className="site-meta">{genderLabel} world ranking</span>
          </p>
        </div>
      </section>

      <section
        aria-label="Ranking"
        className="site-wrap pub-sec pub-sec--tight"
      >
        <Figures
          items={[
            {
              label: "Tour points",
              value: ranking.points.toFixed(0),
              detail: `Snapshot ${formatDay(ranking.rankingDate, true)}`,
            },
            {
              label: "Movement",
              value:
                movement === undefined
                  ? "New"
                  : movement === 0
                    ? "No change"
                    : movement > 0
                      ? `Up ${movement}`
                      : `Down ${Math.abs(movement)}`,
              detail:
                ranking.previousRank === undefined
                  ? "Previous position not published"
                  : `Previously #${ranking.previousRank}`,
            },
            {
              label: "Counting finishes",
              value: String(counting.length),
              detail: `${team.tournamentsPlayed ?? competitions.length} events in the source record`,
            },
          ]}
        />
      </section>

      <ProfileSection
        id="dossier-title"
        lead="Counting and expired finishes from the official ranking snapshot. Tournament points belong to the team."
        title="The points behind the position"
      >
        {visible.length ? (
          <ol className="pub-rows">
            {visible.map((competition, index) => (
              <li
                className="pub-row"
                data-faded={competition.faded ? "" : undefined}
                key={`${competition.name}-${competition.startsAt ?? index}`}
              >
                <span className="pub-row__when td-num">
                  {competition.startsAt
                    ? formatDay(competition.startsAt, true)
                    : "Date pending"}
                </span>
                <span className="pub-row__main">
                  <b>{competition.name}</b>
                  <span className="site-meta">
                    {competition.faded ? "Outside the window" : "Counting"}
                  </span>
                </span>
                <span className="pub-row__fig">
                  <small>Finish</small>
                  <span className="td-num">
                    {competition.rank ? `#${competition.rank}` : "Not given"}
                  </span>
                </span>
                <span className="pub-row__fig">
                  <small>Points</small>
                  <span className="td-num">
                    {competition.points?.toFixed(0) ?? "Not given"}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <Surface className="pub-empty" variant="first-light">
            <p>Tournament-level ranking evidence is still connecting.</p>
          </Surface>
        )}
      </ProfileSection>

      <section
        aria-labelledby="lenses-title"
        className="site-wrap pub-sec pub-sec--last"
      >
        <div className="pub-head">
          <SectionHeadline id="lenses-title">
            Position and playing strength
          </SectionHeadline>
        </div>
        <div className="pub-two">
          <p className="site-body">
            The official world ranking reflects eligible finishes, ranking
            windows and team results. This page keeps that source exactly.
          </p>
          <p className="site-body">
            A Duna Rating appears only after approved match evidence resolves to
            this athlete. Duna never derives one from ranking points.
          </p>
        </div>
        <ArrowLink href="/duna-rating">How Duna Rating works</ArrowLink>
      </section>
    </main>
  );
}
