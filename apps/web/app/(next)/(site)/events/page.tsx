import "../pages.css";

import type { EventSummary } from "@duna/api";
import { log } from "@duna/observability";
import { SectionHeadline, Surface } from "@duna/ui/tideline";
import type { Metadata } from "next";
import {
  type RailSession,
  SessionCard,
} from "@/components/site/home/home-sections";
import { ArrowLink, LinkButton } from "@/components/site/link-button";
import { clubSignupHref, siteLinks } from "@/components/site/links";
import { siteOgImage } from "@/components/site/og";
import { PageHero } from "@/components/site/page-parts";
import { SiteFab } from "@/components/site/site-fab";
import { absolutePublicUrl, serializeJsonLd } from "@/lib/pro-seo";
import { createPublicCaller } from "@/lib/public-api";

/** Rebuilt every five minutes, so the list stays current while the page is static. */
export const revalidate = 300;

const title = "Volleyball events";
const description =
  "Tournaments, leagues, clinics and open play listed on Duna, soonest first. On event day a tournament's page goes live with scores, courts and brackets.";
const ogImage = siteOgImage({
  title: "Events on Duna",
  eyebrow: "Events",
  concept: "score",
});

export const metadata: Metadata = {
  title,
  description,
  alternates: {
    canonical: "/events",
    types: { "text/markdown": "/events.md" },
  },
  openGraph: {
    title: `${title} · Duna`,
    description,
    url: "/events",
    siteName: "Duna",
    type: "website",
    images: [{ url: ogImage, width: 1200, height: 630, alt: title }],
  },
  twitter: {
    card: "summary_large_image",
    title: `${title} · Duna`,
    description,
    images: [ogImage],
  },
};

type Loaded =
  | { readonly status: "ok"; readonly events: readonly EventSummary[] }
  | { readonly status: "unavailable" };

async function loadEvents(): Promise<Loaded> {
  try {
    const events = await createPublicCaller().public.events();
    return { status: "ok", events };
  } catch (error) {
    log.warn("site.events.unavailable", {
      error: error instanceof Error ? error.name : "unknown",
    });
    return { status: "unavailable" };
  }
}

/** Public events that are live now or still to come, live first, then soonest. */
function upcomingEvents(
  events: readonly EventSummary[],
  now: Date = new Date(),
): EventSummary[] {
  return events
    .filter(
      (event) =>
        event.visibility !== "unlisted" &&
        event.lifecycleStatus !== "cancelled" &&
        event.lifecycleStatus !== "completed" &&
        (event.live === true || Date.parse(event.endsAt) >= now.getTime()),
    )
    .sort(
      (left, right) =>
        Number(right.live === true) - Number(left.live === true) ||
        Date.parse(left.startsAt) - Date.parse(right.startsAt),
    );
}

function card(event: EventSummary): RailSession {
  const cover =
    event.media?.find((media) => media.kind === "image")?.url ?? event.imageUrl;
  return {
    id: event.id,
    title: event.title,
    place: event.location?.venueName ?? event.venueName,
    href: `/events/${event.slug}`,
    startsAt: event.startsAt,
    kind: event.kind,
    imageUrl: cover,
    live: event.live,
    spotsRemaining: event.spotsRemaining,
    price: event.price,
  };
}

function structuredData(events: readonly EventSummary[]) {
  const page = absolutePublicUrl("/events");
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": `${page}#page`,
        url: page,
        name: "Volleyball events on Duna",
        description,
        isPartOf: { "@id": `${absolutePublicUrl("/")}#website` },
        mainEntity: { "@id": `${page}#list` },
      },
      {
        "@type": "ItemList",
        "@id": `${page}#list`,
        numberOfItems: events.length,
        itemListElement: events.map((event, index) => ({
          "@type": "ListItem",
          position: index + 1,
          url: absolutePublicUrl(`/events/${event.slug}`),
          name: event.title,
        })),
      },
    ],
  };
}

/**
 * Events (`/events`): every public event listed on Duna that is live or still
 * to come, as the site's photo cards, live first. With none listed (or the
 * list unavailable) the page says so on one quiet panel and offers the ways
 * on: find a game, the Pro Tour, or list an event of your own. Each card
 * opens the event's own page (`/events/[slug]`).
 */
export default async function EventsPage() {
  const loaded = await loadEvents();
  const events = loaded.status === "ok" ? upcomingEvents(loaded.events) : [];
  return (
    <main className="site-page-main" id="main" tabIndex={-1}>
      <script
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(structuredData(events)),
        }}
        type="application/ld+json"
      />
      <PageHero
        id="events-title"
        lead="Tournaments, leagues, clinics and open play listed on Duna, soonest first. On event day a tournament’s page goes live with scores, courts and brackets."
        title="Events on the sand."
      />
      <section aria-label="Upcoming events" className="site-wrap site-sec">
        {events.length > 0 ? (
          <ul className="site-cardgrid">
            {events.map((event) => (
              <li key={event.id}>
                <SessionCard session={card(event)} />
              </li>
            ))}
          </ul>
        ) : (
          <Surface className="site-nothing" variant="first-light">
            <SectionHeadline level={2}>
              {loaded.status === "ok"
                ? "No events are listed yet."
                : "The events list didn’t load."}
            </SectionHeadline>
            <p>
              {loaded.status === "ok"
                ? "When a club or organiser publishes a tournament, league or clinic, it appears here. Open games and court time are on Find a game."
                : "Something went wrong on our side, not yours. Reload the page in a moment. Open games and court time are on Find a game."}
            </p>
            <div className="site-actions">
              <LinkButton
                className="site-wide-only"
                href={siteLinks.findGame}
                variant="primary"
              >
                Find a game
              </LinkButton>
              <LinkButton href={siteLinks.proTour} variant="secondary">
                Follow the Pro Tour
              </LinkButton>
              <ArrowLink href={clubSignupHref("coach", "month", "events")}>
                Running an event? List it on Duna
              </ArrowLink>
            </div>
          </Surface>
        )}
      </section>
      <SiteFab href={siteLinks.findGame} icon="search" label="Find a game" />
    </main>
  );
}
