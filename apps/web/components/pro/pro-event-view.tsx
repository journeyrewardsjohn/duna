import type {
  CommunityCommentSummary,
  PredictionMarketView,
  PredictionWallet,
  PublicProEvent,
} from "@duna/api";
import { googleMapsSearchUrl } from "@duna/core";
import {
  BracketTree,
  type BracketMatchData,
  type BracketRoundData,
  Glass,
  Icon,
  PhotoWash,
  PoolTable,
  SectionHeadline,
  StatusChip,
  Surface,
} from "@duna/ui/tideline";
import type { ReactNode } from "react";
import {
  CommunityThread,
  type ThreadAccess,
} from "@/components/public/community-thread";
import { Reveal } from "@/components/site/reveal";
import Link from "@/components/site/site-link";
import { professionalEventJsonLd, serializeJsonLd } from "@/lib/pro-seo";
import { CopyAddress } from "./copy-address";
import {
  CountryChip,
  MatchRows,
  More,
  OutLink,
  Quiet,
  TeamPlayers,
} from "./pro-parts";
import {
  eventDates,
  eventMatchRow,
  isConfirmedTeam,
  type ProEventMatch,
  roundRank,
  setsWon,
  shortStamp,
} from "./pro-model";
import { TournamentStatistics } from "./pro-stats";
import { SectionIndex } from "./section-index";
import { TournamentMarkets } from "./tournament-markets";

type Pool = PublicProEvent["pools"][number];
type Standing = PublicProEvent["liveStandings"][number];
type AvpLeague = NonNullable<PublicProEvent["avpLeague"]>;
type AvpTeam = AvpLeague["men"][number];
type Entry = PublicProEvent["teamEntries"][number];

const ENTRY_LISTS = [
  ["main-draw", "Main draw"],
  ["qualification", "Qualification"],
  ["reserve", "Reserve"],
  ["withdrawn", "Withdrawn"],
] as const;

/** A section of the event page: its fragment, one headline, the content. */
function EventSection({
  id,
  title,
  lead,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly lead?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={`${id}-title`}
      className="site-wrap pub-sec pro-sec"
      id={id}
    >
      <Reveal className="pub-head">
        <SectionHeadline id={`${id}-title`}>{title}</SectionHeadline>
        {lead ? <p className="site-lead">{lead}</p> : null}
      </Reveal>
      {children}
    </section>
  );
}

function bracketStatus(match: ProEventMatch): BracketMatchData["status"] {
  return match.status === "completed"
    ? "final"
    : match.status === "live"
      ? "live"
      : "scheduled";
}

function bracketRounds(event: PublicProEvent): BracketRoundData[] {
  return event.bracket
    .map((round) => ({
      id: round.key,
      name: round.label,
      matches: round.matches
        .filter(
          (match) =>
            isConfirmedTeam(match.teamA) && isConfirmedTeam(match.teamB),
        )
        .map((match): BracketMatchData => ({
          id: match.id,
          status: bracketStatus(match),
          href: match.canonicalPath,
          meta:
            [match.court, match.time].filter(Boolean).join(", ") || undefined,
          teams: [
            {
              name: match.teamA.label,
              score: match.sets.length ? setsWon(match.sets, "A") : undefined,
              winner: match.winnerSide === "A",
            },
            {
              name: match.teamB.label,
              score: match.sets.length ? setsWon(match.sets, "B") : undefined,
              winner: match.winnerSide === "B",
            },
          ],
        })),
    }))
    .filter((round) => round.matches.length > 0);
}

function PoolBlock({ pool }: { readonly pool: Pool }) {
  return (
    <section aria-label={pool.name} className="live-pool">
      <h3 className="live-h3">{pool.name}</h3>
      <PoolTable
        caption={`${pool.name} standings`}
        rows={pool.standings.map((standing) => ({
          id: standing.team.key,
          team: standing.team.label,
          wins: standing.wins,
          losses: standing.losses,
          diff: standing.pointsFor - standing.pointsAgainst,
        }))}
      />
      <p className="live-meta td-num">
        {pool.completedMatches} of {pool.matchCount} matches played
      </p>
    </section>
  );
}

