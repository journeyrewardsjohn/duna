import type { EventSummary, PublicProEvent } from "@duna/api";
import {
  Chip,
  Icon,
  PhotoWash,
  Rally,
  SectionHeadline,
  Surface,
} from "@duna/ui/tideline";
import Image from "next/image";
import type { ReactNode } from "react";
import {
  LaterClubMark as ClubMark,
  LaterConditionsLine as ConditionsLine,
  LaterOfflineBanner as OfflineBanner,
} from "@/components/site/kit/later";
import Link from "next/link";
import {
  EventSectionIndex,
  EventStateChip,
} from "@/components/live/event-frame";
import {
  LaterEventFloatingAction as EventFloatingAction,
  LaterEventSyncNote as EventSyncNote,
  LaterLiveNowPanel as LiveNowPanel,
  LaterLiveProvider as LiveProvider,
} from "@/components/live/deferred";
import {
  MembersOnlyChip,
  MembersOnlyNote,
  PrizeTable,
} from "@/components/live/event-extras";
import {
  divisionRule,
  finishedLead,
  scheduleLead,
  ticketSalesWords,
  isMembersOnly,
  prizeDivisions,
  prizeMoney,
  prizeOf,
  projectedWords,
  totalPoolWords,
} from "@/components/live/event-extras-model";
import type { LiveEntryAccess, LivePrizes } from "@/components/live/live-types";
import type { LiveSnapshot } from "@/components/live/live-model";
import type { TrailData } from "@/components/live/points";
import { ArrowLink, LinkButton } from "@/components/site/link-button";
import type { PageAction } from "../club/action-bar";
import { allInNote, allInPrice, priceWords } from "../club/offers";
import { ClubWords, PlaceMap, Section } from "../club/parts";
import { actionHref } from "../club/viewer";
import {
  divisionRows,
  entryDivisions,
  eventPhase,
  eventWhen,
  lowestEntry,
  type StartConditions,
} from "./event-model";

export interface EventExtras {
  /** Published videos of the event (title and state only; the watch page guards the rest). */
  readonly videos?: readonly {
    readonly id: string;
    readonly title: string;
    readonly live: boolean;
  }[];
  /** How many prediction markets the event has (they have their own page). */
  readonly predictionCount?: number;
  /** Conditions at the first serve, when a forecast covers it. */
  readonly conditions?: StartConditions;
  /** `/discover` around the event's place. */
  readonly nearbyHref?: string;
  /** Who may enter (`public.live.entryAccess`): "Members only", by name. */
  readonly access?: LiveEntryAccess;
  /** The published prize tables and total pool (`public.live.prizes`). */
  readonly prizes?: LivePrizes;
  /** Members-only divisions this signed-in person may enter. */
  readonly entryAllowed?: readonly string[];
  /** The server's own words where it refused this signed-in person. */
  readonly entryRefusals?: {
    readonly event?: string;
    readonly divisions: Readonly<Record<string, string>>;
  };
}

const KIND_WORDS: Readonly<Record<string, string>> = {
  tournament: "Tournament",
  league: "League",
  clinic: "Clinic",
  "open-play": "Open play",
  "private-lesson": "Private lesson",
  "court-rental": "Court rental",
  pickup: "Pickup game",
};

