import "@/components/player/player.css";
import "@/components/player/teams/teams.css";

import { sessionsFor } from "@duna/core";
import { Button, EmptyState } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { ReadFailed } from "@/components/player/states";
import { loadTeam } from "@/components/player/teams/teams-data";
import { replayHref, TEAMS_PATH } from "@/components/player/teams/teams-model";
import { TeamView } from "@/components/player/teams/team-view";

export const metadata: Metadata = { title: "Your team" };

const UUID = /^[0-9a-f-]{36}$/i;

/**
 * A team page (`/app/teams/[teamId]`): `?for=` names the junior it is
 * about when a guardian opens it (the API checks they may).
 */
export default async function TeamPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly teamId: string }>;
  readonly searchParams: Promise<
    Readonly<Record<string, string | string[] | undefined>>
  >;
}) {
  const [{ teamId }, query, list] = await Promise.all([
    params,
    searchParams,
    headers(),
  ]);
  const viewerTimeZone =
    list.get("x-vercel-ip-timezone") ?? "America/Los_Angeles";
  const forId =
    typeof query.for === "string" && UUID.test(query.for)
      ? query.for
      : undefined;
  const loaded = await loadTeam(teamId, forId);
  if (!loaded.ok) {
    return (
      <div className="pp">
        <h1 className="td-display pp-title">Your team</h1>
        <ReadFailed
          busy={loaded.busy}
          reference={loaded.reference}
          what="This team"
        />
      </div>
    );
  }
  const data = loaded.value;
  if (data.kind === "missing") {
    return (
      <div className="pp pp--narrow">
        <h1 className="td-display pp-title">Your team</h1>
        <section className="pp-state">
          <EmptyState
            actions={
              <Button href={TEAMS_PATH} variant="secondary">
                Back to tryouts and teams
              </Button>
            }
            description="A team page is shown to its players, their parents or guardians and its coaches. If you were moved to another team, it’s in your notices."
            icon="users"
            title="You’re not on this team"
          />
        </section>
      </div>
    );
  }
  const junior =
    data.personId && data.personId !== data.session.person?.id
      ? data.session.dependents.find(
          (dependent) => dependent.personId === data.personId,
        )
      : undefined;
  const whose = junior ? `${junior.firstName}’s team` : undefined;
  // Answered here as the person the page is about, never the whole family.
  const about = data.personId ?? data.session.person?.id;
  const replay = replayHref(data.team);
  return (
    <TeamView
      notices={data.notices}
      {...(data.coming.ok
        ? { coming: sessionsFor(data.coming.value, about) }
        : {})}
      team={data.team}
      viewerTimeZone={viewerTimeZone}
      {...(replay ? { replayHref: replay } : {})}
      {...(whose ? { whose } : {})}
    />
  );
}
