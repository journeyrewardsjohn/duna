import "@/components/player/player.css";

import { Button, Field, Input } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { PartnerBoard } from "@/components/player/partners/partner-board";
import { ReadFailed } from "@/components/player/states";
import { getServerCaller } from "@/lib/api";
import { settleServerRead } from "@/lib/server-read";

export const metadata: Metadata = {
  title: "Partner board",
  description:
    "Players across Duna looking for a tournament partner, with each division's rules and the Duna Rating range they want.",
};

type Props = {
  readonly searchParams: Promise<{
    q?: string;
    event?: string;
    fits?: string;
  }>;
};

function boardHref(input: {
  readonly q?: string;
  readonly event?: string;
  readonly fits?: boolean;
}) {
  const query = new URLSearchParams();
  if (input.q) query.set("q", input.q);
  if (input.event) query.set("event", input.event);
  if (input.fits) query.set("fits", "1");
  const text = query.toString();
  return text ? `/app/partners?${text}` : "/app/partners";
}

/**
 * The partner board (`/app/partners`): every open "looking for a partner"
 * post on Duna, soonest event first, or one event's (`?event=<slug>`), with
 * your own posts first. `?fits=1` keeps only the posts you can join. An
 * event's board lists its team divisions so you can post for one. A search
 * in the address (`?q=`) is answered on the server, so it works without
 * script.
 */
export default async function PartnerBoardPage({ searchParams }: Props) {
  const query = await searchParams;
  const q = (query.q ?? "").trim().slice(0, 80);
  const fitsMe = query.fits === "1";
  const loaded = await settleServerRead(async () => {
    const caller = await getServerCaller();
    const event = query.event
      ? await caller.public
          .eventBySlug({ slug: query.event })
          .catch(() => undefined)
      : undefined;
    const sessionId =
      event && /^[0-9a-f-]{36}$/i.test(event.id) ? event.id : undefined;
    const [posts, mine] = await Promise.all([
      caller.player.partnerBoard({
        ...(q ? { query: q } : {}),
        ...(sessionId ? { sessionId } : {}),
        fitsMe,
        limit: 48,
      }),
      caller.player.partnerBoard({ mine: true, limit: 20 }),
    ]);
    return { event, posts, mine };
  }, "web.partner_board.read_failed");

  const head = (
    <header className="pp-head">
      <div className="pp-head__text">
        <h1 className="td-display pp-title">
          {loaded.ok && loaded.value.event
            ? `Find a partner for ${loaded.value.event.title}`
            : "Find a tournament partner"}
        </h1>
        <p className="td-lead">
          Players across Duna who need a partner. Each post shows the division’s
          rules and the Duna Rating range they want. Team up the way you join an
          open match.
        </p>
      </div>
    </header>
  );
  if (!loaded.ok) {
    return (
      <div className="pp">
        {head}
        <ReadFailed
          busy={loaded.busy}
          reference={loaded.reference}
          what="The partner board"
        />
      </div>
    );
  }
  const { event, posts, mine } = loaded.value;
  const others = posts.filter((post) => !post.own);
  // Team divisions an adult can enter: juniors find partners through their
  // club, not on the public board.
  const teamDivisions = (event?.divisions ?? []).filter(
    (division) =>
      (division.teamSize ?? 2) >= 2 &&
      (division.ageMaximum === undefined || division.ageMaximum >= 18),
  );
  return (
    <div className="pp">
      {head}
      {event && teamDivisions.length > 0 ? (
        <section aria-labelledby="pp-post" className="pp-step">
          <h2 className="pp-h2" id="pp-post">
            Need a partner yourself?
          </h2>
          <p className="td-meta">
            Post for a division. If you’ve registered, a player who fits can
            take the open place on your team straight away.
          </p>
          <div className="pp-row-actions">
            {teamDivisions.map((division) => (
              <Button
                href={`/app/partners/new?event=${encodeURIComponent(event.slug)}&division=${division.id}`}
                key={division.id}
                size="sm"
                variant="secondary"
              >
                {division.name}
              </Button>
            ))}
          </div>
        </section>
      ) : null}
      {mine.length > 0 ? (
        <section aria-labelledby="pp-mine" className="pp-step">
          <h2 className="pp-h2" id="pp-mine">
            Your posts
          </h2>
          <PartnerBoard emptyHint="You have no posts up." posts={mine} />
        </section>
      ) : null}
      <section aria-labelledby="pp-looking" className="pp-step">
        <h2 className="pp-h2" id="pp-looking">
          Looking for a partner
        </h2>
        <form action="/app/partners" className="pp-fieldrow" method="get">
          {query.event ? (
            <input name="event" type="hidden" value={query.event} />
          ) : null}
          {fitsMe ? <input name="fits" type="hidden" value="1" /> : null}
          <Field label="Event, division, place or player">
            <Input defaultValue={q} maxLength={80} name="q" type="search" />
          </Field>
          <div className="pp-row-actions pp-row-actions--end">
            <Button type="submit" variant="secondary">
              Search
            </Button>
          </div>
        </form>
        <div className="pp-row-actions">
          <Button
            aria-current={!fitsMe ? "true" : undefined}
            href={boardHref({ q, event: query.event })}
            size="sm"
            variant={fitsMe ? "ghost" : "secondary"}
          >
            Everyone looking
          </Button>
          <Button
            aria-current={fitsMe ? "true" : undefined}
            href={boardHref({ q, event: query.event, fits: true })}
            size="sm"
            variant={fitsMe ? "secondary" : "ghost"}
          >
            Posts I can join
          </Button>
          {query.event ? (
            <Button href={boardHref({ q })} size="sm" variant="ghost">
              All events on Duna
            </Button>
          ) : null}
        </div>
        <PartnerBoard
          emptyHint={
            event
              ? "Nobody at this event has posted yet. Post for a division above and players across Duna can find you."
              : "Nobody has posted yet. When you register for a team division, you can post here and players across Duna can find you."
          }
          posts={others}
        />
      </section>
    </div>
  );
}
