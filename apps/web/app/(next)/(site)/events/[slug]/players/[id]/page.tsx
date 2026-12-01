import "@/components/live/live.css";
import { SectionHeadline } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SubjectDay } from "@/components/live/day-views";
import { LaterEventFloatingAction as EventFloatingAction } from "@/components/live/deferred";
import {
  EventSectionIndex,
  EventStateChip,
  loadEventFrame,
} from "@/components/live/event-frame";
import { loadSubjectDay } from "@/components/live/live-data";
import { subjectOfId } from "@/components/live/live-model";
import Link from "@/components/site/site-link";

type Props = { readonly params: Promise<{ slug: string; id: string }> };

/**
 * A player's or a team's page is never indexed and never in a sitemap: a
 * junior or a player who hid themselves must not be findable from outside
 * the event, and the page cannot tell an adult from a junior (the server
 * does not say), so none is indexable. The title is the name exactly as the
 * server returned it.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, id } = await params;
  const subject = subjectOfId(decodeURIComponent(id));
  const robots = { index: false, follow: false } as const;
  if (!subject) return { title: "Player not found", robots };
  const day = await loadSubjectDay(slug, subject);
  if (day.status !== "ok") return { title: "Player not found", robots };
  return {
    title: `${day.value.person.name} at ${day.value.event.title}`,
    description: `Where ${day.value.person.name} is playing at ${day.value.event.title}, today's matches and what comes next.`,
    robots,
  };
}

/**
 * A player's (or a team's) day at an event (`/events/[slug]/players/[id]`):
 * right now, today, what happens next and results. A hidden player has no
 * page: the server answers "not found" and so does this.
 */
export default async function EventPlayerPage({ params }: Props) {
  const { slug, id } = await params;
  const subjectId = decodeURIComponent(id);
  const subject = subjectOfId(subjectId);
  if (!subject) notFound();
  const [frame, day] = await Promise.all([
    loadEventFrame(slug),
    loadSubjectDay(slug, subject),
  ]);
  if (day.status === "missing" || frame.live.status === "missing") notFound();
  if (day.status !== "ok" || frame.live.status !== "ok") {
    throw new Error(`Player day for ${slug} did not load`);
  }
  const { event, phase, viewer } = frame;
  return (
    <main
      className="live-page"
      data-phase={phase}
      data-zone={phase === "live" ? "live" : "editorial"}
      id="main"
      tabIndex={-1}
    >
      <header className="site-wrap live-head">
        <EventStateChip phase={phase} />
        <SectionHeadline className="live-head__title" level={1}>
          {day.value.person.name}
        </SectionHeadline>
        <p className="live-head__meta">
          <Link href={`/events/${slug}`}>{event.title}</Link>
        </p>
      </header>
      <EventSectionIndex
        active="players"
        event={event}
        snapshot={frame.live.value.snapshot}
      />
      <div className="site-wrap live-section">
        <SubjectDay
          initial={{ day: day.value, snapshot: frame.live.value.snapshot }}
          live={phase === "live"}
          slug={slug}
          subjectId={subjectId}
          version={frame.live.value.version}
          viewer={{
            signedIn: viewer.signedIn,
            ownTeamIds: viewer.ownTeamIds,
            followedTeamIds: viewer.followedTeamIds,
          }}
        />
      </div>
      <EventFloatingAction
        entrant={viewer.entrant}
        event={{ slug, title: event.title }}
        phase={phase}
        section="player"
      />
    </main>
  );
}
