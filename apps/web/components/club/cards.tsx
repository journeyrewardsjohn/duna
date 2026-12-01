import { formatVenueTime } from "@duna/core";
import { PhotoWash, SectionHeadline, StatusChip } from "@duna/ui/tideline";
import Image from "next/image";
import type { ReactNode } from "react";
import { Reveal } from "@/components/site/reveal";
import Link from "@/components/site/site-link";

/**
 * The photo card of the site's rails (the look of the home page's
 * `SessionCard`), for a club's own schedule: the offering's or event's own
 * photograph, otherwise Duna's event-library photograph for its kind, the
 * time on the photograph in the venue's time zone, then what, a line and
 * the group state and price in the server's words.
 */
export interface ScheduleCard {
  readonly key: string;
  readonly href: string;
  readonly title: string;
  readonly line?: string;
  readonly startsAt: string;
  readonly timezone: string;
  /** The kind or subtype, for the library photograph. */
  readonly kind: string;
  readonly imageUrl?: string;
  readonly status?: string;
  readonly price?: string;
  readonly live?: boolean;
}

const LIBRARY = "/media/event-library/duna-event-";

/** Duna's library photograph for a kind of session or event. */
export function libraryArt(kind: string): string {
  const name =
    kind === "tournament"
      ? "sunrise-tournament"
      : kind === "league"
        ? "night-league"
        : kind === "private-lesson" || kind === "lesson"
          ? "private-coaching"
          : kind === "clinic" || kind === "camp"
            ? "elite-clinic"
            : kind.includes("training")
              ? "weather-training"
              : kind === "court-rental"
                ? "court-rental"
                : kind === "social"
                  ? "coed-social"
                  : "golden-hour-pickup";
  return `${LIBRARY}${name}.webp`;
}

/** "Today, 6:00 PM" or "Fri, Dec 4, 6:00 PM", in the venue's time zone. */
export function cardWhen(startsAt: string, timezone: string, now: Date) {
  const day = (value: string | Date) =>
    formatVenueTime(value, timezone, "en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
  const time = formatVenueTime(startsAt, timezone, "en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
  const today = day(now) === day(startsAt);
  return `${today ? "Today" : day(startsAt)}, ${time}`;
}

export function ScheduleCardLink({
  card,
  now,
}: {
  readonly card: ScheduleCard;
  readonly now: Date;
}) {
  const art = card.imageUrl ?? libraryArt(card.kind);
  return (
    <Link className="site-gcard" href={card.href}>
      <PhotoWash
        className="site-gcard__photo"
        image={
          art.startsWith("/media/") ? (
            <Image
              alt=""
              fill
              sizes="(max-width: 899px) 248px, 25vw"
              src={art}
            />
          ) : (
            <img alt="" decoding="async" loading="lazy" src={art} />
          )
        }
        ratio="4 / 5"
        wash="none"
      />
      <span className="site-gcard__when">
        {card.live ? (
          <StatusChip tone="live">Live</StatusChip>
        ) : (
          <span className="site-photo-chip td-num">
            {cardWhen(card.startsAt, card.timezone, now)}
          </span>
        )}
      </span>
      <span className="site-gcard__text">
        <span className="site-h4">{card.title}</span>
        {card.line ? (
          <span className="site-gcard__place">{card.line}</span>
        ) : null}
        {card.status || card.price ? (
          <span className="site-gcard__foot">
            <span>{card.status}</span>
            {card.price ? <span className="td-num">{card.price}</span> : null}
          </span>
        ) : null}
      </span>
    </Link>
  );
}

/** Two letters from a name, for a portrait that has no photograph. */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
}

/** A section with its one light headline, alone, and an optional lead. */
export function DetailSection({
  id,
  title,
  lead,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly lead?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={`${id}-title`}
      className="site-wrap site-sec"
      id={id}
    >
      <Reveal className="site-section__head">
        <SectionHeadline id={`${id}-title`}>{title}</SectionHeadline>
        {lead ? <p className="site-lead">{lead}</p> : null}
      </Reveal>
      {children}
    </section>
  );
}
