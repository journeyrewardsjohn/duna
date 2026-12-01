import "@/components/public/public.css";
import "@/components/pro/pro.css";

import { Icon, SectionHeadline, Surface } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TournamentMarkets } from "@/components/pro/tournament-markets";
import Link from "@/components/site/site-link";
import { getServerCaller } from "@/lib/api";

/**
 * A club tournament's predictions: every team's contract with free play
 * credits, the chosen market and its ticket. The bracket, pools and results
 * are the event's live pages (`/events/[slug]/bracket` and its neighbours).
 * Not indexed; canonical to the event page.
 */
export async function generateMetadata({
  params,
}: {
  readonly params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: "Predictions",
    alternates: { canonical: `/events/${slug}` },
    robots: { index: false, follow: true },
  };
}

export default async function EventPredictionsPage({
  params,
}: {
  readonly params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const caller = await getServerCaller();
  const event = await caller.public
    .eventBySlug({ slug })
    .catch(() => undefined);
  if (!event) notFound();
  const [predictions, wallet] = await Promise.all([
    caller.public
      .eventPredictionMarkets({ eventSlug: slug })
      .catch(() => undefined),
    caller.player.predictionWallet().catch(() => undefined),
  ]);
  const open = predictions && predictions.markets.length > 0;
  return (
    <main
      className="pub-page pro-page"
      data-zone="athletic"
      id="main"
      tabIndex={-1}
    >
      <section
        aria-labelledby="predictions-title"
        className="site-wrap pub-hero"
      >
        <div className="pub-hero__copy td-rise">
          <SectionHeadline id="predictions-title" level={1}>
            {`${event.title}: predictions`}
          </SectionHeadline>
          <p className="site-lead">
            Who wins it, as Duna members predict with free play credits. Credits
            have no cash value and cannot be bought or redeemed.
          </p>
          <div className="site-actions">
            <Link className="site-link" href={`/events/${event.slug}`}>
              <Icon name="chevron-left" size="inline" />
              <span>Back to {event.title}</span>
            </Link>
          </div>
        </div>
      </section>
      <section
        aria-label="Prediction markets"
        className="site-wrap pub-sec"
        id="predictions"
      >
        {open ? (
          <TournamentMarkets
            entries={predictions.entries}
            eventSlug={event.slug}
            markets={predictions.markets}
            returnTo={`/events/${event.slug}/predictions`}
            targetKind="event-team"
            wallet={wallet}
          />
        ) : (
          <Surface className="pub-empty" radius="panel" variant="first-light">
            <p>
              <strong>This event has no predictions open.</strong>
            </p>
            <Link className="site-link" href={`/events/${event.slug}`}>
              <span>See the event</span>
              <Icon name="chevron-right" size="inline" />
            </Link>
          </Surface>
        )}
      </section>
    </main>
  );
}
