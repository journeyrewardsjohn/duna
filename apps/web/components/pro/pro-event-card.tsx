import type { PublicProCoverage } from "@duna/api";
import { StatusChip } from "@duna/ui/tideline";
import Link from "@/components/site/site-link";
import type { RowMatch } from "./pro-model";
import { eventDates, shortStamp } from "./pro-model";

export type CoverageEvent = PublicProCoverage["events"][number];
export type CoverageMatch = PublicProCoverage["matches"][number];

/** A coverage-feed match as a list row. */
export function coverageMatchRow(match: CoverageMatch): RowMatch {
  const status =
    match.status ??
    (match.winnerSide === "A" || match.winnerSide === "B"
      ? "completed"
      : "scheduled");
  return {
    id: match.id,
    href: match.canonicalPath,
    status,
    round: match.roundLabel ?? match.title,
    context: match.roundLabel ? match.title : undefined,
    when: shortStamp(match.scheduledAt ?? match.playedAt),
    teams: [{ label: match.teamA.label }, { label: match.teamB.label }],
    sets: match.sets ?? [],
    winner:
      match.winnerSide === "A" || match.winnerSide === "B"
        ? match.winnerSide
        : undefined,
  };
}

/**
 * A professional event as a card: its poster when the organiser published
 * one, the state (Solar only while play is in progress), the name, dates,
 * place and how far through its matches it is.
 */
export function ProEventCard({ event }: { readonly event: CoverageEvent }) {
  const progress = event.matchCount
    ? Math.min(1, event.completedMatchCount / event.matchCount)
    : 0;
  return (
    <Link className="pro-event" href={`/events/${event.slug}`} prefetch={false}>
      {event.poster ? (
        <span className="pro-event__photo">
          <img alt={event.poster.alt} loading="lazy" src={event.poster.url} />
        </span>
      ) : null}
      <span className="pro-event__top">
        {event.live ? (
          <StatusChip tone="live">Live</StatusChip>
        ) : (
          <StatusChip tone={event.status === "completed" ? "ok" : "neutral"}>
            {event.status === "completed"
              ? "Finished"
              : event.status === "upcoming"
                ? "Upcoming"
                : event.status}
          </StatusChip>
        )}
        <span className="site-meta">
          {event.source === "avp" ? "AVP" : "Beach Pro Tour"}
          {event.category ? ` · ${event.category}` : ""} ·{" "}
          {event.genderCategory}
        </span>
      </span>
      <span className="pro-event__name">{event.name}</span>
      <span className="pro-event__meta">
        <span className="td-num">
          {eventDates(event.startsOn, event.endsOn)}
        </span>
        <span>{event.location ?? "Location to be announced"}</span>
      </span>
      {event.currentRound || event.liveMatchCount > 0 ? (
        <span className="pro-event__round">
          {event.currentRound ? <b>{event.currentRound}</b> : null}
          {event.liveMatchCount > 0 ? (
            <span className="td-num">
              {event.liveMatchCount} live{" "}
              {event.liveMatchCount === 1 ? "match" : "matches"}
            </span>
          ) : null}
        </span>
      ) : null}
      {event.matchCount > 0 ? (
        <span className="pro-event__progress">
          <span aria-hidden="true" className="pro-event__bar">
            <i style={{ transform: `scaleX(${progress})` }} />
          </span>
          <span className="site-meta td-num">
            {event.completedMatchCount} of {event.matchCount} matches played
          </span>
        </span>
      ) : (
        <span className="site-meta">Match schedule not published yet</span>
      )}
    </Link>
  );
}

/** A titled row of event cards; nothing when there are none. */
export function EventShelf({
  id,
  title,
  note,
  events,
}: {
  readonly id: string;
  readonly title: string;
  readonly note?: string;
  readonly events: readonly CoverageEvent[];
}) {
  if (events.length === 0) return null;
  return (
    <section aria-labelledby={id} className="pro-block">
      <h3 className="site-h4" id={id}>
        {title} <span className="site-meta td-num">{events.length}</span>
      </h3>
      {note ? <p className="site-meta">{note}</p> : null}
      <ul className="pro-events">
        {events.map((event) => (
          <li key={event.id}>
            <ProEventCard event={event} />
          </li>
        ))}
      </ul>
    </section>
  );
}