function plain(markdown: string): string {
  return markdown
    .replaceAll(/^#+\s*/gm, "")
    .replaceAll(/[*_`>]/g, "")
    .trim();
}

/** What the event page knows about the live day, when a draw is public. */
export interface EventLive {
  readonly snapshot: LiveSnapshot;
  readonly version: string;
  /** The run of play of the match the live panel leads with. */
  readonly leadTrail?: { readonly matchId: string; readonly trail: TrailData };
  readonly viewer: {
    readonly signedIn: boolean;
    readonly entrant: boolean;
    readonly ownTeamIds: readonly string[];
    readonly followedTeamIds: readonly string[];
  };
}

/**
 * The public face of a tournament or event: the photograph with the title on
 * it under a wash, the section index (each section has its own address),
 * and on event day one Night court panel with the match in play on glass
 * (that panel and the state chip are the only Solar). Then divisions with
 * spots left and waitlists in the shared words, fees all-in, the field,
 * tickets, the organiser and the organiser's own policies. Nobody who
 * registered is named unless they have a public adult profile.
 */
export function EventPage({
  event,
  live,
  viewer,
  organiserColor = null,
  extras = {},
  matchPanel,
  placeAction,
}: {
  /**
   * An open match at a club court whose places are paid: the one action is
   * to pay a place, through the match checkout.
   */
  readonly placeAction?: { readonly label: string; readonly href: string };
  /** A pickup match's court and join requests, for a signed-in person. */
  readonly matchPanel?: ReactNode;
  readonly event: EventSummary;
  /** The live answer, when the event has a public draw. */
  readonly live?: EventLive;
  readonly viewer: { readonly signedIn: boolean };
  /** The organiser's published colour, for its mark. */
  readonly organiserColor?: string | null;
  readonly extras?: EventExtras;
}) {
  const access = extras.access;
  const prizeList = prizeDivisions(extras.prizes);
  const totalPool = totalPoolWords(extras.prizes);
  const livePhase = live?.snapshot.event.phase;
  const over = livePhase === "finished" || livePhase === "confirmed";
  const overLead =
    finishedLead(livePhase) ?? scheduleLead(live?.snapshot.event);
  const entries = entryDivisions(event);
  const guests = (event.features ?? []).filter(
    (feature) => feature.kind === "guest",
  );
  const highlights = (event.features ?? []).filter(
    (feature) => feature.kind !== "guest",
  );
  const phase = eventPhase(event);
  const when = eventWhen(event);
  const divisions = divisionRows(event);
  const snapshot = live?.snapshot;
  const entry = lowestEntry(event);
  const organiser = event.organizationName.replace(/^Hosted by\s+/i, "");
  const location = event.location;
  const venueName = location?.venueName ?? event.venueName;
  const cover =
    event.media?.find((media) => media.kind === "image") ??
    event.media?.find((media) => media.kind === "video");
  const coverUrl =
    (cover?.kind === "video" ? cover.posterUrl : cover?.url) ?? event.imageUrl;
  const tickets = (event.tickets ?? []).filter(
    (ticket) => ticket.availableOnline,
  );
  const pickup = event.kind === "pickup";

  // On a phone the floating action is the page's one dark button, so the
  // in-page one steps back there (the stylesheet hides it below 760 px).
  const floats =
    phase === "open" ||
    phase === "waitlist" ||
    (phase === "live" && Boolean(snapshot) && !over);

  let action: PageAction | undefined;
  if (phase === "cancelled") action = undefined;
  else if (pickup && placeAction && phase === "open") {
    action = {
      label: placeAction.label,
      href: actionHref({
        signedIn: viewer.signedIn,
        target: placeAction.href,
        product: event.title,
        organization: organiser,
      }),
    };
  } else if (pickup) {
    action = {
      label: phase === "final" ? "See the game" : "Join this game",
      href: actionHref({
        signedIn: viewer.signedIn,
        target: `/events/${event.slug}/pickup`,
        product: event.title,
        organization: organiser,
      }),
    };
  } else if (phase === "live" && !over) {
    action = snapshot
      ? live?.viewer.entrant
        ? { label: "My court", href: `/app/events/${event.slug}` }
        : { label: "Follow live", href: `/events/${event.slug}/schedule` }
      : undefined;
  } else if (over && snapshot) {
    // The club marked it finished: the results page leads.
    action = {
      label: livePhase === "confirmed" ? "Final results" : "Results",
      href: `/events/${event.slug}/results`,
    };
  } else if (phase === "final") {
    action = snapshot
      ? { label: "See results", href: `/events/${event.slug}/schedule` }
      : undefined;
  } else if (divisions.length === 1) {
    action = {
      label: phase === "waitlist" ? "Join the waitlist" : "Register",
      href: divisions[0]!.registerHref,
      note: `${entry.price.label} all-in`,
    };
  } else {
    action = {
      label: phase === "waitlist" ? "Join a waitlist" : "Choose a division",
      href: divisions.length ? "#divisions" : `/checkout/${event.slug}`,
      note: `${entry.from ? "From " : ""}${entry.price.label} all-in`,
    };
  }

  return (
    <main
      className="club-page event-page live-ground"
      data-phase={phase}
      data-zone={phase === "live" ? "live" : "editorial"}
      id="main"
      tabIndex={-1}
    >
      <OfflineBanner className="site-wrap club-offline" writes="refused" />
      <section aria-labelledby="event-title" className="site-wrap live-hero">
        {coverUrl ? (
          <PhotoWash
            className="live-hero__photo"
            image={
              coverUrl.startsWith("/") ? (
                // A photograph from Duna's own library: sized for the
                // screen, loaded first.
                <Image
                  alt={cover?.alt ?? `${event.title}, from the organiser`}
                  className="td-photowash__img"
                  fetchPriority="high"
                  fill
                  loading="eager"
                  preload
                  sizes="(min-width: 1424px) 1296px, 100vw"
                  src={coverUrl}
                />
              ) : (
                // The organiser's own upload: a plain image, loaded first
                // (the frame fixes the ratio, so nothing moves).
                <img
                  alt={cover?.alt ?? `${event.title}, from the organiser`}
                  className="td-photowash__img"
                  decoding="async"
                  fetchPriority="high"
                  loading="eager"
                  src={coverUrl}
                />
              )
            }
            radius="panel"
          >
            <EventStateChip livePhase={livePhase} phase={phase} />
            <SectionHeadline id="event-title" level={1}>
              {event.title}
            </SectionHeadline>
            <p className="live-hero__meta">
              {when.day}, {location?.mode === "online" ? "online" : venueName}
            </p>
            {overLead ? (
              <p className="live-hero__meta" data-event-over={livePhase}>
                {overLead}
              </p>
            ) : null}
          </PhotoWash>
        ) : (
          <Surface
            className="live-hero__photo live-hero__photo--plain"
            variant="golden-hour"
          >
            <div className="live-hero__caption">
              <EventStateChip livePhase={livePhase} phase={phase} />
              <SectionHeadline id="event-title" level={1}>
                {event.title}
              </SectionHeadline>
              <p className="live-hero__meta">
                {when.day}, {location?.mode === "online" ? "online" : venueName}
              </p>
              {overLead ? (
                <p className="live-hero__meta" data-event-over={livePhase}>
                  {overLead}
                </p>
              ) : null}
            </div>
          </Surface>
        )}
      </section>

      {live ? (
        <LiveProvider
          initial={live.snapshot}
          live={phase === "live" && !over}
          slug={event.slug}
          version={live.version}
          viewer={live.viewer}
        >
          {phase === "live" && !over ? (
            <div className="site-wrap live-now-wrap">
              <LiveNowPanel initialTrail={live.leadTrail} />
              <EventSyncNote />
            </div>
          ) : null}
        </LiveProvider>
      ) : null}

      {matchPanel ? (
        <div className="site-wrap live-match-panel">{matchPanel}</div>
      ) : null}

      <div className="site-wrap live-host">
        <ClubMark
          color={organiserColor}
          decorative
          name={organiser}
          size="sm"
        />
        <p>
          Hosted by{" "}
          {event.organizationSlug ? (
            <Link href={`/clubs/${event.organizationSlug}`}>{organiser}</Link>
          ) : (
            organiser
          )}
        </p>
      </div>
      <EventSectionIndex active="overview" event={event} snapshot={snapshot} />

      <section aria-label="At a glance" className="site-wrap live-glance">
        <Rally className="live-glance__copy">
          <p className="site-label event-hero__label">
            <span>{KIND_WORDS[event.kind] ?? "Event"}</span>
          </p>
          <dl className="club-facts">
            <div>
              <dt>When</dt>
              <dd>
                <span>{when.day}</span>
                <span className="club-num">{when.time}</span>
              </dd>
            </div>
            <div>
              <dt>Where</dt>
              <dd>
                {location?.mode === "online" ? "Online" : venueName}
                {location?.address ? (
                  <span className="site-meta">{location.address}</span>
                ) : null}
              </dd>
            </div>
            <div>
              <dt>Entry</dt>
              <dd className="club-num">
                {entry.from ? "From " : ""}
                {entry.price.label}
                {divisions.some((division) => division.teamPrice)
                  ? " per player"
                  : ""}
              </dd>
            </div>
            {totalPool ? (
              <div data-total-prize-pool>
                <dt>
                  {totalPool.projected
                    ? "Total prize pool, projected"
                    : "Total prize pool"}
                </dt>
                <dd className="club-num">{totalPool.amount}</dd>
              </div>
            ) : null}
          </dl>
          {access && isMembersOnly(access.event) ? (
            <div className="live-members-event">
              <MembersOnlyChip />
              <MembersOnlyNote
                club={access.club}
                refusal={extras.entryRefusals?.event}
                rule={access.event}
              />
            </div>
          ) : null}
          {allInNote(entry.price) ? (
            <p className="site-meta">{allInNote(entry.price)}</p>
          ) : null}
          {extras.conditions && phase !== "final" && phase !== "cancelled" ? (
            <div className="event-conditions">
              <span className="site-label">At first serve</span>
              <ConditionsLine
                conditions={extras.conditions.conditions}
                timeZone={event.timezone}
              />
              {extras.conditions.attribution ? (
                <span className="site-meta">
                  {extras.conditions.attribution}
                </span>
              ) : null}
            </div>
          ) : null}
          {action || tickets.length ? (
            <div className="site-actions">
              {action ? (
                <LinkButton
                  className={floats ? "live-inpage-action" : undefined}
                  href={action.href}
                  size="lg"
                  variant="primary"
                >
                  {action.label}
                </LinkButton>
              ) : null}
              {tickets.length ? (
                <LinkButton href="#tickets" size="lg" variant="secondary">
                  Spectator tickets
                </LinkButton>
              ) : null}
              {extras.predictionCount ? (
                <ArrowLink href={`/events/${event.slug}/predictions`}>
                  {`Predictions (${extras.predictionCount})`}
                </ArrowLink>
              ) : null}
            </div>
          ) : null}
          {phase === "cancelled" ? (
            <p className="site-body">
              {organiser} cancelled this event. Anyone registered hears from the
              organiser about refunds.
            </p>
          ) : null}
        </Rally>
      </section>

      {divisions.length > 0 ? (
        <Section
          id="divisions"
          label="Divisions"
          lead="Prices are all-in. Your team's place is confirmed when the team is complete."
          title="Find your division"
        >
          <Rally className="club-grid">
            {divisions.map((division) => (
              <article className="club-card event-division" key={division.id}>
                <span className="club-offering__top">
                  <h3 className="club-card__title">{division.name}</h3>
                  <span className="live-division__chips">
                    {isMembersOnly(divisionRule(access, division.id)) ? (
                      <MembersOnlyChip />
                    ) : null}
                    <Chip
                      kind="status"
                      tone={division.full ? "warning" : "neutral"}
                    >
                      {division.spots}
                    </Chip>
                  </span>
                </span>
                {division.facts.length ? (
                  <p className="site-meta">{division.facts.join(" · ")}</p>
                ) : null}
                {division.waiting ? (
                  <p className="site-meta">Waitlist: {division.waiting}</p>
                ) : null}
                <dl className="event-division__prices">
                  {division.teamPrice ? (
                    <div>
                      <dt>Team</dt>
                      <dd className="club-num">{division.teamPrice.label}</dd>
                    </div>
                  ) : null}
                  {division.playerPrice ? (
                    <div>
                      <dt>Per player</dt>
                      <dd className="club-num">{division.playerPrice.label}</dd>
                    </div>
                  ) : null}
                </dl>
                {prizeOf(extras.prizes, division.id) ? (
                  <p className="live-division__prize" data-division-prize>
                    <span>Prize pool</span>{" "}
                    <strong className="club-num">
                      {prizeMoney(
                        prizeOf(extras.prizes, division.id)!.poolMinor,
                        prizeOf(extras.prizes, division.id)!.currency,
                      )}
                    </strong>
                    {projectedWords(prizeOf(extras.prizes, division.id)!) ? (
                      <span className="site-meta">
                        {" "}
                        {projectedWords(prizeOf(extras.prizes, division.id)!)}
                      </span>
                    ) : null}
                  </p>
                ) : null}
                {access && isMembersOnly(divisionRule(access, division.id)) ? (
                  <MembersOnlyNote
                    club={access.club}
                    refusal={extras.entryRefusals?.divisions[division.id]}
                    rule={divisionRule(access, division.id)!}
                  />
                ) : null}
                {phase === "open" || phase === "waitlist" ? (
                  access &&
                  isMembersOnly(divisionRule(access, division.id)) &&
                  !extras.entryAllowed?.includes(division.id) ? (
                    viewer.signedIn ? null : (
                      <ArrowLink href={division.registerHref}>
                        Members: sign in to{" "}
                        {division.full ? "join the waitlist" : "register"}
                      </ArrowLink>
                    )
                  ) : (
                    <ArrowLink href={division.registerHref}>
                      {division.full ? "Join the waitlist" : "Register"}
                    </ArrowLink>
                  )
                ) : null}
              </article>
            ))}
          </Rally>
        </Section>
      ) : null}

      {prizeList.length > 0 ? (
        <Section
          id="prizes"
          label="Prize money"
          lead={
            totalPool
              ? `Total prize pool ${totalPool.amount}${totalPool.projected ? ", projected: it moves with entries until registration closes" : ""}. Each amount is what one team finishing there takes.`
              : "Each amount is what one team finishing there takes."
          }
          title="Prize money"
        >
          <div className="live-prizes">
            {prizeList.map((prize) => (
              <PrizeTable key={prize.divisionId} prize={prize} />
            ))}
          </div>
        </Section>
      ) : null}

      {entries.length > 0 ? (
        <Section
          id="entries"
          label="Entries"
          lead="Confirmed teams in seed order, then the waitlist. A player shows only with a public adult profile; juniors and private profiles never appear."
          title="The field"
        >
          <div className="event-entries">
            {entries.map((division) => (
              <section
                aria-label={`${division.name} entries`}
                className="club-card event-entries__division"
                key={division.id}
              >
                <h3 className="club-card__title">{division.name}</h3>
                <ol className="event-entries__list">
                  {[...division.confirmed, ...division.waitlisted].map(
                    (team) => (
                      <li className="event-entry" key={team.id}>
                        <span className="club-num event-entry__seed">
                          {team.seed}
                        </span>
                        <span className="event-entry__team">
                          <strong>{team.name}</strong>
                          {team.players.length ? (
                            <span className="site-meta">
                              {team.players.map((player, index) => (
                                <span key={player.href}>
                                  {index > 0 ? " · " : ""}
                                  <Link href={player.href}>{player.name}</Link>
                                </span>
                              ))}
                            </span>
                          ) : null}
                        </span>
                        {team.averageRating ? (
                          <span className="club-num site-meta">
                            {team.averageRating}
                          </span>
                        ) : null}
                        <Chip
                          kind="status"
                          tone={
                            team.status === "waitlisted"
                              ? "warning"
                              : "positive"
                          }
                        >
                          {team.status === "waitlisted"
                            ? "Waitlist"
                            : "Confirmed"}
                        </Chip>
                      </li>
                    ),
                  )}
                </ol>
              </section>
            ))}
          </div>
        </Section>
      ) : null}

      {event.recurrence ? (
        <Section id="season" label="Season" title="League nights">
          <dl className="club-policies">
            <div>
              <dt>How often</dt>
              <dd>
                {event.recurrence.interval === "weekly"
                  ? "Every week"
                  : "Every other week"}
              </dd>
            </div>
            {event.recurrence.days.map((day) => (
              <div key={day.day}>
                <dt>{day.day[0]!.toUpperCase() + day.day.slice(1)}</dt>
                <dd className="club-num">
                  {day.startsAt} – {day.endsAt}
                </dd>
              </div>
            ))}
            <div>
              <dt>Substitutes</dt>
              <dd>
                {event.recurrence.substitutesAllowed
                  ? event.recurrence.substituteApprovalRequired
                    ? "Allowed with the organiser's approval"
                    : "Allowed"
                  : "Not allowed"}
              </dd>
            </div>
          </dl>
        </Section>
      ) : null}

      {tickets.length > 0 ? (
        <Section id="tickets" label="Tickets" title="Come and watch">
          <Rally className="club-grid">
            {tickets.map((ticket) => {
              const price = allInPrice({
                amountMinor: ticket.price.amountMinor,
                currency: ticket.price.currency,
                kind: "ticket",
              });
              const soldOut = ticket.remaining === 0;
              const sales = ticketSalesWords(
                ticket,
                new Date(),
                event.timezone,
              );
              return (
                <article className="club-card club-offering" key={ticket.id}>
                  <span className="club-offering__top">
                    <h3 className="club-card__title">{ticket.name}</h3>
                    {soldOut ? (
                      <Chip kind="status" tone="warning">
                        Sold out
                      </Chip>
                    ) : sales.words ? (
                      <Chip
                        data-ticket-sales={sales.state}
                        kind="status"
                        tone={sales.state === "ended" ? "warning" : "neutral"}
                      >
                        {sales.words}
                      </Chip>
                    ) : null}
                  </span>
                  {ticket.description ? (
                    <p className="site-body">{ticket.description}</p>
                  ) : null}
                  <span className="club-offering__foot">
                    <span className="club-card__price club-num">
                      {priceWords(price)}
                    </span>
                    {!soldOut &&
                    sales.state === "on-sale" &&
                    (phase === "open" || phase === "waitlist") ? (
                      <ArrowLink
                        href={`/checkout/${event.slug}?ticket=${ticket.id}&quantity=1`}
                      >
                        Get tickets
                      </ArrowLink>
                    ) : null}
                  </span>
                </article>
              );
            })}
          </Rally>
        </Section>
      ) : null}

      {event.description || event.shortSummary ? (
        <Section id="about" label="About" title="About this event">
          <ClubWords club={organiser}>
            {plain(event.description ?? event.shortSummary ?? "")}
          </ClubWords>
        </Section>
      ) : null}

      {guests.length > 0 || highlights.length > 0 ? (
        <Section id="guests" label="Highlights" title="More than the matches">
          <Rally className="club-grid">
            {guests.map((guest) => (
              <article className="club-card club-offering" key={guest.id}>
                <span className="site-label">Featured guest</span>
                <h3 className="club-card__title">
                  {guest.personName ?? guest.title}
                </h3>
                {guest.personName && guest.title !== guest.personName ? (
                  <p className="site-meta">{guest.title}</p>
                ) : null}
                {guest.description ? (
                  <p className="site-body">{guest.description}</p>
                ) : null}
                {guest.personPublicPath ? (
                  <ArrowLink href={guest.personPublicPath}>Profile</ArrowLink>
                ) : null}
              </article>
            ))}
            {highlights.map((feature) => (
              <article className="club-card club-offering" key={feature.id}>
                <span className="site-label">
                  {feature.kind === "sponsor" ? "Sponsor" : "Activity"}
                </span>
                <h3 className="club-card__title">{feature.title}</h3>
                {feature.description ? (
                  <p className="site-body">{feature.description}</p>
                ) : null}
              </article>
            ))}
          </Rally>
        </Section>
      ) : null}

      {extras.videos?.length ? (
        <Section id="watch" label="Watch" title="Watch the event">
          <ul className="event-matches" aria-label="Videos">
            {extras.videos.map((video) => (
              <li key={video.id}>
                <Link className="event-match" href={`/watch/${video.id}`}>
                  <Chip kind="status" tone={video.live ? "live" : "neutral"}>
                    {video.live ? "Live" : "Replay"}
                  </Chip>
                  <span>
                    <strong>{video.title}</strong>
                  </span>
                  <Icon name="chevron-right" size="inline" />
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {location?.mode !== "online" ? (
        <Section id="place" label="Place" title={venueName}>
          <PlaceMap
            address={location?.address}
            googlePlaceId={location?.googlePlaceId}
            latitude={location?.latitude}
            longitude={location?.longitude}
            name={venueName}
          />
          {location?.courtNames?.length ? (
            <p className="site-meta">
              Courts: {location.courtNames.join(", ")}
            </p>
          ) : null}
          {extras.nearbyHref ? (
            <ArrowLink href={extras.nearbyHref}>More to play nearby</ArrowLink>
          ) : null}
        </Section>
      ) : null}

      {event.policies?.length ? (
        <Section
          id="policies"
          label="Policies"
          lead={`${organiser}'s own policies, including refunds and weather. Required agreements are signed at checkout.`}
          title="Before you register"
        >
          <div className="club-faq">
            {event.policies.map((policy) => (
              <details key={policy.id}>
                <summary>
                  {policy.title}
                  {policy.required ? (
                    <Chip kind="taxonomy">Signed at checkout</Chip>
                  ) : null}
                </summary>
                <p className="club-policy-text">{plain(policy.markdown)}</p>
              </details>
            ))}
          </div>
        </Section>
      ) : null}

      {event.organizationSlug ? (
        <Section
          id="organiser"
          label="Organiser"
          title={`Hosted by ${organiser}`}
        >
          <div className="club-contact__message">
            {event.organizationSlug ? (
              <ArrowLink href={`/clubs/${event.organizationSlug}`}>
                {organiser} on Duna
              </ArrowLink>
            ) : null}
            {event.organizationSlug ? (
              <LinkButton
                href={actionHref({
                  signedIn: viewer.signedIn,
                  target: `/app/messages?club=${encodeURIComponent(event.organizationSlug)}`,
                })}
                variant="secondary"
              >
                Message the organiser
              </LinkButton>
            ) : null}
          </div>
        </Section>
      ) : null}

      <EventFloatingAction
        entrant={Boolean(live?.viewer.entrant)}
        event={{ slug: event.slug, title: event.title }}
        phase={(snapshot || phase !== "live") && !over ? phase : "final"}
        register={
          action && (phase === "open" || phase === "waitlist")
            ? { label: action.label, href: action.href }
            : undefined
        }
        section="overview"
      />
    </main>
  );
}

