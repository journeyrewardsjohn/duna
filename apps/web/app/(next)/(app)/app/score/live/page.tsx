import "@/components/player/player.css";
import "@/components/live/live.css";
import "@/components/live/score-sheet.css";
import "@/components/live/casual.css";

import { Button, EmptyState } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAppSession } from "@/components/app-shell/session";
import { CasualScore } from "@/components/live/casual-score";
import { CasualStart } from "@/components/live/casual-start";
import { NotForThisAccount, ReadFailed } from "@/components/player/states";
import { getServerCaller } from "@/lib/api";
import { settleServerRead } from "@/lib/server-read";

export const metadata: Metadata = { title: "Keep score live" };

/**
 * Point-by-point scoring of a match outside an event (`/app/score/live`).
 * `?match=` opens that match's score sheet (an event's match goes to Duna
 * Live's sheet instead); without it, the set-up. `?watch=` (sets from the
 * watch) belongs to adding a finished result and is sent there.
 */
export default async function LiveScorePage({
  searchParams,
}: {
  readonly searchParams: Promise<{ match?: string; watch?: string }>;
}) {
  const query = await searchParams;
  if (!query.match && query.watch) {
    redirect(`/app/score?watch=${encodeURIComponent(query.watch)}`);
  }
  const matchId = query.match;
  const session = await getAppSession();
  const caller = await getServerCaller();
  if (matchId) {
    const place = await caller.public.live
      .matchEvent({ matchId })
      .catch(() => undefined);
    if (place) redirect(`/app/events/${place.slug}/score/${matchId}`);
  }
  if (session.ageBand === "under-13" || session.actingFor) {
    return (
      <div className="pp pp--narrow">
        <h1 className="td-display pp-title">Keep score live</h1>
        <NotForThisAccount
          area={
            session.actingFor
              ? `Keeping score for ${session.actingFor.firstName}`
              : "Keeping score live"
          }
          grantedBy={
            session.actingFor
              ? "your own account: switch back to it first"
              : "a parent or guardian"
          }
        />
      </div>
    );
  }
  const loaded = await settleServerRead(
    () =>
      Promise.all([
        caller.player.dashboard(),
        caller.public.players({ limit: 50 }),
        caller.public.venues(),
        matchId
          ? caller.player.matchScoringState({ matchId }).catch(() => undefined)
          : Promise.resolve(undefined),
      ]),
    "web.score.live_read_failed",
  );
  if (!loaded.ok) {
    return (
      <div className="pp pp--narrow">
        <h1 className="td-display pp-title">Keep score live</h1>
        <ReadFailed
          busy={loaded.busy}
          reference={loaded.reference}
          what="The score sheet"
        />
      </div>
    );
  }
  const [dashboard, publicPlayers, venues, initialMatch] = loaded.value;
  if (matchId && !initialMatch) {
    return (
      <div className="pp pp--narrow">
        <h1 className="td-display pp-title">Keep score live</h1>
        <EmptyState
          actions={
            <>
              <Button href="/app/score/live" variant="primary">
                Start a new match
              </Button>
              <Button href="/app/matches" variant="secondary">
                Your results
              </Button>
            </>
          }
          description="It may have been removed, or it is being scored from another account. Only the person who started a match keeps its score."
          icon="score"
          title="We couldn’t open this match"
        />
      </div>
    );
  }
  if (initialMatch) {
    return (
      <div className="pp live-app">
        <CasualScore initialMatch={initialMatch} />
      </div>
    );
  }
  const players = [
    dashboard.player,
    ...publicPlayers.filter((player) => player.id !== dashboard.player.id),
  ];
  return (
    <div className="pp pp--narrow">
      <header className="pp-head">
        <div className="pp-head__text">
          <h1 className="td-display pp-title">Keep score live</h1>
          <p className="td-lead">
            Set the match, then call each point from your phone. Scores save to
            this device if the connection drops.
          </p>
        </div>
      </header>
      <CasualStart
        currentPlayer={dashboard.player}
        players={players}
        venues={venues}
      />
    </div>
  );
}
