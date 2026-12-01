import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TournamentPredictionMarkets } from "@/components/prediction-market";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { getServerCaller } from "@/lib/api";

/**
 * A club tournament's predictions, unchanged from the old desk page and
 * still on the legacy sheets until predictions are rebuilt. The bracket,
 * pools and results it used to share a page with are the event's live pages
 * (`/events/[slug]/bracket` and its neighbours, SITE-LIVE). Not indexed;
 * canonical to the event page.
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
  return (
    <main className="event-public" data-zone="athletic">
      <SiteHeader />
      <section className="event-public__layout">
        <div className="event-public__content">
          <Link href={`/events/${event.slug}`}>Back to {event.title}</Link>
          <h1>{event.title}: predictions</h1>
          {predictions && predictions.markets.length > 0 ? (
            <div id="predictions">
              <TournamentPredictionMarkets
                entries={predictions.entries}
                eventSlug={event.slug}
                markets={predictions.markets}
                returnTo={`/events/${event.slug}/predictions`}
                targetKind="event-team"
                wallet={wallet}
              />
            </div>
          ) : (
            <p>This event has no predictions open.</p>
          )}
        </div>
      </section>
      <SiteFooter />
    </main>
  );
}
