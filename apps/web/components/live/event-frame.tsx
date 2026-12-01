import "server-only";

import type { EventSummary } from "@duna/api";
import { Icon } from "@duna/ui/icons";
import {
  Chip,
  EmptyState,
  ErrorState,
  SectionHeadline,
  StatusChip,
} from "@duna/ui/tideline";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache, type ReactNode } from "react";
import { load, type Loaded } from "@/components/club/load";
import {
  eventPhase,
  eventWhen,
  PHASE_WORDS,
  type EventPhase,
} from "@/components/event/event-model";
import { siteOgImage } from "@/components/site/og";
import Link from "@/components/site/site-link";
import { getServerCaller } from "@/lib/api";
import { absolutePublicUrl } from "@/lib/pro-seo";
import { EventFloatingAction } from "./event-fab";
import { FINISHED_WORDS, type LivePhase } from "./event-extras-model";
import { loadLiveViewer, loadSnapshot, type LiveViewer } from "./live-data";
import type { LiveSnapshot } from "./live-model";
import { LiveProvider } from "./live-provider";
import { EventSyncNote } from "./live-views";

export type EventSection =
  | "overview"
  | "results"
  | "schedule"
  | "pools"
  | "bracket"
  | "courts"
  | "players";

export const loadPublicEvent = cache(
  async (slug: string): Promise<Loaded<EventSummary>> => {
    const caller = await getServerCaller();
    return load(() => caller.public.eventBySlug({ slug }), "web.event.load", {
      slug,
    });
  },
);

export interface EventFrameData {
  readonly event: EventSummary;
  readonly phase: EventPhase;
  readonly live: Loaded<{ snapshot: LiveSnapshot; version: string }>;
  readonly viewer: LiveViewer;
}

/** Everything a live sub-page needs: the event, its snapshot and who is looking. */
export async function loadEventFrame(slug: string): Promise<EventFrameData> {
  const [event, live] = await Promise.all([
    loadPublicEvent(slug),
    loadSnapshot(slug),
  ]);
  if (event.status === "missing") notFound();
  if (event.status !== "ok") throw new Error(`Event ${slug} did not load`);
  const viewer = await loadLiveViewer(
    live.status === "ok" ? live.value.snapshot.event.id : undefined,
  );
  return { event: event.value, phase: eventPhase(event.value), live, viewer };
}

/** The sections an event has, in the index's order. */
export function eventSections(
  event: EventSummary,
  snapshot: LiveSnapshot | undefined,
): readonly { key: EventSection | "tickets"; label: string; href: string }[] {
  const base = `/events/${event.slug}`;
  const hasPools = snapshot?.divisions.some(
    (division) => division.pools.length,
  );
  const hasBracket = snapshot?.divisions.some((division) =>
    division.matches.some((match) => match.bracket !== "pool"),
  );
  const tickets = (event.tickets ?? []).some(
    (ticket) => ticket.availableOnline,
  );
  // Once the club marks the event finished, its results lead the index.
  const over =
    snapshot?.event.phase === "finished" ||
    snapshot?.event.phase === "confirmed";
  return [
    { key: "overview", label: "Overview", href: base },
    ...(snapshot
      ? ([
          ...(over
            ? [
                {
                  key: "results" as const,
                  label:
                    snapshot.event.phase === "confirmed"
                      ? "Final results"
                      : "Results",
                  href: `${base}/results`,
                },
              ]
            : []),
          { key: "schedule", label: "Schedule", href: `${base}/schedule` },
          ...(hasPools
            ? [{ key: "pools" as const, label: "Pools", href: `${base}/pools` }]
            : []),
          ...(hasBracket
            ? [
                {
                  key: "bracket" as const,
                  label: "Bracket",
                  href: `${base}/bracket`,
                },
              ]
            : []),
          { key: "courts", label: "Courts", href: `${base}/courts` },
          { key: "players", label: "Players", href: `${base}/players` },
        ] as const)
      : []),
    ...(tickets
      ? [{ key: "tickets" as const, label: "Tickets", href: `${base}#tickets` }]
      : []),
  ];
}

