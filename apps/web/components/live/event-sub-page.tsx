import "server-only";

import { Icon } from "@duna/ui/icons";
import { EmptyState, ErrorState, SectionHeadline } from "@duna/ui/tideline";
import type { ReactNode } from "react";
import { eventWhen } from "@/components/event/event-model";
import Link from "@/components/site/site-link";
import { LaterEventFloatingAction as EventFloatingAction } from "./deferred";
import {
  EventSectionIndex,
  EventStateChip,
  type EventFrameData,
  type EventSection,
} from "./event-frame";
import type { LiveSnapshot } from "./live-model";
import { LiveProvider } from "./live-provider";
import { EventSyncNote } from "./live-views";

// Kept apart from `event-frame.tsx`: the event overview imports the frame's
// index and chip, and must not bring this page's states and live views into
// its first-view script.

/**
 * A live sub-page of an event (schedule, pools, bracket, courts, players):
 * the event's name and state, the section index, then the section on a white
 * page. The snapshot the server read is rendered whole, so the page is
 * complete without script; the provider keeps it current after that.
 */
export function EventSubPage({
  frame,
  section,
  title,
  lead,
  children,
}: {
  readonly frame: EventFrameData;
  readonly section: EventSection;
  /** The section's own heading ("Bracket"). */
  readonly title: string;
  readonly lead?: string;
  /** Rendered inside the live provider; absent when there is no snapshot. */
  readonly children: (snapshot: LiveSnapshot) => ReactNode;
}) {
  const { event, phase, live, viewer } = frame;
  const snapshot = live.status === "ok" ? live.value.snapshot : undefined;
  const over =
    snapshot?.event.phase === "finished" ||
    snapshot?.event.phase === "confirmed";
  const inPlay = phase === "live" && !over;
  return (
    <main
      className="live-page"
      data-phase={phase}
      data-zone={inPlay ? "live" : "editorial"}
      id="main"
      tabIndex={-1}
    >
      <header className="site-wrap live-head">
        <EventStateChip livePhase={snapshot?.event.phase} phase={phase} />
        <SectionHeadline className="live-head__title" level={1}>
          {event.title}
        </SectionHeadline>
        <p className="live-head__meta">
          {eventWhen(event).day}, {event.location?.venueName ?? event.venueName}
        </p>
      </header>
      <EventSectionIndex active={section} event={event} snapshot={snapshot} />
      <section
        aria-labelledby="live-section-title"
        className="site-wrap live-section"
      >
        <h2 className="live-h2" id="live-section-title">
          {title}
        </h2>
        {lead ? <p className="live-lead">{lead}</p> : null}
        {live.status === "ok" ? (
          <LiveProvider
            initial={live.value.snapshot}
            live={inPlay}
            slug={event.slug}
            version={live.value.version}
            viewer={{
              signedIn: viewer.signedIn,
              ownTeamIds: viewer.ownTeamIds,
              followedTeamIds: viewer.followedTeamIds,
            }}
          >
            <EventSyncNote />
            {children(live.value.snapshot)}
          </LiveProvider>
        ) : live.status === "missing" ? (
          <EmptyState
            actions={
              <Link href={`/events/${event.slug}`}>
                Back to {event.title}
                <Icon name="chevron-right" size="inline" />
              </Link>
            }
            description="Pools, the bracket, courts and match times appear here when the organiser publishes the draw."
            title="The draw isn't published yet"
          />
        ) : (
          <ErrorState
            message="Something went wrong on our side, not yours. Reload the page. If it keeps happening, send Duna support the reference below."
            reference={live.reference}
            title="The live schedule didn't load"
          />
        )}
      </section>
      <EventFloatingAction
        entrant={viewer.entrant}
        event={{ slug: event.slug, title: event.title }}
        phase={over && phase === "live" ? "final" : phase}
        section={section}
      />
    </main>
  );
}
