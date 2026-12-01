import "@/components/player/player.css";
import "@/components/live/live.css";

import { EmptyState } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { getAppSession } from "@/components/app-shell/session";
import { AppLink } from "@/components/app-shell/navigation";
import { load } from "@/components/club/load";
import { directionsHref, eventPhase } from "@/components/event/event-model";
import { MyDay } from "@/components/live/day-views";
import { loadPublicEvent } from "@/components/live/event-frame";
import { loadSnapshot } from "@/components/live/live-data";
import { ReadFailed } from "@/components/player/states";
import { getServerCaller } from "@/lib/api";

export const metadata: Metadata = { title: "My day" };

/**
 * My day at an event (`/app/events/[slug]`, where the court notices link):
 * the court as the answer, the courts with mine lit, the day in order, what
 * each result leads to and my pool. For the signed-in person, or the junior
 * a guardian is acting for (`player.live.eventDay` refuses anyone else).
 */
export default async function MyDayPage({
  params,
}: {
  readonly params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [session, snapshot, event] = await Promise.all([
    getAppSession(),
    loadSnapshot(slug),
    loadPublicEvent(slug),
  ]);
  const eventHref = `/events/${slug}`;
  if (snapshot.status === "error") {
    return (
      <div className="pp">
        <h1 className="td-display pp-title">My day</h1>
        <ReadFailed
          busy={false}
          reference={snapshot.reference}
          what="Your day"
        />
      </div>
    );
  }
  if (snapshot.status === "missing") {
    return (
      <div className="pp">
        <h1 className="td-display pp-title">My day</h1>
        <EmptyState
          actions={
            event.status === "ok" ? (
              <a href={eventHref}>Open the event page</a>
            ) : (
              <AppLink href="/app">Back to Home</AppLink>
            )
          }
          description="Your court and match times appear here when the organiser publishes the draw."
          title="The draw isn't published yet"
        />
      </div>
    );
  }
  const caller = await getServerCaller();
  const acting = session.actingFor;
  const day = await load(
    () =>
      caller.player.live.eventDay({
        sessionId: snapshot.value.snapshot.event.id,
        ...(acting ? { personId: acting.personId } : {}),
      }),
    "web.live.my_day",
    { slug },
  );
  if (day.status === "error") {
    return (
      <div className="pp">
        <h1 className="td-display pp-title">My day</h1>
        <ReadFailed busy={false} reference={day.reference} what="Your day" />
      </div>
    );
  }
  if (day.status === "missing" || day.value.entries.length === 0) {
    return (
      <div className="pp">
        <h1 className="td-display pp-title">My day</h1>
        <EmptyState
          actions={<a href={eventHref}>Open the event page</a>}
          description={
            acting
              ? `${acting.firstName} isn't entered in this event. The event page has the schedule, the bracket and a player search.`
              : "You're not entered in this event. The event page has the schedule, the bracket and a player search."
          }
          title="No matches for you here"
        />
      </div>
    );
  }
  const location = event.status === "ok" ? event.value.location : undefined;
  const directions =
    event.status === "ok" && location?.mode !== "online"
      ? directionsHref({
          name: location?.venueName ?? event.value.venueName,
          address: location?.address,
          latitude: location?.latitude,
          longitude: location?.longitude,
          googlePlaceId: location?.googlePlaceId,
        })
      : undefined;
  return (
    <div className="pp live-app">
      <MyDay
        directionsHref={directions}
        initial={{ day: day.value, snapshot: snapshot.value.snapshot }}
        live={event.status === "ok" && eventPhase(event.value) === "live"}
        slug={slug}
        version={snapshot.value.version}
        who={
          acting ? { kind: "junior", name: acting.firstName } : { kind: "you" }
        }
      />
    </div>
  );
}