function StandingsTable({
  rows,
  offset = 0,
  caption,
}: {
  readonly rows: readonly Standing[];
  readonly offset?: number;
  readonly caption: string;
}) {
  return (
    <div className="pro-table-wrap">
      <table className="pro-table">
        <caption className="td-sr">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Place</th>
            <th scope="col">Team</th>
            <th scope="col">W</th>
            <th scope="col">L</th>
            <th scope="col">Sets</th>
            <th scope="col">Points</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((standing, index) => (
            <tr key={standing.team.key}>
              <td className="td-num">{standing.medal ?? offset + index + 1}</td>
              <th scope="row">
                <span className="pro-cell-team">
                  <CountryChip code={standing.team.countryCode} />
                  {standing.team.label}
                </span>
                <span className="site-meta">
                  {standing.stageLabel} · {standing.state}
                </span>
              </th>
              <td className="td-num">{standing.wins}</td>
              <td className="td-num">{standing.losses}</td>
              <td className="td-num">
                {standing.setsFor}–{standing.setsAgainst}
              </td>
              <td className="td-num">
                {standing.pointsFor}–{standing.pointsAgainst}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AvpDivision({
  label,
  teams,
}: {
  readonly label: string;
  readonly teams: readonly AvpTeam[];
}) {
  return (
    <section aria-label={`${label} standings`} className="pro-block">
      <h3 className="site-h4">
        {label} standings{" "}
        <span className="site-meta td-num">{teams.length} teams</span>
      </h3>
      <div className="pro-table-wrap">
        <table className="pro-table">
          <caption className="td-sr">{label} division standings</caption>
          <thead>
            <tr>
              <th scope="col">Rank</th>
              <th scope="col">League team</th>
              <th scope="col">Record</th>
              <th scope="col">Points</th>
              <th scope="col">Win %</th>
            </tr>
          </thead>
          <tbody>
            {teams.map((team) => (
              <tr key={team.externalTeamId}>
                <td className="td-num">{team.seed ?? "—"}</td>
                <th scope="row">
                  {team.label}
                  <span className="site-meta">
                    <TeamPlayers players={team.players} />
                  </span>
                </th>
                <td className="td-num">
                  {team.wins ?? 0}–{team.losses ?? 0}
                  <span className="site-meta">
                    {team.matchesPlayed ?? 0} played
                  </span>
                </td>
                <td className="td-num">
                  {team.matchPoints ?? team.entryPoints ?? 0}
                </td>
                <td className="td-num">
                  {(team.winPercentage ?? 0).toLocaleString("en-US", {
                    maximumFractionDigits: 1,
                  })}
                  %
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function EntryTable({
  entries,
  list,
}: {
  readonly entries: readonly Entry[];
  readonly list: string;
}) {
  return (
    <div className="pro-table-wrap">
      <table className="pro-table">
        <caption className="td-sr">{list} entry list</caption>
        <thead>
          <tr>
            <th scope="col">Seed</th>
            <th scope="col">Team</th>
            <th scope="col">Entry points</th>
            <th scope="col">Technical</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={`${entry.list}-${entry.externalTeamId}`}>
              <td className="td-num">{entry.seed ?? "—"}</td>
              <th scope="row">
                <span className="pro-cell-team">
                  <CountryChip code={entry.countryCode} />
                  {entry.label}
                </span>
                <span className="site-meta">
                  <TeamPlayers players={entry.players} />
                </span>
              </th>
              <td className="td-num">
                {entry.entryPoints?.toLocaleString("en-US") ?? "—"}
              </td>
              <td className="td-num">
                {entry.entryTechnicalPoints?.toLocaleString("en-US") ?? "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The live panel under the hero: the match in play, on Night court. */
function LiveNow({
  event,
  match,
  playing,
}: {
  readonly event: PublicProEvent;
  readonly match: ProEventMatch;
  readonly playing: number;
}) {
  // The hero above is a photograph or white, so this is the page's one
  // Night court surface.
  const sets = match.sets;
  return (
    <div className="site-wrap live-now-wrap">
      <Surface
        aria-label="Live now"
        as="section"
        className="live-now"
        variant="night-court"
      >
        <div className="live-now__copy">
          <StatusChip tone="live">
            {match.court ? `Live on ${match.court}` : "Live now"}
          </StatusChip>
          <h2 className="live-now__title">{match.roundLabel}</h2>
          <p className="live-now__lead">
            Scores follow the official feed.
            {playing > 1 ? ` ${playing} matches are in play.` : ""}
          </p>
          <p className="live-now__links">
            <Link
              className="live-now__link"
              href={match.canonicalPath}
              prefetch={false}
            >
              Point by point
              <Icon name="chevron-right" size="inline" />
            </Link>
            <a className="live-now__link" href="#top-matches">
              Live and next
              <Icon name="chevron-right" size="inline" />
            </a>
          </p>
        </div>
        <Glass className="live-now__score">
          {(["A", "B"] as const).map((side) => (
            <p className="live-now__team" key={side}>
              <span className="live-now__name">
                {side === "A" ? match.teamA.label : match.teamB.label}
              </span>
              <span className="live-now__sets">
                {sets.map((set, index) => (
                  <span
                    className={
                      index < sets.length - 1 ? "live-now__past" : undefined
                    }
                    key={index}
                  >
                    {side === "A" ? set.a : set.b}
                  </span>
                ))}
              </span>
            </p>
          ))}
          <p className="live-now__note">
            {match.liveScore?.currentSetNo
              ? `Set ${match.liveScore.currentSetNo}`
              : "Waiting for the first point"}
            {event.editorial.timezone ? `, ${event.editorial.timezone}` : ""}
          </p>
        </Glass>
      </Surface>
    </div>
  );
}

/**
 * A professional event (`/events/[slug]/tour`), presented like a Duna Live
 * event: the photograph (or white) with the state chip
 * and the name, the match in play, a sticky section index, then the
 * overview, where to watch, standings, teams, statistics, podium, bracket,
 * pools, the tournament market, the matches and the conversation. Every
 * section is drawn only when the feed has its data.
 */
export function ProEventView({
  event,
  eventMarkets,
  matchMarkets,
  wallet,
  comments,
  communityAccess,
}: {
  readonly event: PublicProEvent;
  readonly eventMarkets: readonly PredictionMarketView[];
  readonly matchMarkets: Readonly<Record<string, PredictionMarketView>>;
  readonly wallet?: PredictionWallet;
  readonly comments: readonly CommunityCommentSummary[];
  readonly communityAccess?: ThreadAccess;
}) {
  const returnTo = `/events/${event.slug}`;
  const completed = event.status === "completed" && !event.live;
  const podium = [
    [1, "Champions", event.podium.champion],
    [2, "Runners-up", event.podium.runnerUp],
    [3, "Third place", event.podium.thirdPlace],
  ] as const;
  const showPodium = completed && podium.some(([, , team]) => Boolean(team));
  const liveMatches = event.matches.filter((match) => match.status === "live");
  const leadLive = [...liveMatches].sort(
    (a, b) => roundRank(b.roundLabel) - roundRank(a.roundLabel),
  )[0];
  const topMatches = event.matches
    .filter(
      (match) =>
        match.status !== "completed" &&
        isConfirmedTeam(match.teamA) &&
        isConfirmedTeam(match.teamB),
    )
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === "live" ? -1 : 1;
      if (a.status === "live") {
        return roundRank(b.roundLabel) - roundRank(a.roundLabel);
      }
      const left = a.scheduledAt ? Date.parse(a.scheduledAt) : Infinity;
      const right = b.scheduledAt ? Date.parse(b.scheduledAt) : Infinity;
      return left - right || roundRank(b.roundLabel) - roundRank(a.roundLabel);
    })
    .slice(0, 6);
  const broadcasts = event.matches.flatMap((match) =>
    match.watchOptions.map((option) => ({ match, option })),
  );
  const entries = event.teamEntries.filter(
    (entry) => entry.list !== "league" || !event.avpLeague,
  );
  const media =
    event.editorial.media.find((item) => item.featured) ??
    event.editorial.media[0];
  const photo =
    media?.kind === "hero-video"
      ? media.posterUrl
      : media
        ? media.url
        : undefined;
  const venue = event.editorial.venue;
  const structuredAddress = [
    venue?.addressLine1,
    venue?.addressLine2,
    venue?.locality,
    venue?.administrativeArea,
    venue?.postalCode,
    venue?.countryCode,
  ]
    .filter(Boolean)
    .join(", ");
  const address =
    venue?.formattedAddress ||
    structuredAddress ||
    event.editorial.venueAddress;
  const mapParameters = new URLSearchParams();
  if (venue?.latitude !== undefined && venue.longitude !== undefined) {
    mapParameters.set("latitude", String(venue.latitude));
    mapParameters.set("longitude", String(venue.longitude));
  } else if (address) {
    mapParameters.set("address", address);
  }
  const mapHref = address
    ? googleMapsSearchUrl({ address, googlePlaceId: venue?.googlePlaceId })
    : undefined;
  const rounds = bracketRounds(event);
  const groups = [...new Set(event.matches.map((match) => match.roundLabel))]
    .sort((a, b) => roundRank(b) - roundRank(a) || a.localeCompare(b))
    .map((round) => ({
      round,
      matches: event.matches
        .filter((match) => match.roundLabel === round)
        .sort((a, b) =>
          (a.scheduledAt ?? a.playedAt ?? "").localeCompare(
            b.scheduledAt ?? b.playedAt ?? "",
          ),
        ),
    }));
  const rowOf = (match: ProEventMatch) =>
    eventMatchRow(match, {
      context:
        match.leagueTeamAName && match.leagueTeamBName
          ? `${match.leagueTeamAName} vs ${match.leagueTeamBName}`
          : (match.court ?? undefined),
      market: matchMarkets[match.id],
    });
  const stateWords = event.live
    ? "Live now"
    : event.status === "completed"
      ? "Final"
      : event.status === "upcoming"
        ? "Upcoming"
        : "Pro Tour";
  const facts = [
    eventDates(event.startsOn, event.endsOn),
    event.editorial.venueName ?? event.location ?? "Location to be announced",
  ];
  const teamCount = event.teamCount || event.liveStandings.length;

  const index = [
    { id: "event-overview", label: "Overview" },
    { id: "where-to-watch", label: "Watch" },
    ...(event.avpLeague
      ? [{ id: "league-standings", label: "League standings" }]
      : []),
    ...(entries.length ? [{ id: "event-teams", label: "Teams" }] : []),
    ...(event.tournamentStatistics
      ? [{ id: "tournament-statistics", label: "Statistics" }]
      : []),
    ...(showPodium ? [{ id: "event-podium", label: "Podium" }] : []),
    ...(rounds.length ? [{ id: "event-bracket", label: "Bracket" }] : []),
    ...(event.pools.length ? [{ id: "pool-standings", label: "Pools" }] : []),
    ...(!event.avpLeague && event.liveStandings.length
      ? [{ id: "event-standings", label: "Standings" }]
      : []),
    ...(eventMarkets.length
      ? [{ id: "prediction-markets", label: "Predictions" }]
      : []),
    ...(topMatches.length
      ? [{ id: "top-matches", label: event.live ? "Live and next" : "Next" }]
      : []),
    { id: "match-results", label: "All matches" },
    { id: "event-conversation", label: "Conversation" },
  ];

  const heading = (
    <>
      {event.live ? (
        <StatusChip tone="live">{stateWords}</StatusChip>
      ) : (
        <StatusChip tone={completed ? "ok" : "neutral"}>
          {stateWords}
        </StatusChip>
      )}
      <SectionHeadline id="event-title" level={1}>
        {event.name}
      </SectionHeadline>
      <p className="live-hero__meta">
        <span className="td-num">{facts[0]}</span>, {facts[1]}
      </p>
    </>
  );

  return (
    <main
      className="pro-page live-ground"
      data-zone={event.live ? "live" : "athletic"}
      id="main"
      tabIndex={-1}
    >
      <script
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(professionalEventJsonLd(event)),
        }}
        type="application/ld+json"
      />
      <section aria-labelledby="event-title" className="site-wrap live-hero">
        {photo ? (
          <PhotoWash
            className="live-hero__photo td-rise"
            image={
              <img
                alt={media?.alt ?? ""}
                className="td-photowash__img"
                decoding="async"
                fetchPriority="high"
                loading="eager"
                src={photo}
              />
            }
            radius="panel"
          >
            {heading}
          </PhotoWash>
        ) : (
          <div className="pro-hero-plain td-rise">{heading}</div>
        )}
      </section>

      {event.live && leadLive ? (
        <LiveNow event={event} match={leadLive} playing={liveMatches.length} />
      ) : null}

      <div className="site-wrap live-host pro-host">
        <Link className="site-link" href="/pro" prefetch={false}>
          <Icon name="chevron-left" size="inline" />
          <span>Pro Tour</span>
        </Link>
        <span className="site-meta">
          {event.source === "avp" ? "AVP" : "Beach Pro Tour"}
          {event.category ? ` · ${event.category}` : ""} ·{" "}
          {event.genderCategory}
        </span>
      </div>
      <SectionIndex items={index} />

      <EventSection id="event-overview" title="At a glance">
        {completed ? (
          <p className="pro-result">
            <Icon name="trophy" size="control" />
            <span>
              <b>
                {event.podium.champion
                  ? `${event.podium.champion.label} won ${event.name}.`
                  : "The tournament is complete."}
              </b>
              {event.podium.champion && event.podium.runnerUp ? (
                <span className="site-meta">
                  They beat {event.podium.runnerUp.label} in the final.
                </span>
              ) : null}
            </span>
          </p>
        ) : null}
        {event.editorial.summary ? (
          <p className="pro-summary">{event.editorial.summary}</p>
        ) : null}
        <dl className="pub-figures">
          <div>
            <dt>When</dt>
            <dd>
              <span className="pub-figures__value td-num">{facts[0]}</span>
            </dd>
          </div>
          <div>
            <dt>Teams</dt>
            <dd>
              <span className="pub-figures__value td-num">
                {teamCount > 0 ? teamCount : "—"}
              </span>
            </dd>
          </div>
          <div>
            <dt>{event.currentRound ?? "Matches"}</dt>
            <dd>
              {event.matchCount > 0 ? (
                <>
                  <span className="pub-figures__value td-num">
                    {event.completedMatchCount} of {event.matchCount}
                  </span>
                  <span className="site-meta">matches played</span>
                </>
              ) : (
                <span className="pub-figures__value">Schedule to come</span>
              )}
            </dd>
          </div>
          <div>
            <dt>Updated</dt>
            <dd>
              <span className="pub-figures__value td-num">
                {shortStamp(event.lastSyncedAt) ?? "—"}
              </span>
              <span className="site-meta">UTC, from the official feed</span>
            </dd>
          </div>
        </dl>
        {address && mapHref ? (
          <div className="pro-venue">
            <a
              className="pro-venue__map"
              href={mapHref}
              rel="noreferrer"
              target="_blank"
            >
              <img
                alt={`Map of ${event.editorial.venueName ?? address}`}
                loading="lazy"
                src={`/api/places/map?${mapParameters.toString()}`}
              />
              <span className="td-sr"> (opens in a new tab)</span>
            </a>
            <div className="pro-venue__text">
              <h3 className="site-h4">
                {event.editorial.venueName ?? event.location ?? "The venue"}
              </h3>
              <p>{address}</p>
              {event.editorial.timezone ? (
                <p className="site-meta">
                  Times are shown in {event.editorial.timezone}.
                </p>
              ) : null}
              <div className="site-actions">
                <OutLink href={mapHref}>Open in Maps</OutLink>
                <CopyAddress address={address} />
              </div>
            </div>
          </div>
        ) : null}
        <div className="site-actions">
          {event.editorial.ticketUrl ? (
            <OutLink href={event.editorial.ticketUrl}>
              Tickets and event access
            </OutLink>
          ) : null}
          {event.sibling ? (
            <Link
              className="site-link"
              href={`/events/${event.sibling.slug}`}
              prefetch={false}
            >
              <span>See the {event.sibling.genderCategory}’s division</span>
              <Icon name="chevron-right" size="inline" />
            </Link>
          ) : null}
          <OutLink href={event.sourceUrl}>Official source</OutLink>
        </div>
      </EventSection>

      <EventSection id="where-to-watch" title="Where to watch">
        {event.watchOptions.length > 0 || broadcasts.length > 0 ? (
          <>
            {event.watchOptions.length > 0 ? (
              <ul aria-label="Event coverage" className="pub-rows">
                {event.watchOptions.map((option) => {
                  const body = (
                    <>
                      <span className="pub-row__main">
                        <b>{option.label}</b>
                        <span className="site-meta">
                          {option.channelName ??
                            (option.url
                              ? "Open the stream"
                              : "Broadcast confirmed")}
                        </span>
                      </span>
                      <span className="pub-row__end">
                        <Icon
                          name={
                            option.kind === "youtube" ? "video" : "media-play"
                          }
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
            ) : null}
            {broadcasts.length > 0 ? (
              <BroadcastRows broadcasts={broadcasts} />
            ) : null}
          </>
        ) : (
          <Quiet>
            Broadcast details have not been announced yet. Duna shows the stream
            or TV channel here as soon as it is confirmed.
          </Quiet>
        )}
      </EventSection>

      {event.avpLeague ? (
        <EventSection
          id="league-standings"
          lead={`${event.avpLeague.season} AVP League, ${event.avpLeague.overall.length} clubs.`}
          title="League standings"
        >
          <div className="pub-two">
            <AvpDivision label="Men’s" teams={event.avpLeague.men} />
            <AvpDivision label="Women’s" teams={event.avpLeague.women} />
          </div>
          <section aria-label="Overall team standings" className="pro-block">
            <h3 className="site-h4">Overall, men’s and women’s combined</h3>
            <div className="pro-table-wrap">
              <table className="pro-table">
                <caption className="td-sr">Overall team standings</caption>
                <thead>
                  <tr>
                    <th scope="col">Rank</th>
                    <th scope="col">League team</th>
                    <th scope="col">Played</th>
                    <th scope="col">W</th>
                    <th scope="col">L</th>
                    <th scope="col">Match points</th>
                    <th scope="col">Win %</th>
                  </tr>
                </thead>
                <tbody>
                  {event.avpLeague.overall.map((standing) => (
                    <tr key={standing.teamName}>
                      <td className="td-num">{standing.rank}</td>
                      <th scope="row">{standing.teamName}</th>
                      <td className="td-num">{standing.matchesPlayed}</td>
                      <td className="td-num">{standing.wins}</td>
                      <td className="td-num">{standing.losses}</td>
                      <td className="td-num">{standing.matchPoints}</td>
                      <td className="td-num">
                        {standing.winPercentage.toLocaleString("en-US", {
                          maximumFractionDigits: 1,
                        })}
                        %
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </EventSection>
      ) : null}

      {entries.length > 0 ? (
        <EventSection
          id="event-teams"
          lead={`${event.teamEntries.length} teams on the official entry lists.`}
          title="Teams"
        >
          {ENTRY_LISTS.filter(([list]) =>
            entries.some((entry) => entry.list === list),
          ).map(([list, label], position) => {
            const listed = entries.filter((entry) => entry.list === list);
            return (
              <details className="pro-list" key={list} open={position === 0}>
                <summary>
                  <span className="site-h4">{label}</span>
                  <span className="site-meta td-num">{listed.length}</span>
                  <Icon name="chevron-down" size="inline" />
                </summary>
                <EntryTable entries={listed} list={label} />
              </details>
            );
          })}
        </EventSection>
      ) : null}

      {event.tournamentStatistics ? (
        <EventSection id="tournament-statistics" title="Tournament statistics">
          <TournamentStatistics
            insights={event.tournamentInsights}
            statistics={event.tournamentStatistics}
          />
        </EventSection>
      ) : null}

      {showPodium ? (
        <EventSection id="event-podium" title="Podium">
          <ol className="pro-podium">
            {podium.map(([place, label, team]) =>
              team ? (
                <li data-place={place} key={place}>
                  <span className="pro-podium__place td-num">{place}</span>
                  <span className="pro-podium__who">
                    <span className="site-meta">{label}</span>
                    <b className="pro-cell-team">
                      <CountryChip code={team.countryCode} />
                      {team.label}
                    </b>
                    <span className="site-meta">
                      <TeamPlayers players={team.players} />
                    </span>
                  </span>
                  {place === 1 ? (
                    <Icon name="trophy" size="control" />
                  ) : (
                    <Icon name="medal" size="control" />
                  )}
                </li>
              ) : null,
            )}
          </ol>
        </EventSection>
      ) : null}

      {rounds.length > 0 ? (
        <EventSection
          id="event-bracket"
          lead={`${rounds.reduce((sum, round) => sum + round.matches.length, 0)} knockout matches with both teams known.`}
          title="Bracket"
        >
          <div className="live-bracket">
            <BracketTree
              label={`${event.name} bracket`}
              linkAs={Link}
              rounds={rounds}
            />
          </div>
        </EventSection>
      ) : null}

      {event.pools.length > 0 ? (
        <EventSection
          id="pool-standings"
          lead={`${event.pools.length} pools in the opening stage.`}
          title="Pools"
        >
          <div className="live-pools">
            {event.pools.slice(0, 2).map((pool) => (
              <PoolBlock key={pool.name} pool={pool} />
            ))}
          </div>
          {event.pools.length > 2 ? (
            <More summary={`See all ${event.pools.length} pools`}>
              <div className="live-pools">
                {event.pools.slice(2).map((pool) => (
                  <PoolBlock key={pool.name} pool={pool} />
                ))}
              </div>
            </More>
          ) : null}
        </EventSection>
      ) : null}

      {!event.avpLeague && event.liveStandings.length > 0 ? (
        <EventSection
          id="event-standings"
          title={event.live ? "Live standings" : "Standings"}
        >
          <StandingsTable
            caption="Tournament standings"
            rows={event.liveStandings.slice(0, 8)}
          />
          {event.liveStandings.length > 8 ? (
            <More summary={`See all ${event.liveStandings.length} places`}>
              <StandingsTable
                caption="More places"
                offset={8}
                rows={event.liveStandings.slice(8)}
              />
            </More>
          ) : null}
        </EventSection>
      ) : null}

      {eventMarkets.length > 0 ? (
        <EventSection
          id="prediction-markets"
          lead="What Duna members predict with free play credits. Credits have no cash value and cannot be bought or redeemed."
          title="Who wins it all?"
        >
          <TournamentMarkets
            entries={event.winnerPrediction.entries}
            eventSlug={event.slug}
            markets={eventMarkets}
            returnTo={returnTo}
            wallet={wallet}
          />
        </EventSection>
      ) : null}

      {topMatches.length > 0 ? (
        <EventSection
          id="top-matches"
          title={event.live ? "Live now and next" : "Next on court"}
        >
          <MatchRows
            label={event.live ? "Live and next matches" : "Next matches"}
            matches={topMatches.map((match) =>
              eventMatchRow(match, {
                context: match.court ?? undefined,
                market: matchMarkets[match.id],
              }),
            )}
          />
        </EventSection>
      ) : null}

      <EventSection
        id="match-results"
        lead={
          event.matches.length
            ? `${event.matches.length} matches, latest round first.`
            : undefined
        }
        title="Every match"
      >
        {groups.length === 0 ? (
          <Quiet>The match schedule has not been published yet.</Quiet>
        ) : (
          <>
            {groups.slice(0, 2).map((group) => (
              <RoundGroup group={group} key={group.round} rowOf={rowOf} />
            ))}
            {groups.length > 2 ? (
              <More
                summary={`See every round, ${event.matches.length} matches`}
              >
                {groups.slice(2).map((group) => (
                  <RoundGroup group={group} key={group.round} rowOf={rowOf} />
                ))}
              </More>
            ) : null}
          </>
        )}
      </EventSection>

      <div className="site-wrap pub-sec pro-sec" id="event-conversation">
        <CommunityThread
          access={communityAccess}
          comments={comments}
          returnTo={returnTo}
          subject={{ type: "pro-event", id: event.id }}
          title="Event conversation"
        />
      </div>
    </main>
  );
}

function RoundGroup({
  group,
  rowOf,
}: {
  readonly group: { readonly round: string; readonly matches: ProEventMatch[] };
  readonly rowOf: (match: ProEventMatch) => ReturnType<typeof eventMatchRow>;
}) {
  return (
    <section aria-label={group.round} className="pro-block">
      <h3 className="site-h4">
        {group.round}{" "}
        <span className="site-meta td-num">
          {group.matches.length}{" "}
          {group.matches.length === 1 ? "match" : "matches"}
        </span>
      </h3>
      <MatchRows
        label={`${group.round} matches`}
        matches={group.matches.slice(0, 4).map(rowOf)}
      />
      {group.matches.length > 4 ? (
        <More
          summary={`See all ${group.matches.length} ${group.round} matches`}
        >
          <MatchRows
            label={`More ${group.round} matches`}
            matches={group.matches.slice(4).map(rowOf)}
          />
        </More>
      ) : null}
    </section>
  );
}

function BroadcastRows({
  broadcasts,
}: {
  readonly broadcasts: readonly {
    readonly match: ProEventMatch;
    readonly option: ProEventMatch["watchOptions"][number];
  }[];
}) {
  const row = ({
    match,
    option,
  }: {
    readonly match: ProEventMatch;
    readonly option: ProEventMatch["watchOptions"][number];
  }) => {
    const body = (
      <>
        <span className="pub-row__main">
          <b>
            {match.leagueTeamAName ?? match.teamA.label} vs{" "}
            {match.leagueTeamBName ?? match.teamB.label}
          </b>
          <span className="site-meta">
            {match.time ?? "Time to be confirmed"} · {option.label}
          </span>
        </span>
        <span className="pub-row__end">
          <Icon name="chevron-right" size="inline" />
        </span>
      </>
    );
    return (
      <li key={`${match.id}-${option.id}`}>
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
          <Link
            className="pub-row pub-row--link"
            href={match.canonicalPath}
            prefetch={false}
          >
            {body}
          </Link>
        )}
      </li>
    );
  };
  return (
    <>
      <ul aria-label="Match broadcasts" className="pub-rows">
        {broadcasts.slice(0, 6).map(row)}
      </ul>
      {broadcasts.length > 6 ? (
        <More summary={`See all ${broadcasts.length} broadcasts`}>
          <ul aria-label="More match broadcasts" className="pub-rows">
            {broadcasts.slice(6).map(row)}
          </ul>
        </More>
      ) : null}
    </>
  );
}