/** A Pro Tour event's public summary; the full tour desk stays at `/events/[slug]/tour`. */
export function ProEventSummary({ event }: { readonly event: PublicProEvent }) {
  const liveMatches = event.matches.filter((match) => match.status === "live");
  const champion = event.podium.champion;
  const tour = `/events/${event.slug}/tour`;
  return (
    <main
      className="club-page event-page"
      data-zone={event.live ? "live" : "editorial"}
      id="main"
      tabIndex={-1}
    >
      <section
        aria-labelledby="event-title"
        className="site-wrap club-hero event-hero"
        data-media="none"
      >
        <Rally className="club-hero__copy">
          <p className="site-label event-hero__label">
            <Chip kind="status" tone={event.live ? "live" : "neutral"}>
              {event.live
                ? "Live now"
                : event.status === "completed"
                  ? "Final"
                  : "Pro Tour"}
            </Chip>
          </p>
          <h1 className="club-display" id="event-title">
            {event.name}
          </h1>
          <dl className="club-facts">
            {event.startsOn ? (
              <div>
                <dt>When</dt>
                <dd className="club-num">
                  {event.startsOn}
                  {event.endsOn && event.endsOn !== event.startsOn
                    ? ` – ${event.endsOn}`
                    : ""}
                </dd>
              </div>
            ) : null}
            {event.location ? (
              <div>
                <dt>Where</dt>
                <dd>{event.location}</dd>
              </div>
            ) : null}
            {champion ? (
              <div>
                <dt>Champions</dt>
                <dd>{champion.label}</dd>
              </div>
            ) : null}
          </dl>
          <div className="site-actions">
            <LinkButton href={tour} size="lg" variant="primary">
              Draws, matches and predictions
            </LinkButton>
          </div>
        </Rally>
      </section>
      {liveMatches.length ? (
        <Section id="live" label="Live" title="On court now">
          <ul className="event-matches" aria-label="Matches live now">
            {liveMatches.map((match) => (
              <li key={match.id}>
                <Link
                  className="event-match"
                  href={match.canonicalPath ?? tour}
                >
                  <Chip kind="status" tone="live">
                    Live
                  </Chip>
                  <span>
                    <strong>
                      {match.teamA.label} vs {match.teamB.label}
                    </strong>
                    <span className="site-meta">{match.roundLabel}</span>
                  </span>
                  <Icon name="chevron-right" size="inline" />
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </main>
  );
}
