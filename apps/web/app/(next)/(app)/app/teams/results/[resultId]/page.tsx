import "@/components/player/player.css";
import "@/components/player/teams/teams.css";

import { Button, EmptyState } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { ReadFailed } from "@/components/player/states";
import { ResultView } from "@/components/player/teams/result-view";
import { loadResult } from "@/components/player/teams/teams-data";
import { TEAMS_PATH } from "@/components/player/teams/teams-model";

export const metadata: Metadata = {
  // Neutral, like the notice: a tab title never gives the result away.
  title: "Tryout results",
};

/**
 * One tryout result (`/app/teams/results/[resultId]`), the address the
 * notice and the push (`duna://teams/results/<id>`) open. `?replay=1` (from
 * the team page) plays the reveal again.
 */
export default async function ResultPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly resultId: string }>;
  readonly searchParams: Promise<
    Readonly<Record<string, string | string[] | undefined>>
  >;
}) {
  const [{ resultId }, query, list] = await Promise.all([
    params,
    searchParams,
    headers(),
  ]);
  const viewerTimeZone =
    list.get("x-vercel-ip-timezone") ?? "America/Los_Angeles";
  const loaded = await loadResult(resultId, query.replay === "1");
  if (!loaded.ok) {
    return (
      <div className="pp pp--narrow">
        <h1 className="td-display pp-title">Tryout results</h1>
        <ReadFailed
          busy={loaded.busy}
          reference={loaded.reference}
          what="Your result"
        />
      </div>
    );
  }
  const data = loaded.value;
  if (data.kind === "missing") {
    return (
      <div className="pp pp--narrow">
        <h1 className="td-display pp-title">Tryout results</h1>
        <section className="pp-state">
          <EmptyState
            actions={
              <Button href={TEAMS_PATH} variant="secondary">
                Back to tryouts and teams
              </Button>
            }
            description={
              data.session.actingFor
                ? `This result isn’t ${data.session.actingFor.firstName}’s, or the club has withdrawn it. Results are shown only to the player and their parent or guardian.`
                : "This result isn’t yours, or the club has withdrawn it. Results are shown only to the player and their parent or guardian."
            }
            icon="eye"
            title="There’s no result here for you"
          />
        </section>
      </div>
    );
  }
  return (
    <div className="pp pp--narrow tm-result-page">
      <ResultView
        card={data.card}
        {...(data.kind === "open" ? { initialReveal: data.reveal } : {})}
        viewerIsJunior={data.session.junior}
        viewerTimeZone={viewerTimeZone}
      />
    </div>
  );
}
