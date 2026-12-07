import "../../../../detail.css";
import "@/components/league/league.css";
import type { LeaguePublicSeason } from "@duna/api";
import { Chip, Notice } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { actionHref, pageViewer } from "@/components/club/viewer";
import { JoinPanel } from "@/components/league/join-panel";
import {
  seasonStatusLine,
  seasonStatusWords,
} from "@/components/league/league-words";
import {
  SeasonFacts,
  SeasonPlayoffs,
  SeasonSchedule,
  SeasonStandings,
} from "@/components/league/season-parts";
import { LinkButton } from "@/components/site/link-button";
import { getServerCaller } from "@/lib/api";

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

/** A club's league season: what it is, how to join, the schedule and table. */
export default async function LeagueSeasonPage({
  params,
}: {
  readonly params: Params;
}) {
  const { slug, seasonSlug } = await params;
  const [season, viewer] = await Promise.all([
    loadSeason(slug, seasonSlug),
    pageViewer(),
  ]);
  if (!season) notFound();
  const status = seasonStatusWords[season.status];
  const joinable = season.registration.open || season.registration.waitlist;
  const path = `/clubs/${slug}/leagues/${seasonSlug}`;
  return (
    <main className="site-wrap lgw" id="main">
      <header className="lgw-head">
        <p className="lgw-eyebrow">
          <a href={`/clubs/${slug}`}>{season.organization.name}</a>
          {" · League"}
        </p>
        <h1 className="td-display lgw-title">{season.name}</h1>
        {season.summary ? <p className="td-lead">{season.summary}</p> : null}
        <Chip tone={status.tone}>{seasonStatusLine(season)}</Chip>
      </header>
      {season.status === "cancelled" ? (
        <Notice tone="warning">
          This season was cancelled. Paid entries were refunded.
        </Notice>
      ) : null}
      <div className="lgw-columns">
        <div className="lgw-stack">
          <section aria-labelledby="season-facts" className="lgw-section">
            <h2 className="lgw-h2" id="season-facts">
              The season
            </h2>
            <SeasonFacts season={season} />
          </section>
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
          {season.teams.length > 0 ? (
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
        </div>
        {joinable || season.status === "scheduled" ? (
          <aside aria-labelledby="season-join" className="lgw-rail">
            <h2 className="lgw-h2" id="season-join">
              {joinable ? "Join" : "Registration closed"}
            </h2>
            {!viewer.signedIn ? (
              <LinkButton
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
            ) : joinable ? (
              <JoinPanel season={season} />
            ) : (
              <p className="lgw-quiet">
                Registration has closed. Ask the club about filling in as a sub.
              </p>
            )}
          </aside>
        ) : null}
      </div>
    </main>
  );
}
