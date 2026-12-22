import "../../../../detail.css";
import "@/components/league/league.css";
import type { LeaguePublicSeason } from "@duna/api";
import {
  Chip,
  Glass,
  Icon,
  Notice,
  SectionHeadline,
  Surface,
} from "@duna/ui/tideline";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { actionHref, pageViewer } from "@/components/club/viewer";
import { JoinPanel } from "@/components/league/join-panel";
import {
  deadlineOf,
  divisionSpots,
  fewestPlacesLeft,
  lastNightOn,
  matchFormatLine,
  nightDays,
  nightTimes,
  perPlayerNight,
  priceFigure,
  seasonQuestions,
  seasonTimeline,
  teamSizeWord,
  venueMoment,
} from "@/components/league/join-model";
import {
  dateLine,
  seasonStatusLine,
  seasonStatusWords,
} from "@/components/league/league-words";
import { SeasonCountdown } from "@/components/league/season-countdown";
import {
  SeasonFacts,
  SeasonPlayoffs,
  SeasonSchedule,
  SeasonStandings,
} from "@/components/league/season-parts";
import { LinkButton } from "@/components/site/link-button";
import { getServerCaller, getServerContext } from "@/lib/api";

type Params = Promise<{ slug: string; seasonSlug: string }>;

const loadSeason = cache(
  async (
    organizationSlug: string,
    seasonSlug: string,
  ): Promise<LeaguePublicSeason | null> => {
    const caller = await getServerCaller();
    try {
      return await caller.public.leagues.season({
        organizationSlug,
        seasonSlug,
      });
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code === "NOT_FOUND")
        return null;
      throw error;
    }
  },
);

export async function generateMetadata({
  params,
}: {
  readonly params: Params;
}): Promise<Metadata> {
  const { slug, seasonSlug } = await params;
  const season = await loadSeason(slug, seasonSlug);
  if (!season) return { title: "League not found", robots: { index: false } };
  const description = (
    season.summary ??
    `${season.name}: a league at ${season.organization.name} on Duna.`
  ).slice(0, 155);
  return {
    title: `${season.name} · ${season.organization.name}`,
    description,
    alternates: { canonical: `/clubs/${slug}/leagues/${seasonSlug}` },
    // A demo club's pages open by direct link but are never indexed. The
    // season page has no Markdown companion yet, so it stays out of the
    // sitemap either way.
    robots: season.demo
      ? { index: false, follow: false }
      : { index: true, follow: true },
  };
}

/**
 * A club's league season: a page that sells the season before it asks for
 * anything. The hero says what it is and how long is left to join; the rail
 * (first on a phone) holds the price and the join form; below, the week at a
 * glance, who is in, how the season runs and the questions players ask. Once
 * play starts, the schedule, the table and the playoffs take over.
 */
