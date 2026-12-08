import type { PublicCoach, PublicCoachShowcase } from "@duna/api";
import { formatVenueTime } from "@duna/core";
import { Icon, SectionHeadline, type IconName } from "@duna/ui/tideline";
import Link from "@/components/site/site-link";
import {
  LaterAvatar,
  LaterClubMark,
  LaterOfflineBanner,
} from "@/components/site/kit/later";
import { LinkButton } from "@/components/site/link-button";
import { SiteFab } from "@/components/site/site-fab";
import type { PageAction } from "../club/action-bar";
import { DetailSection } from "../club/cards";
import {
  offeringPrice,
  offeringPriceLine,
  serviceFacts,
  subtypeWords,
} from "../club/offers";
import { actionHref } from "../club/viewer";
import {
  coachCredentials,
  nextSlots,
  weeklyHours,
  type CoachClub,
  type CoachOffering,
} from "./coach-model";

const productHref = (offering: CoachOffering) =>
  `/clubs/${offering.clubSlug}/products/${offering.item.slug}`;

const OPENINGS = 6;

function list(parts: readonly string[]): string {
  return parts.length < 2
    ? (parts[0] ?? "")
    : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

function offeringIcon(subtype: string): IconName {
  if (subtype.includes("private") || subtype.includes("lesson")) {
    return "lesson";
  }
  if (subtype.includes("clinic")) return "clinic";
  if (subtype.includes("group")) return "users";
  return "whistle";
}

/**
 * A coach's public profile (Tideline 5, board "Coach page"): their portrait
 * small beside the clubs they coach at, their name as the light headline,
 * their own words and what they teach as outlined pills; the next real
 * openings as times to tap, in a floating card on wide screens and in the
 * flow on phones, with one dark Book button; then the ways to train with
 * them, their weekly hours, events and clubs. Nothing is invented: no
 * session plan or drill unless the server sends one (it does not today).
 */
export function CoachPage({
  coach,
  clubs,
  offerings,
  clubColors,
  now,
  signedIn,
  showcase,
}: {
  readonly coach: PublicCoach;
  /** The photo, the gallery items the coach chose, their public player card. */
  readonly showcase?: PublicCoachShowcase;
  readonly clubs: readonly CoachClub[];
  readonly offerings: readonly CoachOffering[];
  /** Each club's published colour, for its mark. */
  readonly clubColors: Readonly<Record<string, string | null>>;
  readonly now: Date;
  readonly signedIn: boolean;
}) {
  const firstName = coach.displayName.split(" ")[0] ?? coach.displayName;
  const credentials = coachCredentials(coach);
  const slots = nextSlots({
    personId: coach.personId,
    offerings,
    now,
    limit: OPENINGS,
  });
  const hours = weeklyHours(coach.availability);
  const kinds = [
    ...new Set(
      offerings.map((offering) => subtypeWords(offering.item.subtype)),
    ),
  ];
  const first = slots[0];
  const clock = (iso: string, zone: string) =>
    formatVenueTime(iso, zone, "en-US", { hour: "numeric", minute: "2-digit" });
  const day = (iso: string | Date, zone: string) =>
    formatVenueTime(iso, zone, "en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
  const slotDay = (iso: string, zone: string) =>
    day(now, zone) === day(iso, zone) ? "Today" : day(iso, zone);
  const home = clubs[0];
  const messageHref = actionHref({
    signedIn,
    target: home
      ? `/app/messages?club=${encodeURIComponent(home.slug)}`
      : "/app/messages",
  });
  const action: PageAction | undefined = first
    ? {
        label: `Book ${slotDay(first.occurrence.startsAt, first.occurrence.timezone)} ${clock(first.occurrence.startsAt, first.occurrence.timezone)}`,
        href: productHref(first.offering),
      }
    : offerings[0]
      ? { label: `Book with ${firstName}`, href: productHref(offerings[0]) }
      : undefined;
  const lead =
    coach.bio ??
    (kinds.length && home ? `${list(kinds)} at ${home.name}.` : undefined);
  const firstFacts = first ? serviceFacts(first.offering.item) : undefined;
  const upcomingEvents = coach.upcomingSessions.filter(
    (session) => Date.parse(session.endsAt) > now.getTime(),
  );
  const pills = [...kinds, ...credentials];
  const portrait = showcase?.portraitUrl ?? coach.avatarUrl;
  const gallery = showcase?.gallery ?? [];
  const player = showcase?.player ?? undefined;

  return (
    <main
      className="club-page co-page"
      data-zone="editorial"
      id="main"
      tabIndex={-1}
    >
      <LaterOfflineBanner className="site-wrap club-offline" writes="refused" />

      <div className="site-wrap co-top">
        <section aria-labelledby="coach-title" className="co-hero td-rise">
          <p className="co-byline">
            <LaterAvatar
              decorative
              name={coach.displayName}
              size="lg"
              src={portrait}
            />
            <span>
              {clubs.length || !coach.homeMarket
                ? "Coach"
                : `Coach in ${coach.homeMarket}`}
              {clubs.length ? (
                <>
                  {" "}
                  at{" "}
                  {clubs.map((club, index) => (
                    <span key={club.slug}>
                      {index > 0
                        ? index === clubs.length - 1
                          ? " and "
                          : ", "
                        : ""}
                      <Link className="site-lnk" href={`/clubs/${club.slug}`}>
                        {club.name}
                      </Link>
                    </span>
                  ))}
                </>
              ) : null}
            </span>
          </p>
          <SectionHeadline id="coach-title" level={1}>
            {coach.displayName}
          </SectionHeadline>
          {lead ? <p className="site-lead">{lead}</p> : null}
          {pills.length ? (
            <ul aria-label="What they coach" className="co-pills">
              {pills.map((pill) => (
                <li key={pill}>{pill}</li>
              ))}
            </ul>
          ) : null}
        </section>

        <aside
          aria-labelledby="openings-title"
          className="co-openings td-rise"
          id="openings"
        >
          <h2 className="site-h3" id="openings-title">
            Next openings
          </h2>
          {first ? (
            <>
              <p className="site-meta">Soonest first. Tap a time to book it.</p>
              <ul aria-label="Times you can book" className="co-slots">
                {slots.map(({ offering, occurrence }, index) => (
                  <li key={occurrence.key}>
                    <Link
                      aria-current={index === 0 ? "true" : undefined}
                      className="co-slot"
                      href={productHref(offering)}
                    >
                      <span>
                        {slotDay(occurrence.startsAt, occurrence.timezone)}
                      </span>
                      <strong className="club-num">
                        {clock(occurrence.startsAt, occurrence.timezone)}
                      </strong>
                      <span className="td-sr">, {offering.item.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <p className="co-kv">
                <span>
                  {first.offering.item.title}
                  {firstFacts?.minutes ? `, ${firstFacts.minutes} min` : ""}
                </span>
                <span className="club-num">
                  {offeringPriceLine(offeringPrice(first.offering.item))}
                </span>
              </p>
              {action ? (
                <LinkButton
                  block
                  className="site-wide-only"
                  href={action.href}
                  size="lg"
                  variant="primary"
                >
                  {action.label}
                </LinkButton>
              ) : null}
              <Link
                className="site-link co-openings__message"
                href={messageHref}
              >
                Message {firstName}
              </Link>
            </>
          ) : (
            <>
              <p className="site-body">
                No openings are published right now. Ask{" "}
                {home ? home.name : "the club"} when {firstName} is free next.
              </p>
              <LinkButton href={messageHref} variant="secondary">
                Message {firstName}
              </LinkButton>
            </>
          )}
        </aside>

        {portrait && gallery.length === 0 ? (
          <div className="site-photo co-photo td-rise">
            <img
              alt={coach.displayName}
              className="site-photo__image"
              decoding="async"
              src={portrait}
            />
          </div>
        ) : null}
      </div>

      {gallery.length ? (
        <DetailSection id="on-court" title={`${firstName} on court`}>
          <ul aria-label={`Photos of ${firstName}`} className="co-gallery">
            {gallery.map((item) => (
              <li className="co-gallery__item" key={item.id}>
                {item.mediaType === "video" ? (
                  <video
                    aria-label={item.altText ?? item.caption ?? "Clip"}
                    className="co-gallery__media"
                    controls
                    muted
                    playsInline
                    preload="metadata"
                    src={item.url}
                  />
                ) : (
                  <img
                    alt={item.altText ?? item.caption ?? ""}
                    className="co-gallery__media"
                    decoding="async"
                    loading="lazy"
                    src={item.url}
                  />
                )}
                {item.caption ? (
                  <p className="site-meta co-gallery__caption">
                    {item.caption}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </DetailSection>
      ) : null}

      {player ? (
        <DetailSection id="as-a-player" title={`${firstName} as a player`}>
          <div className="co-player">
            <LaterAvatar
              decorative
              name={player.displayName}
              size="lg"
              src={player.avatarUrl ?? undefined}
            />
            <span className="co-way__what">
              <strong className="site-h4">{player.displayName}</strong>
              <span className="site-meta">
                {player.rating
                  ? `Duna Rating ${player.rating.display.toFixed(2)}, ${player.rating.ratedMatches} rated matches`
                  : "No rated matches yet"}
              </span>
            </span>
            {player.profileUrl ? (
              <LinkButton href={player.profileUrl} variant="secondary">
                Player page
              </LinkButton>
            ) : null}
          </div>
        </DetailSection>
      ) : null}

      {offerings.length ? (
        <DetailSection id="training" title="Ways to train">
          <ul className="co-rows">
            {offerings.map((offering) => {
              const facts = serviceFacts(offering.item);
              const meta = [
                subtypeWords(offering.item.subtype),
                facts.minutes ? `${facts.minutes} min` : undefined,
                facts.capacity
                  ? facts.capacity === 1
                    ? "1 or 2 players"
                    : `up to ${facts.capacity}`
                  : undefined,
              ]
                .filter(Boolean)
                .join(", ");
              return (
                <li className="co-way" key={offering.item.id}>
                  <Icon
                    name={offeringIcon(offering.item.subtype)}
                    size="control"
                  />
                  <span className="co-way__what">
                    <Link className="site-h4" href={productHref(offering)}>
                      {offering.item.title}
                    </Link>
                    <span className="site-meta">{meta}</span>
                  </span>
                  <span className="site-meta club-num co-way__price">
                    {offeringPriceLine(offeringPrice(offering.item))}
                  </span>
                </li>
              );
            })}
          </ul>
        </DetailSection>
      ) : null}

      {hours.length ? (
        <DetailSection
          id="hours"
          lead="The hours this coach usually teaches. Exact times show when you book."
          title={`When ${firstName} teaches`}
        >
          <dl className="co-hours">
            {hours.map((window, index) => (
              <div key={`${window.day}-${index}`}>
                <dt>{window.day}</dt>
                <dd className="club-num">{window.hours}</dd>
              </div>
            ))}
          </dl>
        </DetailSection>
      ) : null}

      {upcomingEvents.length ? (
        <DetailSection id="events" title="Coming up">
          <ul className="co-rows">
            {upcomingEvents.map((session) => (
              <li key={session.id}>
                <Link className="co-event" href={`/events/${session.slug}`}>
                  <span className="club-num">
                    {day(session.startsAt, session.timezone)}
                  </span>
                  <span className="co-way__what">
                    <strong>{session.title}</strong>
                    {session.venueName ? (
                      <span className="site-meta">{session.venueName}</span>
                    ) : null}
                  </span>
                  <Icon name="chevron-right" size="inline" />
                </Link>
              </li>
            ))}
          </ul>
        </DetailSection>
      ) : null}

      {clubs.length ? (
        <DetailSection id="clubs" title={`Where ${firstName} coaches`}>
          <ul className="co-rows">
            {clubs.map((club) => (
              <li key={club.slug}>
                <Link className="co-club" href={`/clubs/${club.slug}`}>
                  <LaterClubMark
                    color={clubColors[club.slug] ?? null}
                    decorative
                    name={club.name}
                    size="md"
                  />
                  <span className="site-h4">{club.name}</span>
                  <Icon name="chevron-right" size="inline" />
                </Link>
              </li>
            ))}
          </ul>
        </DetailSection>
      ) : null}

      {action ? (
        <SiteFab href={action.href} icon="schedule" label="Book" />
      ) : null}
    </main>
  );
}