/** The sticky section index: every section of the event has its own address. */
export function EventSectionIndex({
  event,
  snapshot,
  active,
}: {
  readonly event: EventSummary;
  readonly snapshot: LiveSnapshot | undefined;
  readonly active: EventSection;
}) {
  const sections = eventSections(event, snapshot);
  if (sections.length < 2) return null;
  return (
    <nav aria-label="Event sections" className="live-index">
      <ul className="live-index__list site-wrap">
        {sections.map((section) => (
          <li key={section.key}>
            <Link
              aria-current={section.key === active ? "page" : undefined}
              className="live-index__link"
              href={section.href}
              prefetch={false}
            >
              {section.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The division in the address (`?division=`), or the first one. */
export function chosenDivision(
  snapshot: LiveSnapshot,
  requested: string | undefined,
  want: "any" | "pools" | "bracket" = "any",
) {
  const suits = (division: LiveSnapshot["divisions"][number]) =>
    want === "pools"
      ? division.pools.length > 0
      : want === "bracket"
        ? division.matches.some((match) => match.bracket !== "pool")
        : true;
  return (
    snapshot.divisions.find((division) => division.id === requested) ??
    snapshot.divisions.find(suits) ??
    snapshot.divisions[0]
  );
}

/** One link per division; the current one is marked. Works without script. */
export function DivisionSwitcher({
  snapshot,
  activeId,
  href,
}: {
  readonly snapshot: LiveSnapshot;
  readonly activeId: string | undefined;
  /** The section's address; `?division=` is added. */
  readonly href: string;
}) {
  if (snapshot.divisions.length < 2) return null;
  return (
    <nav aria-label="Divisions" className="live-divisions">
      <ul>
        {snapshot.divisions.map((division) => (
          <li key={division.id}>
            <Link
              aria-current={division.id === activeId ? "true" : undefined}
              className="live-divisions__link"
              href={`${href}?division=${division.id}`}
              prefetch={false}
              scroll={false}
            >
              {division.name}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** "Live now" in Solar only while the event is in play; the phase in words otherwise. */
export function EventStateChip({
  phase,
  livePhase,
}: {
  readonly phase: EventPhase;
  /** The live answer's phase: "Finished" and "Results confirmed" come from it. */
  readonly livePhase?: LivePhase;
}) {
  if (
    phase !== "cancelled" &&
    (livePhase === "finished" || livePhase === "confirmed")
  ) {
    return (
      <Chip
        kind="status"
        tone={livePhase === "confirmed" ? "positive" : "neutral"}
      >
        {FINISHED_WORDS[livePhase]}
      </Chip>
    );
  }
  return phase === "live" ? (
    <StatusChip tone="live">Live now</StatusChip>
  ) : (
    <Chip
      kind="status"
      tone={
        phase === "open"
          ? "positive"
          : phase === "waitlist"
            ? "warning"
            : phase === "cancelled"
              ? "danger"
              : "neutral"
      }
    >
      {PHASE_WORDS[phase]}
    </Chip>
  );
}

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

const SECTION_WORDS: Readonly<
  Record<Exclude<EventSection, "overview">, string>
> = {
  results: "Final results",
  schedule: "Schedule",
  pools: "Pools",
  bracket: "Bracket",
  courts: "Courts",
  players: "Players",
};

/** Title, description and sharing card of a live sub-page. */
export async function eventSectionMetadata(
  slug: string,
  section: Exclude<EventSection, "overview">,
  describe: (event: EventSummary) => string,
): Promise<Metadata> {
  const loaded = await loadPublicEvent(slug);
  if (loaded.status !== "ok") {
    return { title: "Event not found", robots: { index: false } };
  }
  const event = loaded.value;
  const title = `${event.title}: ${SECTION_WORDS[section].toLowerCase()}`;
  const description = describe(event).slice(0, 155);
  const canonical = `/events/${slug}/${section}`;
  const cover =
    event.media?.find((media) => media.kind === "image")?.url ?? event.imageUrl;
  const image = cover
    ? absolutePublicUrl(cover)
    : siteOgImage({
        title: event.title,
        eyebrow: SECTION_WORDS[section],
        concept: "score",
      });
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title,
      description,
      type: "website",
      url: canonical,
      siteName: "Duna",
      images: [{ url: image, alt: event.title }],
    },
    twitter: { card: "summary_large_image", title, description },
    robots: { index: true, follow: true },
  };
}