export default async function LeagueSeasonPage({
  params,
}: {
  readonly params: Params;
}) {
  const { slug, seasonSlug } = await params;
  const [season, viewer, context] = await Promise.all([
    loadSeason(slug, seasonSlug),
    pageViewer(),
    getServerContext(),
  ]);
  if (!season) notFound();
  const now = context.now.getTime();
  const joinable = season.registration.open || season.registration.waitlist;
  // A passed deadline reads like a closed registration, whatever the status.
  const status =
    season.status === "registration-open" && season.registration.waitlist
      ? seasonStatusWords["registration-closed"]
      : seasonStatusWords[season.status];
  const statusLine =
    season.status === "registration-open" && season.registration.waitlist
      ? status.label
      : seasonStatusLine(season);
  const path = `/clubs/${slug}/leagues/${seasonSlug}`;
  const deadline = deadlineOf(season, now);
  const night = season.nights[0];
  const spots = divisionSpots(season);
  const fewest = fewestPlacesLeft(season);
  const perNight = perPlayerNight(season);
  const before = [
    "registration-open",
    "registration-closed",
    "scheduled",
  ].includes(season.status);
  const timeline = seasonTimeline(season, now);
  const questions = seasonQuestions(season);
  const countdown = deadline
    ? {
        until: deadline.at,
        label:
          deadline.kind === "closes"
            ? "Registration closes in"
            : "The season starts in",
        fallback: venueMoment(deadline.at, season.timezone),
      }
    : undefined;

  return (
    <main className="site-wrap lgw lgw--season" id="main">
      <p className="lgw-crumb">
        <a href={`/clubs/${slug}`}>{season.organization.name}</a>
        <span aria-hidden> / </span>
        League
      </p>
      <Surface as="header" className="lgw-hero" variant="golden-hour">
        <div className="lgw-hero__words">
          <Chip tone={status.tone}>{statusLine}</Chip>
          <SectionHeadline className="lgw-hero__title" level={1}>
            {season.name}
          </SectionHeadline>
          {season.summary ? (
            <p className="lgw-hero__lead">{season.summary}</p>
          ) : null}
          <ul aria-label="The season at a glance" className="lgw-hero__facts">
            {night ? (
              <li>
                <Icon name="calendar" size="inline" />
                {`${nightDays(season)}, ${nightTimes(night)}`}
              </li>
            ) : null}
            <li>
              <Icon name="schedule" size="inline" />
              {`${season.weeks} ${season.weeks === 1 ? "week" : "weeks"} from ${dateLine(season.startsOn)}`}
            </li>
            <li>
              <Icon name="team" size="inline" />
              {`${teamSizeWord(season.teamSize)} · ${season.divisions.map((division) => division.name).join(", ")}`}
            </li>
          </ul>
        </div>
        {countdown && season.status !== "cancelled" ? (
          <Glass className="lgw-hero__count">
            <SeasonCountdown
              fallback={countdown.fallback}
              label={countdown.label}
              onDone={
                deadline?.kind === "closes"
                  ? "Registration has closed: new entries join the waitlist."
                  : "Week one is under way."
              }
              until={countdown.until}
            />
          </Glass>
        ) : null}
      </Surface>

      {season.status === "cancelled" ? (
        <Notice tone="warning">
          This season was cancelled. Paid entries were refunded.
        </Notice>
      ) : null}

      <div className="lgw-columns">
        {joinable || season.status === "scheduled" ? (
          <aside aria-labelledby="season-join" className="lgw-rail" id="join">
            <div className="lgw-price">
              <p className="lgw-price__figure td-num">{priceFigure(season)}</p>
              <p className="lgw-price__basis">
                {season.priceMinor > 0
                  ? `per ${season.priceBasis} for ${season.weeks} ${season.weeks === 1 ? "week" : "weeks"}`
                  : `for all ${season.weeks} ${season.weeks === 1 ? "week" : "weeks"}`}
              </p>
              {perNight ? (
                <p className="lgw-price__night">
                  <span className="td-num">{perNight}</span>
                  {" a player a night"}
                </p>
              ) : null}
            </div>
            {season.registration.open && fewest !== null ? (
              <p className="lgw-rail__spots">
                <Icon name="users" size="inline" />
                {fewest === 0
                  ? "A division is full: its new teams join the waitlist"
                  : `${fewest} ${fewest === 1 ? "place" : "places"} left${spots.length > 1 ? " in the fullest division" : ""}`}
              </p>
            ) : null}
            {deadline?.kind === "closes" ? (
              <p className="lgw-rail__deadline">
                <Icon name="timer" size="inline" />
                {`Places close ${venueMoment(deadline.at, season.timezone)}`}
              </p>
            ) : null}
            <h2 className="lgw-h2" id="season-join">
              {joinable
                ? season.registration.waitlist
                  ? "Join the waitlist"
                  : "Join"
                : "Registration closed"}
            </h2>
            {!viewer.signedIn ? (
              <>
                <LinkButton
                  block
                  href={actionHref({
                    signedIn: false,
                    target: path,
                    product: season.name,
                    organization: season.organization.name,
                  })}
                  variant="primary"
                >
                  Sign in to join
                </LinkButton>
                <p className="lgw-quiet">
                  New to Duna? Signing up takes a minute, and your schedule,
                  scores and table live in the app.
                </p>
              </>
            ) : joinable ? (
              <JoinPanel season={season} />
            ) : (
              <p className="lgw-quiet">
                Registration has closed. Ask the club about filling in as a sub.
              </p>
            )}
          </aside>
        ) : null}

        <div className="lgw-stack lgw-main">
          <section aria-label="The week" className="lgw-glance">
            <div className="lgw-tile">
              <Icon name="under-lights" size="control" />
              <p className="lgw-tile__big">
                {night ? nightDays(season) : "Weekly"}
              </p>
              <p className="lgw-tile__small">
                {night ? nightTimes(night) : "Times from the club"}
              </p>
            </div>
            <div className="lgw-tile">
              <Icon name="schedule" size="control" />
              <p className="lgw-tile__big td-num">{`${season.weeks} ${season.weeks === 1 ? "week" : "weeks"}`}</p>
              <p className="lgw-tile__small">
                {`${dateLine(season.startsOn)} to ${dateLine(lastNightOn(season))}`}
              </p>
            </div>
            <div className="lgw-tile">
              <Icon name="set" size="control" />
              <p className="lgw-tile__big">
                {`${season.play.roundsPerWeek === 1 ? "One match" : `${season.play.roundsPerWeek} matches`} a night`}
              </p>
              <p className="lgw-tile__small">{matchFormatLine(season)}</p>
            </div>
            <div className="lgw-tile">
              <Icon name="trophy" size="control" />
              <p className="lgw-tile__big">
                {season.playoff ? "Playoffs" : "The table decides"}
              </p>
              <p className="lgw-tile__small">
                {season.playoff
                  ? `Top ${season.playoff.teams} of each division`
                  : "First place takes the title"}
              </p>
            </div>
          </section>

          {before ? (
            <section aria-labelledby="season-places" className="lgw-section">
              <SectionHeadline id="season-places">Who is in</SectionHeadline>
              <ul className="lgw-divisions">
                {spots.map((spot) => (
                  <li className="lgw-division" key={spot.id}>
                    <div className="lgw-division__head">
                      <span className="lgw-division__name">{spot.name}</span>
                      <span className="lgw-division__line">{spot.line}</span>
                    </div>
                    {spot.maxTeams ? (
                      <span aria-hidden className="lgw-meter">
                        {Array.from({ length: spot.maxTeams }, (_, index) => (
                          <span
                            className="lgw-meter__slot"
                            data-taken={index < spot.teams || undefined}
                            key={index}
                          />
                        ))}
                      </span>
                    ) : null}
                    {spot.waitlisted > 0 ? (
                      <span className="lgw-quiet">
                        {`${spot.waitlisted} on the waitlist`}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
              {season.teams.length > 0 ? (
                <ul aria-label="Teams entered" className="lgw-entered">
                  {season.teams.map((team) => (
                    <li key={team.id}>
                      {team.name}
                      {team.status === "waitlisted" ? (
                        <span className="lgw-quiet"> · waitlist</span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="lgw-quiet">
                  No teams yet: the first in picks their division.
                </p>
              )}
            </section>
          ) : null}

          {before ? (
            <section aria-labelledby="season-runs" className="lgw-section">
              <SectionHeadline id="season-runs">
                How the season runs
              </SectionHeadline>
              <ol className="lgw-timeline">
                {timeline.map((step) => (
                  <li
                    className="lgw-step"
                    data-state={step.state}
                    key={step.id}
                  >
                    <span aria-hidden className="lgw-step__dot">
                      {step.state === "done" ? (
                        <Icon name="check" size="chip" />
                      ) : null}
                    </span>
                    <div className="lgw-step__words">
                      <p className="lgw-step__title">
                        {step.title}
                        {step.state === "now" ? (
                          <span className="lgw-step__now">Now</span>
                        ) : null}
                      </p>
                      <p className="lgw-step__detail">{step.detail}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          {season.schedule.length > 0 ? (
            <section aria-labelledby="season-schedule" className="lgw-section">
              <h2 className="lgw-h2" id="season-schedule">
                Schedule
              </h2>
              <SeasonSchedule season={season} />
            </section>
          ) : null}
          {season.schedule.length > 0 ? (
            <section aria-labelledby="season-standings" className="lgw-section">
              <h2 className="lgw-h2" id="season-standings">
                Standings
              </h2>
              <SeasonStandings season={season} />
            </section>
          ) : null}
          {season.playoffs.length > 0 ? (
            <section aria-labelledby="season-playoffs" className="lgw-section">
              <h2 className="lgw-h2" id="season-playoffs">
                Playoffs
              </h2>
              <SeasonPlayoffs season={season} />
            </section>
          ) : null}
          {!before && season.teams.length > 0 ? (
            <section aria-labelledby="season-teams" className="lgw-section">
              <h2 className="lgw-h2" id="season-teams">
                Teams
              </h2>
              <ul className="lgw-teams">
                {season.teams.map((team) => (
                  <li key={team.id}>
                    {team.name}
                    {team.status === "waitlisted" ? (
                      <span className="lgw-quiet"> · waitlist</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="season-facts" className="lgw-section">
            <SectionHeadline id="season-facts">The details</SectionHeadline>
            <SeasonFacts season={season} />
          </section>

          {before ? (
            <section aria-labelledby="season-questions" className="lgw-section">
              <SectionHeadline id="season-questions">
                Good to know
              </SectionHeadline>
              <div className="lgw-faq">
                {questions.map((item) => (
                  <details className="lgw-faq__item" key={item.id}>
                    <summary>{item.question}</summary>
                    <p>{item.answer}</p>
                  </details>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </main>
  );
}
