import type { ClubEntryEvent } from "@duna/api";
import { Glass, PhotoWash, SectionHeadline, Surface } from "@duna/ui/tideline";
import type { ReactNode } from "react";
import { eventDays } from "./event-words";

/**
 * The top of every club entry page: the tournament's own photograph with the
 * title on it, as on its event page, and the facts on glass. Without a
 * photograph it is the Night court surface.
 */
export function EntryHero({
  event,
  title,
  lead,
  mark,
  facts = [],
}: {
  readonly event: ClubEntryEvent;
  readonly title: string;
  readonly lead?: ReactNode;
  readonly mark?: ReactNode;
  /** Beside when and where. */
  readonly facts?: readonly { readonly name: string; readonly value: string }[];
}) {
  const all = [
    { name: "When", value: eventDays(event) },
    ...(event.venue ? [{ name: "Where", value: event.venue }] : []),
    ...facts,
  ];
  const words = (
    <>
      {mark}
      <SectionHeadline level={1}>{title}</SectionHeadline>
      <p className="ce-hero__lead">
        <a href={`/events/${event.slug}`}>{event.title}</a>
        {lead ? <span>{lead}</span> : null}
      </p>
      <Glass as="dl" className="ce-hero__facts">
        {all.map((fact) => (
          <div key={fact.name}>
            <dt>{fact.name}</dt>
            <dd>{fact.value}</dd>
          </div>
        ))}
      </Glass>
    </>
  );
  return event.imageUrl ? (
    <PhotoWash
      className="ce-hero"
      image={
        // The organiser's own upload; the frame fixes its size.
        <img
          alt=""
          className="td-photowash__img"
          decoding="async"
          fetchPriority="high"
          loading="eager"
          src={event.imageUrl}
        />
      }
      radius="panel"
      wash="full"
    >
      {words}
    </PhotoWash>
  ) : (
    <Surface className="ce-hero ce-hero--plain" variant="night-court">
      {words}
    </Surface>
  );
}
