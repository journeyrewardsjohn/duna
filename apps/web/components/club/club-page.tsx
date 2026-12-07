import type {
  EventSummary,
  LeagueSeasonSummary,
  PublicCoach,
  PublicOrganizationStorefront,
} from "@duna/api";
import {
  Chip,
  EmptyState,
  ErrorState,
  Glass,
  GlassCard,
  Icon,
  MembershipCard,
  SectionHeadline,
  Surface,
} from "@duna/ui/tideline";
import Link from "@/components/site/site-link";
import { bookingDoors } from "@duna/tideline-core/purchase-confirmation";
import type { CSSProperties } from "react";
import { LaterClubMark, LaterOfflineBanner } from "@/components/site/kit/later";
import { ArrowLink, LinkButton } from "@/components/site/link-button";
import { siteLinks } from "@/components/site/links";
import { Reveal } from "@/components/site/reveal";
import { SiteFab } from "@/components/site/site-fab";
import { eventPhase, lowestEntry, PHASE_WORDS } from "../event/event-model";
import type { PageAction } from "./action-bar";
import {
  DetailSection,
  initials,
  ScheduleCardLink,
  type ScheduleCard,
} from "./cards";
import { ClubMedia } from "./club-media";
import {
  allInNote,
  AVAILABILITY_WORDS,
  cancellationSentence,
  minimumSentence,
  offeringAvailability,
  offeringDoor,
  offeringImages,
  offeringIncludes,
  offeringPrice,
  offeringPriceLine,
  priceWords,
  serviceFacts,
  sessionState,
  subtypeWords,
  upcoming,
  type Door,
  type Offering,
} from "./offers";
import { LeagueRows } from "../league/league-rows";
import { addressLine, ClubWords, PlaceMap, SessionList } from "./parts";
import type { ClubThemeView } from "./theme";
import { actionHref } from "./viewer";

type Storefront = PublicOrganizationStorefront;

export interface ClubPageProps {
  readonly storefront: Storefront;
  readonly theme: ClubThemeView;
  readonly events: readonly EventSummary[];
  readonly coaches: readonly PublicCoach[];
  readonly viewer: { readonly signedIn: boolean; readonly name?: string };
  readonly now: Date;
  /** Whether each venue is open right now (public venues), by venue id. */
  readonly openNow?: Readonly<Record<string, boolean>>;
  /** `/discover` around the club's main place. */
  readonly nearbyHref?: string;
  /** The catalog could not be read (its reference is shown). */
  readonly catalogError?: string;
  /** The club's league seasons (not drafts or cancelled ones). */
  readonly leagues?: readonly LeagueSeasonSummary[];
}

const productHref = (slug: string, item: Pick<Offering, "slug">) =>
  `/clubs/${slug}/products/${item.slug}`;

const WEEK_MS = 7 * 24 * 3_600_000;
const RAIL_MAX = 4;

/** The next session across a set of offerings, with its offering. */
function soonest(items: readonly Offering[], now: Date) {
  return items
    .flatMap((item) =>
      upcoming(item, now).map((occurrence) => ({ item, occurrence })),
    )
    .toSorted(
      (left, right) =>
        Date.parse(left.occurrence.startsAt) -
        Date.parse(right.occurrence.startsAt),
    )[0];
}

/** "Open play, coaching and memberships at Pier Courts and Westside Gym." */
function factualLead(input: {
  readonly doors: Readonly<Record<Door, number>>;
  readonly venues: readonly string[];
  readonly where: string;
}): string | undefined {
  const kinds = [
    input.doors.play ? "Open play" : undefined,
    input.doors.train ? "coaching" : undefined,
    input.doors.join ? "memberships" : undefined,
  ].filter((part): part is string => Boolean(part));
  const list = (parts: readonly string[]) =>
    parts.length < 2
      ? (parts[0] ?? "")
      : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
  const what = list(kinds);
  const place = input.venues.length
    ? `at ${list(input.venues.slice(0, 3))}`
    : input.where
      ? `in ${input.where}`
      : "";
  if (!what && !place) return undefined;
  const sentence = [
    what ? what[0]!.toUpperCase() + what.slice(1) : "Courts",
    place,
  ]
    .filter(Boolean)
    .join(" ");
  return `${sentence}.`;
}

