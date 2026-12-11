import "@/components/player/player.css";

import { Button, Field, Input } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { PartnerBoard } from "@/components/player/partners/partner-board";
import { PartnerRequests } from "@/components/player/partners/partner-requests";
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
    for?: string;
  }>;
};

function boardHref(input: {
  readonly q?: string;
  readonly event?: string;
  readonly fits?: boolean;
  readonly for?: string;
}) {
  const query = new URLSearchParams();
  if (input.q) query.set("q", input.q);
  if (input.event) query.set("event", input.event);
  if (input.fits) query.set("fits", "1");
  if (input.for) query.set("for", input.for);
  const text = query.toString();
  return text ? `/app/partners?${text}` : "/app/partners";
}

/**
 * The partner board (`/app/partners`): every open "looking for a partner"
 * post on Duna, soonest event first, or one event's (`?event=<slug>`), with
 * your own posts first. `?fits=1` keeps only the posts you can join. An
 * event's board lists its team divisions so you can post for one. A
 * verified guardian can look for one of their juniors (`?for=<id>`): fit,
 * posting and teaming up are then the junior's. Requests to team up (on
 * your posts, and yours) come first. A search in the address (`?q=`) is
 * answered on the server, so it works without script.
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
    const context = await caller.player.partnerBoardContext();
    const junior = context.juniors.find((item) => item.id === query.for);
    const [posts, mine] = await Promise.all([
      caller.player.partnerBoard({
        ...(q ? { query: q } : {}),
        ...(sessionId ? { sessionId } : {}),
        ...(junior ? { forPersonId: junior.id } : {}),
        fitsMe,
        limit: 48,
      }),
      caller.player.partnerBoard({ mine: true, limit: 20 }),
    ]);
    return { event, posts, mine, context, junior };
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
          open match, or ask when you’re outside the range. Juniors post and
          team up through a parent or guardian.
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
  const { event, posts, mine, context, junior } = loaded.value;
  const others = posts.filter((post) => !post.own);
  const forName = junior?.displayName.split(/\s+/)[0];
  const teamDivisions = (event?.divisions ?? []).filter(
    (division) => (division.teamSize ?? 2) >= 2,
  );
  const hasRequests =
    context.incoming.length > 0 || context.outgoing.length > 0;
  return (
    <div className="pp">
      {head}
      {context.juniors.length > 0 ? (
        <section aria-labelledby="pp-for" className="pp-step">
          <h2 className="pp-h2" id="pp-for">
            Looking for a partner for
          </h2>
          <div className="pp-row-actions">
            <Button
              aria-current={!junior ? "true" : undefined}
              href={boardHref({ q, event: query.event, fits: fitsMe })}
              size="sm"
              variant={junior ? "ghost" : "secondary"}
            >
              Me
            </Button>
            {context.juniors.map((item) => (
              <Button
                aria-current={junior?.id === item.id ? "true" : undefined}
                href={boardHref({
                  q,
                  event: query.event,
                  fits: fitsMe,
                  for: item.id,
                })}
                key={item.id}
                size="sm"
                variant={junior?.id === item.id ? "secondary" : "ghost"}
              >
                {item.displayName.split(/\s+/)[0]}
              </Button>
            ))}
          </div>
          {junior ? (
            <p className="td-meta">
              You’re acting as {forName}’s parent or guardian. Posts show
              whether {forName} fits, and teaming up with an adult is your
              approval.
            </p>
          ) : null}
        </section>
      ) : null}
      {context.viewerIsJunior ? (
        <p className="td-meta">
          Juniors post and team up through a parent or guardian’s Duna account.
          You can look at the board here.
        </p>
      ) : null}
      {hasRequests ? (
        <section aria-labelledby="pp-requests" className="pp-step">
          <h2 className="pp-h2" id="pp-requests">
            Requests to team up
          </h2>
          <PartnerRequests
            incoming={context.incoming}
            outgoing={context.outgoing}
          />
        </section>
      ) : null}
      {event && teamDivisions.length > 0 && !context.viewerIsJunior ? (
        <section aria-labelledby="pp-post" className="pp-step">
          <h2 className="pp-h2" id="pp-post">
            {forName
              ? `Need a partner for ${forName}?`
              : "Need a partner yourself?"}
          </h2>
          <p className="td-meta">
            Post for a division. If {forName ? `${forName} has` : "you’ve"}{" "}
            registered, a player who fits can take the open place on the team
            straight away.
          </p>
          <div className="pp-row-actions">
            {teamDivisions.map((division) => (
              <Button
                href={`/app/partners/new?event=${encodeURIComponent(event.slug)}&division=${division.id}${junior ? `&for=${junior.id}` : ""}`}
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
            {context.juniors.length > 0
              ? "Your posts and your juniors’"
              : "Your posts"}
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
          {junior ? <input name="for" type="hidden" value={junior.id} /> : null}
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
            href={boardHref({ q, event: query.event, for: junior?.id })}
            size="sm"
            variant={fitsMe ? "ghost" : "secondary"}
          >
            Everyone looking
          </Button>
          <Button
            aria-current={fitsMe ? "true" : undefined}
            href={boardHref({
              q,
              event: query.event,
              fits: true,
              for: junior?.id,
            })}
            size="sm"
            variant={fitsMe ? "secondary" : "ghost"}
          >
            {forName ? `Posts ${forName} can join` : "Posts I can join"}
          </Button>
          {query.event ? (
            <Button
              href={boardHref({ q, for: junior?.id })}
              size="sm"
              variant="ghost"
            >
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
          forName={forName}
          forPersonId={junior?.id}
          posts={others}
          viewerIsJunior={context.viewerIsJunior}
        />
      </section>
    </div>
  );
}
