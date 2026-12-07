import { hqHref } from "@duna/core/hq-routes";
import { Icon } from "@duna/ui/icons";
import { Button, Chip, EmptyState, ErrorState } from "@duna/ui/tideline";
import Link from "next/link";
import { AccessDeniedState } from "@/lib/access-state";
import {
  nightsLine,
  priceLine,
  statusCopy,
  statusLine,
} from "@/components/leagues/league-model";
import { loadSeasons } from "@/components/leagues/leagues-data";
import { PageHeader, PageSection } from "@/components/shell/page-header";
import { getHqSession, hasScope } from "@/components/shell/hq-session";
import { ShellPage } from "@/components/shell/shell-context";

/** Events › Leagues: every season, what state it is in and what comes next. */
export default async function LeaguesPage() {
  const session = await getHqSession();
  if (session.access !== "operator") return null; // the shell says why
  const ask = (
    <ShellPage
      askLabel="Leagues"
      askStarters={[
        "Which league results are still missing this week?",
        "Plan an eight-week Tuesday coed league",
      ]}
    />
  );
  if (!hasScope(session, "sessions:read")) {
    return (
      <div className="ev">
        {ask}
        <AccessDeniedState area="Leagues" />
      </div>
    );
  }
  const canWrite = hasScope(session, "sessions:write");
  const seasons = await loadSeasons();
  const create = canWrite ? (
    <Button
      href={hqHref("leagueCreate")}
      icon={<Icon name="plus" size="control" />}
      variant="primary"
    >
      Create season
    </Button>
  ) : undefined;
  return (
    <div className="ev lg">
      {ask}
      <PageHeader
        actions={create}
        back={{ href: hqHref("events"), label: "Events" }}
        description="Seasons of weekly play: registration, the schedule, results, standings and playoffs."
        title="Leagues"
      />
      {seasons.state === "denied" ? (
        <AccessDeniedState area="Leagues" />
      ) : seasons.state === "error" || seasons.state === "not-found" ? (
        <ErrorState
          message="Your league seasons didn't load. Nothing was changed."
          reference={seasons.state === "error" ? seasons.reference : undefined}
          title="Leagues are unavailable"
        />
      ) : seasons.data.length === 0 ? (
        <EmptyState
          actions={create}
          description="A Tuesday-night coed league, junior doubles or a ladder: set the weeks, nights and courts, open registration, and Duna builds the schedule."
          icon="league"
          title="No league seasons yet"
        />
      ) : (
        <PageSection flush id="seasons" title="Seasons">
          <ul aria-label="League seasons" className="lg-rows">
            {seasons.data.map((season) => {
              const status = statusCopy[season.status];
              const teams = season.divisions.reduce(
                (sum, division) => sum + division.teams,
                0,
              );
              return (
                <li className="lg-row" key={season.id}>
                  <div className="lg-row__main">
                    <Link
                      className="lg-row__name"
                      href={hqHref("league", { seasonId: season.id })}
                    >
                      {season.name}
                    </Link>
                    <span className="ev-quiet">
                      {[
                        nightsLine(season.nights),
                        `${season.weeks} weeks`,
                        `${teams} ${teams === 1 ? "team" : "teams"}`,
                        priceLine(season),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </div>
                  <Chip tone={status.tone}>{statusLine(season)}</Chip>
                </li>
              );
            })}
          </ul>
        </PageSection>
      )}
    </div>
  );
}
