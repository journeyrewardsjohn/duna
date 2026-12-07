import { hqHref } from "@duna/core/hq-routes";
import { Chip, ErrorState } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AccessDeniedState } from "@/lib/access-state";
import { statusCopy, statusLine } from "@/components/leagues/league-model";
import { loadSeason } from "@/components/leagues/leagues-data";
import { SeasonView } from "@/components/leagues/season-view";
import { PageHeader } from "@/components/shell/page-header";
import { getHqSession, hasScope } from "@/components/shell/hq-session";

export const metadata: Metadata = { title: "League season" };

/** One season: its lifecycle, teams, schedule, results, standings and playoffs. */
export default async function LeagueSeasonPage({
  params,
}: {
  readonly params: Promise<{ seasonId: string }>;
}) {
  const { seasonId } = await params;
  const session = await getHqSession();
  if (session.access !== "operator") return null;
  if (!hasScope(session, "sessions:read"))
    return <AccessDeniedState area="Leagues" />;
  const loaded = await loadSeason(seasonId);
  if (loaded.state === "not-found") notFound();
  if (loaded.state === "denied") return <AccessDeniedState area="Leagues" />;
  if (loaded.state === "error") {
    return (
      <ErrorState
        message="This season didn't load. Nothing was changed."
        reference={loaded.reference}
        title="This season is unavailable"
      />
    );
  }
  const season = loaded.data;
  const status = statusCopy[season.status];
  return (
    <div className="ev lg">
      <PageHeader
        back={{ href: hqHref("leagues"), label: "Leagues" }}
        description={season.summary ?? undefined}
        meta={<Chip tone={status.tone}>{statusLine(season)}</Chip>}
        title={season.name}
      />
      <SeasonView
        canPayRefunds={hasScope(session, "payments:write")}
        canWrite={hasScope(session, "sessions:write")}
        season={season}
      />
    </div>
  );
}
