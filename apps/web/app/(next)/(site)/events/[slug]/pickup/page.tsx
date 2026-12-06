import "@/components/public/public.css";
import "@/components/pro/pro.css";

import { Icon, SectionHeadline } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { matchSessionId } from "@/components/player/demo";
import { MatchPanel } from "@/components/player/shared/match-panel";
import { PickupActions } from "@/components/pro/pickup-actions";
import Link from "@/components/site/site-link";
import { getServerCaller } from "@/lib/api";

/**
 * Joining or hosting a pickup game: ask to join, the host's requests,
 * invites, attendance, edit and cancel. The game's public face is
 * `/events/[slug]`, whose action leads here. Not indexed.
 */
export async function generateMetadata({
  params,
}: {
  readonly params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: "Join or manage this game",
    alternates: { canonical: `/events/${slug}` },
    robots: { index: false, follow: false },
  };
}

export default async function PickupParticipationPage({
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
  if (event.kind !== "pickup") redirect(`/events/${slug}`);
  const management = await caller.player
    .pickupManagement({ pickupSessionId: event.id })
    .catch(() => undefined);
  // The court's state and requests to join, for a signed-in person.
  const matchId = matchSessionId(event.id);
  const matchStatus = matchId
    ? await caller.player.sharedBookings
        .match({ pickupSessionId: matchId })
        .catch(() => undefined)
    : undefined;
  const phase = event.live
    ? "live"
    : event.lifecycleStatus === "completed"
      ? "completed"
      : event.lifecycleStatus === "cancelled"
        ? "cancelled"
        : "upcoming";
  return (
    <main
      className="pub-page pro-page"
      data-zone={phase === "live" ? "live" : "athletic"}
      id="main"
      tabIndex={-1}
    >
      <section
        aria-labelledby="pickup-title"
        className="site-wrap pub-hero pro-pickup-hero"
      >
        <div className="pub-hero__copy td-rise">
          <SectionHeadline id="pickup-title" level={1}>
            {event.title}
          </SectionHeadline>
          <div className="site-actions">
            <Link className="site-link" href={`/events/${event.slug}`}>
              <Icon name="chevron-left" size="inline" />
              <span>Back to the game</span>
            </Link>
          </div>
        </div>
        <div className="pro-pickup-hero__panel td-rise">
          {matchStatus ? <MatchPanel status={matchStatus} /> : null}
          <PickupActions
            approvalRequired={event.approvalRequired ?? false}
            management={management}
            paidMatch={event.price.amountMinor > 0}
            phase={phase}
            pickupSessionId={event.id}
            slug={event.slug}
          />
        </div>
      </section>
    </main>
  );
}
