import "@/components/live/live.css";
import type { Metadata } from "next";
import {
  eventSectionMetadata,
  loadEventFrame,
} from "@/components/live/event-frame";
import { EventSubPage } from "@/components/live/event-sub-page";
import type { LivePlayerHit } from "@/components/live/live-model";
import { PlayerSearch } from "@/components/live/player-search";
import { getServerCaller } from "@/lib/api";

type Props = {
  readonly params: Promise<{ slug: string }>;
  readonly searchParams: Promise<{ q?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return eventSectionMetadata(
    slug,
    "players",
    (event) =>
      `Find a player or a team at ${event.title}: their court, whether they are playing now and what comes next.`,
  );
}

/**
 * Find a player (`/events/[slug]/players`). A search in the address (`?q=`)
 * is answered on the server, so the page works without script; with script
 * the field searches as you type.
 */
export default async function EventPlayersPage({
  params,
  searchParams,
}: Props) {
  const [{ slug }, { q }] = await Promise.all([params, searchParams]);
  const frame = await loadEventFrame(slug);
  const query = (q ?? "").trim().slice(0, 60);
  let results: readonly LivePlayerHit[] = [];
  if (query.length >= 2 && frame.live.status === "ok") {
    const caller = await getServerCaller();
    results = await caller.public.live
      .eventPlayers({ slug, query })
      .then((answer) => answer.results)
      .catch(() => []);
  }
  return (
    <EventSubPage
      frame={frame}
      lead="Search a first name, a last name or a team. Each result shows where they are right now."
      section="players"
      title="Find a player"
    >
      {(snapshot) => (
        <>
          <PlayerSearch
            initialQuery={query}
            initialResults={results}
            slug={slug}
            timeZone={snapshot.event.timezone}
          />
          <noscript>
            <form
              action={`/events/${slug}/players`}
              className="live-search-plain"
              method="get"
            >
              <label htmlFor="live-q">Search without scripts</label>
              <input
                defaultValue={query}
                id="live-q"
                maxLength={60}
                minLength={2}
                name="q"
                type="search"
              />
              <button type="submit">Search</button>
            </form>
            {query.length >= 2 && results.length === 0 ? (
              <p className="live-lead">
                Nobody in this event matches “{query}”.
              </p>
            ) : null}
          </noscript>
          <p className="live-meta">
            Juniors show by first name and last initial, with no photo. A player
            can hide from this search in Duna; their matches still show under
            the team name.
          </p>
        </>
      )}
    </EventSubPage>
  );
}