/**
 * The public club page (Tideline 5, board "Club page"): the club's mark and
 * its name as the page's headline on white, its own words, the actions,
 * then its own photographs; the week as a rail of photo cards; what it
 * offers in hairline rows with the price as the server sends it; the
 * membership card on Night court with the prices in a glass-framed card; coaches as
 * portraits; places, policies and contact in the same quiet language.
 */
export function ClubPage({
  storefront,
  theme,
  events,
  coaches,
  viewer,
  now,
  catalogError,
  openNow = {},
  nearbyHref,
  leagues = [],
}: ClubPageProps) {
  const name = theme.displayName ?? storefront.name;
  const slug = storefront.slug;
  const catalog = storefront.catalog;
  const byDoor = (door: Door) =>
    catalog.filter((item) => offeringDoor(item) === door);
  const play = byDoor("play");
  const train = byDoor("train");
  const plans = byDoor("join");
  const shop = byDoor("shop");
  const memberships = plans.filter((item) => item.subtype === "membership");
  const packs = plans.filter((item) => item.subtype !== "membership");
  const clubEvents = events
    .filter(
      (event) =>
        (event.organizationId === storefront.organizationId ||
          event.organizationSlug === slug) &&
        event.lifecycleStatus !== "cancelled" &&
        (event.live || Date.parse(event.endsAt) > now.getTime()),
    )
    .toSorted(
      (left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt),
    )
    .slice(0, 6);
  const openForBooking =
    catalog.length > 0 || clubEvents.length > 0 || Boolean(catalogError);

  const club = { name, color: theme.color, ...theme.mark };
  const place =
    storefront.venues[0]?.locality ?? storefront.contact.locality ?? undefined;
  const region =
    storefront.venues[0]?.administrativeArea ??
    storefront.contact.administrativeArea;
  const where = [place, region].filter(Boolean).join(", ");
  const lead =
    theme.tagline ??
    theme.summary ??
    factualLead({
      doors: {
        play: play.length,
        train: train.length,
        join: plans.length,
        shop: shop.length,
      },
      venues: storefront.venues.map((venue) => venue.name),
      where,
    });
  // The club's longer words, when its tagline already leads.
  const words = theme.tagline && theme.summary ? theme.summary : undefined;

  // ---------- Actions ----------
  const next = soonest([...play, ...train], now);
  const membership = memberships[0];
  const membershipPrice = membership ? offeringPrice(membership) : undefined;
  const messageHref = actionHref({
    signedIn: viewer.signedIn,
    target: `/app/messages?club=${encodeURIComponent(slug)}`,
  });
  const joinHref = membership
    ? `${productHref(slug, membership)}#join`
    : undefined;
  const primary: PageAction = next
    ? { label: "Book a session", href: productHref(slug, next.item) }
    : clubEvents[0]
      ? { label: "Register", href: `/events/${clubEvents[0].slug}` }
      : joinHref && membershipPrice?.card
        ? {
            label: `Join for ${priceWords(membershipPrice.card)}`,
            href: joinHref,
          }
        : { label: "Message the club", href: messageHref };

  // ---------- Book: a private lesson, a small group, a court ----------
  // Only what the club offers, always in that order, from the storefront.
  const doors = bookingDoors({
    catalog,
    venues: storefront.venues,
  }).map((door) => {
    const item = catalog.find((candidate) => candidate.id === door.itemId);
    return {
      ...door,
      href: item ? productHref(slug, item) : `/venues/${door.venueId}`,
    };
  });

  // ---------- The club's own photographs ----------
  const photos = [
    ...(theme.hero
      ? [
          {
            ...theme.hero,
            alt: `${name}: the club's own ${theme.hero.kind === "video" ? "film" : "photograph"}`,
          },
        ]
      : []),
    ...storefront.venues.flatMap((venue) =>
      venue.imageUrl
        ? [{ kind: "image" as const, url: venue.imageUrl, alt: venue.name }]
        : [],
    ),
  ]
    .filter(
      (photo, index, all) =>
        all.findIndex((other) => other.url === photo.url) === index,
    )
    .slice(0, 3);

  // ---------- This week (or, if nothing this week, what comes next) ----------
  const sessions: (ScheduleCard & { at: number })[] = [
    ...[...play, ...train].flatMap((item) => {
      const facts = serviceFacts(item);
      const image = offeringImages(item)[0]?.url;
      const price = offeringPriceLine(offeringPrice(item));
      return upcoming(item, now).map((occurrence) => {
        const state = sessionState({ item, occurrence, clubName: name, now });
        return {
          key: occurrence.key,
          at: Date.parse(occurrence.startsAt),
          href: productHref(slug, item),
          title: item.title,
          line: [
            subtypeWords(item.subtype),
            facts.minutes ? `${facts.minutes} min` : undefined,
          ]
            .filter(Boolean)
            .join(", "),
          startsAt: occurrence.startsAt,
          timezone: occurrence.timezone,
          kind: item.subtype,
          ...(image ? { imageUrl: image } : {}),
          ...(state ? { status: state.status } : {}),
          price,
        };
      });
    }),
    ...clubEvents.map((event) => {
      const phase = eventPhase(event);
      const image = event.media?.find((media) => media.kind === "image")?.url;
      const entry = lowestEntry(event);
      return {
        key: event.id,
        at: Date.parse(event.startsAt),
        href: `/events/${event.slug}`,
        title: event.title,
        line: [subtypeWords(event.kind), event.venueName]
          .filter(Boolean)
          .join(", "),
        startsAt: event.startsAt,
        timezone: event.timezone,
        kind: event.kind,
        ...(image ? { imageUrl: image } : {}),
        status: PHASE_WORDS[phase],
        price: `${entry.from ? "From " : ""}${entry.price.label}`,
        live: phase === "live",
      };
    }),
  ].toSorted((left, right) => left.at - right.at);
  const thisWeek = sessions.filter((card) => card.at < now.getTime() + WEEK_MS);
  const rail = (thisWeek.length ? thisWeek : sessions).slice(0, RAIL_MAX);

  // ---------- Policies (the club's published rules, in plain words) ----------
  const policies = [...play, ...train]
    .flatMap((item) => {
      const lines = [minimumSentence(item), cancellationSentence(item)].filter(
        (line): line is string => Boolean(line),
      );
      return lines.length ? [{ item, lines }] : [];
    })
    .slice(0, 6);

  return (
    <main
      className="club-page cl-page"
      data-card={theme.cardStyle}
      data-themed={theme.themed ? "" : undefined}
      data-zone="editorial"
      id="main"
      style={theme.style as CSSProperties}
      tabIndex={-1}
    >
      <LaterOfflineBanner className="site-wrap club-offline" writes="refused" />

      {/* ---------- First screen ---------- */}
      <section aria-labelledby="club-title" className="site-wrap cl-hero">
        <div className="cl-hero__copy td-rise">
          {theme.wordmark.light ? (
            // The club's horizontal logo, where the page has the room for it.
            <span aria-hidden="true" className="cl-wordmark">
              <img
                alt=""
                className="cl-wordmark__image cl-wordmark__image--light"
                src={theme.wordmark.light}
              />
              <img
                alt=""
                className="cl-wordmark__image cl-wordmark__image--dark"
                src={theme.wordmark.dark ?? theme.wordmark.light}
              />
            </span>
          ) : (
            <LaterClubMark {...club} decorative size="lg" />
          )}
          <SectionHeadline id="club-title" level={1}>
            {name}
          </SectionHeadline>
          {lead ? <p className="site-lead">{lead}</p> : null}
          <div className="site-actions cl-hero__actions">
            {openForBooking ? (
              <LinkButton
                className="site-wide-only"
                href={primary.href}
                size="lg"
                variant="primary"
              >
                {primary.label}
              </LinkButton>
            ) : null}
            {membership && primary.href !== joinHref ? (
              <LinkButton href="#join" variant="secondary">
                Membership
              </LinkButton>
            ) : null}
            <Link className="site-link" href={messageHref}>
              Message the club
            </Link>
          </div>
        </div>
        {/* The page leads with booking: straight under the club's name. */}
        {doors.length ? (
          <nav aria-labelledby="club-book" data-testid="club-book">
            <Surface className="cl-book td-rise" variant="golden-hour">
              <SectionHeadline id="club-book">Book</SectionHeadline>
              <ul className="cl-book__doors">
                {doors.map((door) => (
                  <li key={door.kind}>
                    <Link
                      className="cl-book__door"
                      data-testid={`club-book-${door.kind}`}
                      href={door.href}
                    >
                      <Glass className="cl-book__pane">
                        <Icon
                          name={door.kind === "court" ? "court" : "schedule"}
                          size="control"
                        />
                        <span className="cl-book__words">
                          <strong>{door.title}</strong>
                          <span>{door.line}</span>
                        </span>
                        <Icon name="chevron-right" size="inline" />
                      </Glass>
                    </Link>
                  </li>
                ))}
              </ul>
            </Surface>
          </nav>
        ) : null}

        {photos.length ? (
          <div className="cl-trio td-rise" data-count={photos.length}>
            {photos.map((photo, index) =>
              photo.kind === "video" ? (
                <ClubMedia
                  alt={photo.alt}
                  className="cl-trio__photo"
                  key={photo.url}
                  kind="video"
                  poster={"poster" in photo ? photo.poster : undefined}
                  priority={index === 0}
                  url={photo.url}
                />
              ) : (
                <div className="site-photo cl-trio__photo" key={photo.url}>
                  <img
                    alt={photo.alt}
                    className="site-photo__image"
                    decoding="async"
                    fetchPriority={index === 0 ? "high" : undefined}
                    loading={index === 0 ? "eager" : "lazy"}
                    src={photo.url}
                  />
                </div>
              ),
            )}
          </div>
        ) : null}
      </section>

      {!openForBooking ? (
        <section aria-label="Booking" className="site-wrap site-sec">
          <EmptyState
            actions={
              <>
                <LinkButton href={siteLinks.findGame} variant="primary">
                  Find a game nearby
                </LinkButton>
                <LinkButton href={messageHref} variant="secondary">
                  Message the club
                </LinkButton>
              </>
            }
            description={`When ${name} publishes sessions, coaching or memberships, you'll book them here. Until then, find a game near you.`}
            icon="clock"
            title="Not open for booking yet"
          />
        </section>
      ) : null}

      {catalogError ? (
        <section aria-label="Offerings" className="site-wrap site-sec">
          <ErrorState
            message="We couldn't load this club's sessions and memberships just now. Try again in a moment."
            reference={catalogError}
            title="Sessions didn't load"
          />
        </section>
      ) : null}

      {/* ---------- The week ---------- */}
      {rail.length ? (
        <DetailSection
          id="week"
          title={
            thisWeek.length ? `This week at ${name}` : `Coming up at ${name}`
          }
        >
          <ul
            aria-label="Sessions and events, scroll sideways"
            className="site-cardrail"
            tabIndex={0}
          >
            {rail.map((card) => (
              <li key={card.key}>
                <ScheduleCardLink card={card} now={now} />
              </li>
            ))}
          </ul>
        </DetailSection>
      ) : null}

      {/* ---------- What the club offers ---------- */}
      {leagues.length ? (
        <DetailSection id="leagues" title="Leagues">
          <LeagueRows leagues={leagues} slug={slug} />
        </DetailSection>
      ) : null}
      {play.length ? (
        <DetailSection id="play" title="Open play and pickup">
          <OfferingRows clubName={name} items={play} now={now} slug={slug} />
        </DetailSection>
      ) : null}
      {train.length ? (
        <DetailSection
          id="train"
          lead="Group sessions show how many have booked and what happens if too few do."
          title="Lessons, groups and clinics"
        >
          <OfferingRows clubName={name} items={train} now={now} slug={slug} />
        </DetailSection>
      ) : null}

      {/* ---------- Membership ---------- */}
      {membership ? (
        <section
          aria-labelledby="join-title"
          className="site-wrap site-sec"
          id="join"
        >
          <MembershipPanel
            club={club}
            href={joinHref!}
            item={membership}
            memberName={viewer.name}
            now={now}
            others={[...memberships.slice(1), ...packs]}
            slug={slug}
            title={theme.membershipProgramName ?? membership.title}
          />
        </section>
      ) : packs.length ? (
        <DetailSection id="join" title="Credits and packs">
          <OfferingRows clubName={name} items={packs} now={now} slug={slug} />
        </DetailSection>
      ) : null}

      {shop.length ? (
        <DetailSection id="shop" title="From the club shop">
          <OfferingRows clubName={name} items={shop} now={now} slug={slug} />
        </DetailSection>
      ) : null}

      {/* ---------- Coaches ---------- */}
      {coaches.length ? (
        <DetailSection id="coaches" title="Who coaches here">
          <ul className="cl-coaches">
            {coaches.map((coach) => (
              <li key={`${coach.organizationId}-${coach.personId}`}>
                <Link className="cl-coach" href={`/coaches/${coach.handle}`}>
                  <span className="cl-coach__photo">
                    {coach.avatarUrl ? (
                      <img
                        alt=""
                        decoding="async"
                        loading="lazy"
                        src={coach.avatarUrl}
                      />
                    ) : (
                      <span aria-hidden="true">
                        {initials(coach.displayName)}
                      </span>
                    )}
                  </span>
                  <span className="site-h4">{coach.displayName}</span>
                  <span className="site-meta">
                    {coach.homeMarket ?? "Coach"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </DetailSection>
      ) : null}

      {/* ---------- Places ---------- */}
      {storefront.venues.length ? (
        <DetailSection id="places" title="Where the club plays">
          <div className="cl-places">
            <PlaceMap
              address={addressLine(storefront.venues[0]!)}
              latitude={storefront.venues[0]!.latitude}
              longitude={storefront.venues[0]!.longitude}
              name={storefront.venues[0]!.name}
            />
            <div className="cl-places__list">
              <ul className="cl-rows">
                {storefront.venues.map((venue) => (
                  <li className="cl-venue" key={venue.id}>
                    <span className="cl-venue__head">
                      <strong>{venue.name}</strong>
                      {openNow[venue.id] !== undefined ? (
                        <Chip
                          kind="status"
                          tone={openNow[venue.id] ? "positive" : "neutral"}
                        >
                          {openNow[venue.id] ? "Open now" : "Closed now"}
                        </Chip>
                      ) : null}
                    </span>
                    <span className="site-meta">
                      {[
                        addressLine(venue),
                        venue.courtCount
                          ? `${venue.courtCount} court${venue.courtCount === 1 ? "" : "s"}`
                          : undefined,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    {venue.amenities.length ? (
                      <span className="cl-tags">
                        {venue.amenities.slice(0, 4).map((amenity) => (
                          <Chip key={amenity} kind="taxonomy">
                            {amenity}
                          </Chip>
                        ))}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
              {nearbyHref ? (
                <ArrowLink href={nearbyHref}>More to play nearby</ArrowLink>
              ) : null}
            </div>
          </div>
        </DetailSection>
      ) : null}

      {/* ---------- Policies ---------- */}
      {policies.length ? (
        <DetailSection
          id="policies"
          lead="From the rules the club set for each session."
          title="Before you book"
        >
          <dl className="cl-policies">
            {policies.map(({ item, lines }) => (
              <div key={item.id}>
                <dt>{item.title}</dt>
                {lines.map((line) => (
                  <dd key={line}>{line}</dd>
                ))}
              </div>
            ))}
          </dl>
        </DetailSection>
      ) : null}

      {/* ---------- Contact ---------- */}
      <DetailSection id="contact" title={`Talk to ${name}`}>
        <div className="cl-contact">
          <div className="cl-contact__words">
            {words ? <ClubWords club={name}>{words}</ClubWords> : null}
            <p className="site-body">
              Messages go to the club&apos;s team in Duna, and replies come back
              to you there.
            </p>
            <LinkButton href={messageHref} variant="secondary">
              Message the club
            </LinkButton>
          </div>
          <ul className="cl-rows cl-contact__list">
            {storefront.contact.email ? (
              <li>
                <Icon name="mail" size="control" />
                <a
                  className="site-link"
                  href={`mailto:${storefront.contact.email}`}
                >
                  {storefront.contact.email}
                </a>
              </li>
            ) : null}
            {storefront.contact.phone ? (
              <li>
                <Icon name="phone-bubble" size="control" />
                <a
                  className="site-link"
                  href={`tel:${storefront.contact.phone}`}
                >
                  {storefront.contact.phone}
                </a>
              </li>
            ) : null}
            {addressLine(storefront.contact) ? (
              <li>
                <Icon name="pin" size="control" />
                <span>{addressLine(storefront.contact)}</span>
              </li>
            ) : null}
          </ul>
        </div>
      </DetailSection>

      {openForBooking ? (
        <SiteFab href={primary.href} icon="schedule" label={primary.label} />
      ) : null}
    </main>
  );
}

/** Offerings as hairline rows: what, its next sessions, the price as sent. */
function OfferingRows({
  items,
  now,
  clubName,
  slug,
}: {
  readonly items: readonly Offering[];
  readonly now: Date;
  readonly clubName: string;
  readonly slug: string;
}) {
  return (
    <ul className="cl-offers">
      {items.map((item) => {
        const availability = offeringAvailability(item, now);
        const href = productHref(slug, item);
        return (
          <li className="cl-offer" key={item.id}>
            <div className="cl-offer__what">
              <h3 className="site-h4">
                <Link href={href}>{item.title}</Link>
              </h3>
              <p className="site-meta">
                {subtypeWords(item.subtype)}
                {item.shortSummary ? `. ${item.shortSummary}` : ""}
              </p>
              {AVAILABILITY_WORDS[availability.kind] ? (
                <Chip
                  kind="status"
                  tone={
                    availability.kind === "members-only" ? "info" : "warning"
                  }
                >
                  {AVAILABILITY_WORDS[availability.kind]}
                </Chip>
              ) : null}
            </div>
            <SessionList
              clubName={clubName}
              href={href}
              item={item}
              limit={2}
              now={now}
            />
            <p className="cl-offer__price club-num">
              {offeringPriceLine(offeringPrice(item))}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The membership on Night court (never a large club-coloured or blue ground;
 * the club's colour stays on its card): the club's card as it will sit in the wallet, the
 * plans and their prices in a white card in a glass frame, one light action.
 */
function MembershipPanel({
  club,
  item,
  href,
  memberName,
  now,
  title,
  others,
  slug,
}: {
  readonly club: { readonly name: string; readonly color: string | null };
  readonly item: Offering;
  readonly href: string;
  readonly memberName?: string;
  readonly now: Date;
  readonly title: string;
  readonly others: readonly Offering[];
  readonly slug: string;
}) {
  const price = offeringPrice(item);
  const includes = offeringIncludes(item).slice(0, 3);
  const availability = offeringAvailability(item, now);
  const plans = item.variants.flatMap((variant) => {
    const card = offeringPrice(item, variant.id).card;
    return card ? [{ id: variant.id, title: variant.title, card }] : [];
  });
  const note = allInNote(price.card);
  return (
    <Surface className="cl-join" variant="night-court">
      <Reveal className="cl-join__copy">
        <SectionHeadline id="join-title">{title}</SectionHeadline>
        <p className="site-lead">
          The card you&apos;ll carry in your Duna wallet.
        </p>
        {includes.length ? (
          <ul className="cl-join__includes" aria-label="What it includes">
            {includes.map((line) => (
              <li key={line}>
                <Icon name="check" size="inline" /> {line}
              </li>
            ))}
          </ul>
        ) : null}
        {availability.kind === "available" && price.card ? (
          <LinkButton href={href} size="lg" variant="light">
            {`Join for ${priceWords(price.card)}`}
          </LinkButton>
        ) : (
          <p className="site-body">
            {AVAILABILITY_WORDS[availability.kind] ?? "Not on sale online"}
          </p>
        )}
      </Reveal>
      <div className="cl-join__object">
        <MembershipCard
          art={club.color ? { source: "colour", color: club.color } : undefined}
          chip={plans[0]?.title}
          club={club}
          label={`${club.name} membership card, as it will look in your wallet`}
          member={memberName ?? "Your name"}
          motion="still"
          number={null}
          pass={null}
          plan={item.title}
          status="active"
        />
        {plans.length || others.length ? (
          <Glass className="cl-join__frame" variant="frame">
            <GlassCard>
              <ul className="cl-kv" aria-label="Plans and prices">
                {plans.map((plan) => (
                  <li key={plan.id}>
                    <span>{plan.title}</span>
                    <span className="club-num">{priceWords(plan.card)}</span>
                  </li>
                ))}
                {others.map((other) => (
                  <li key={other.id}>
                    <Link href={productHref(slug, other)}>{other.title}</Link>
                    <span className="club-num">
                      {offeringPriceLine(offeringPrice(other))}
                    </span>
                  </li>
                ))}
              </ul>
              {note ? <p className="site-meta cl-kv__note">{note}</p> : null}
            </GlassCard>
          </Glass>
        ) : null}
      </div>
    </Surface>
  );
}
