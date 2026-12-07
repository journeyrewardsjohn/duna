import "@/components/player/player.css";
import "@/components/league/league.css";
import { Chip, Notice } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppLink } from "@/components/app-shell/navigation";
import {
  dateLine,
  seasonStatusLine,
  seasonStatusWords,
  timeLine,
} from "@/components/league/league-words";
import {
  PayButton,
  ResultControls,
  SubRequest,
} from "@/components/league/my-league-controls";
import {
  FixtureLine,
  SeasonPlayoffs,
  SeasonSchedule,
  SeasonStandings,
} from "@/components/league/season-parts";
import { ReadFailed } from "@/components/player/states";
import { getServerCaller } from "@/lib/api";
import { settleServerRead } from "@/lib/server-read";

export const metadata: Metadata = { title: "My league" };

/**
 * My league (`/app/leagues/[seasonId]`): this week's match (report, confirm
 * or dispute the result), my team and its code, my schedule, the table and
 * the playoffs, and a sub for a week.
 */
export default async function MyLeaguePage({
  params,
}: {
  readonly params: Promise<{ seasonId: string }>;
}) {
  const { seasonId } = await params;
  const caller = await getServerCaller();
  const loaded = await settleServerRead(async () => {
    try {
      return await caller.player.leagues.season({ seasonId });
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code === "NOT_FOUND")
        return null;
      throw error;
    }
  }, "web.leagues.season");
  if (!loaded.ok) {
    return (
      <div className="pp">
        <h1 className="td-display pp-title">My league</h1>
        <ReadFailed
          busy={loaded.busy}
          reference={loaded.reference}
          what="Your league"
        />
      </div>
    );
  }
  if (!loaded.value) notFound();
  const { season, registration, team, thisWeek, subPool, mySubs } =
    loaded.value;
  const status = seasonStatusWords[season.status];
  const today = new Date().toISOString().slice(0, 10);
  const upcomingWeeks = season.schedule
    .filter((week) => week.playOn >= today)
    .map((week) => ({
      id: week.id,
      label: `${week.phase === "playoffs" ? "Playoffs" : `Week ${week.weekNumber}`} · ${dateLine(week.playOn)}`,
    }));
  return (
    <div className="pp lgw">
      <header className="pp-head">
        <div className="pp-head__text">
          <p className="lgw-eyebrow">
            <AppLink
              href={`/clubs/${season.organization.slug}/leagues/${season.slug}`}
            >
              {season.organization.name}
            </AppLink>
          </p>
          <h1 className="td-display pp-title">{season.name}</h1>
          <p className="td-lead">
            {team
              ? team.name
              : registration.role === "sub"
                ? "On the sub list"
                : "Waiting for a team"}
          </p>
        </div>
        <Chip tone={status.tone}>{seasonStatusLine(season)}</Chip>
      </header>

      {registration.status === "pending-payment" ? (
        <section className="lgw-section">
          <Notice tone="attention">Your place is held until you pay.</Notice>
          <PayButton
            registrationId={registration.registrationId}
            seasonId={season.id}
          />
        </section>
      ) : null}
      {registration.status === "waitlisted" ? (
        <Notice tone="info">
          You are on the waitlist. The club tells you when a place opens.
        </Notice>
      ) : null}

      {thisWeek && team ? (
        <section aria-labelledby="this-week" className="lgw-section">
          <h2 className="lgw-h2" id="this-week">
            {season.status === "playoffs"
              ? "Your playoff match"
              : "Your next match"}
          </h2>
          <ul className="lgw-fixtures">
            <FixtureLine
              fixture={thisWeek}
              highlight={team.id}
              timeZone={season.timezone}
            />
          </ul>
          {thisWeek.startsAt ? (
            <p className="lgw-quiet">
              {`${dateLine(thisWeek.startsAt.slice(0, 10))} at ${timeLine(thisWeek.startsAt, season.timezone)}${thisWeek.courtLabel ? `, ${thisWeek.courtLabel}` : ""}`}
            </p>
          ) : null}
          {season.status === "in-season" || season.status === "playoffs" ? (
            <ResultControls
              fixture={thisWeek}
              myTeamId={team.id}
              seasonId={season.id}
            />
          ) : null}
        </section>
      ) : null}

      {team ? (
        <section aria-labelledby="my-team" className="lgw-section">
          <h2 className="lgw-h2" id="my-team">
            Your team
          </h2>
          <ul className="lgw-teams">
            {team.roster.map((entry) => (
              <li key={entry.registrationId}>
                {entry.displayName}
                {entry.role === "captain" ? (
                  <span className="lgw-quiet"> · captain</span>
                ) : null}
                {entry.status === "pending-payment" ? (
                  <span className="lgw-quiet"> · paying</span>
                ) : null}
              </li>
            ))}
          </ul>
          {team.joinCode ? (
            <p className="lgw-quiet">
              {"Teammates join with the code "}
              <strong className="lgw-code">{team.joinCode}</strong>
              {" on the league's page."}
            </p>
          ) : null}
        </section>
      ) : null}

      {season.schedule.length > 0 ? (
        <section aria-labelledby="my-schedule" className="lgw-section">
          <h2 className="lgw-h2" id="my-schedule">
            {team ? "Your schedule" : "Schedule"}
          </h2>
          <SeasonSchedule highlight={team?.id ?? null} season={season} />
        </section>
      ) : null}

      {season.schedule.length > 0 ? (
        <section aria-labelledby="table" className="lgw-section">
          <h2 className="lgw-h2" id="table">
            Standings
          </h2>
          <SeasonStandings highlight={team?.id ?? null} season={season} />
        </section>
      ) : null}

      {season.playoffs.length > 0 ? (
        <section aria-labelledby="playoffs" className="lgw-section">
          <h2 className="lgw-h2" id="playoffs">
            Playoffs
          </h2>
          <SeasonPlayoffs highlight={team?.id ?? null} season={season} />
        </section>
      ) : null}

      {team &&
      (season.status === "scheduled" || season.status === "in-season") ? (
        <section aria-labelledby="subs" className="lgw-section">
          <h2 className="lgw-h2" id="subs">
            Need a sub?
          </h2>
          {mySubs.length > 0 ? (
            <ul className="lgw-teams">
              {mySubs.map((sub) => (
                <li key={sub.id}>
                  {`${sub.displayName}: ${sub.status === "requested" ? "waiting for the club" : sub.status}`}
                </li>
              ))}
            </ul>
          ) : null}
          <SubRequest
            pool={subPool}
            seasonId={season.id}
            teamId={team.id}
            weeks={upcomingWeeks}
          />
        </section>
      ) : null}
    </div>
  );
}
