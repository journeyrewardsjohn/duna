import type { PersonSummary } from "@duna/core";
import { Glass, SectionHeadline, StatusChip, Surface } from "@duna/ui/tideline";
import { localDateOf, parseIsoDate, sunTimes } from "@duna/tideline-core";
import { LaterClubMark } from "@/components/site/kit/later";
import { SiteFab } from "@/components/site/site-fab";
import Link from "@/components/site/site-link";
import { CourtBooking } from "./court-booking";
import type { MapPresence } from "./map-presence";
import type { ResultRow } from "./results";
import { splitClock, weekdayWords } from "./row-words";
import { DEFAULT_DISCOVER_STATE, discoverHref } from "./search-state";
import type { VenuePageData } from "./venue-data";
import { VenueMap } from "./venue-map";

function directionsHref(venue: VenuePageData) {
  if (venue.latitude === undefined || venue.longitude === undefined) {
    return undefined;
  }
  const query = new URLSearchParams({
    api: "1",
    destination: `${venue.latitude},${venue.longitude}`,
  });
  if (venue.googlePlaceId) {
    query.set("destination_place_id", venue.googlePlaceId);
  }
  return `https://www.google.com/maps/dir/?${query.toString()}`;
}

export interface VenueViewProps {
  readonly venue: VenuePageData;
  /** Decided on the server (map-presence.ts). */
  readonly map?: MapPresence;
  /** `/discover` or `/app/discover`: where "Find a game" goes. */
  readonly discoverPath: string;
  /** Signed in (the booking twin) or a visitor (browse, then sign in). */
  readonly booking:
    | { readonly mode: "guest"; readonly defaultLocalStartsAt: string }
    | {
        readonly mode: "player";
        readonly defaultLocalStartsAt: string;
        readonly defaultDurationMinutes?: number;
        readonly bookingSubjects: readonly PersonSummary[];
        readonly suggestedPlayers: readonly PersonSummary[];
        readonly isDunaPlus: boolean;
        readonly initialCheckoutSessionId?: string;
        readonly initialNotice?: string;
        readonly initialCheckoutIntent?: "host";
      };
}

/* ---------------------------------------------------------------- */
/* The light today                                                    */
/* ---------------------------------------------------------------- */

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;

function clockIn(instant: number, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(instant);
}

/** The sun on its arc between sunrise and sunset; null before or after. */
function sunPoint(now: number, sunrise: number, sunset: number) {
  if (now <= sunrise || now >= sunset) return null;
  const share = (now - sunrise) / (sunset - sunrise);
  const angle = Math.PI * (1 - share);
  return {
    x: Math.round(200 + 160 * Math.cos(angle)),
    y: Math.round(160 - 150 * Math.sin(angle)),
  };
}

/** Decoration: the words beside it say the same. */
function SunArc({
  point,
}: {
  readonly point: { x: number; y: number } | null;
}) {
  return (
    <svg
      aria-hidden="true"
      className="vn-sunarc"
      fill="none"
      focusable="false"
      viewBox="0 0 400 180"
    >
      <path className="vn-sunarc__faint" d="M20 160H380" />
      <path
        className="vn-sunarc__faint"
        d="M40 160A160 150 0 0 1 360 160"
        strokeDasharray="2 7"
      />
      {point ? (
        <>
          <path
            className="vn-sunarc__path"
            d={`M40 160A160 150 0 0 1 ${point.x} ${point.y}`}
          />
          <circle className="vn-sunarc__sun" cx={point.x} cy={point.y} r="10" />
        </>
      ) : null}
    </svg>
  );
}

function LightToday({
  venue,
  now,
  lit,
}: {
  readonly venue: VenuePageData;
  readonly now: number;
  readonly lit: boolean;
}) {
  const localDate = parseIsoDate(localDateOf(now, venue.timezone));
  const sun =
    venue.latitude !== undefined && venue.longitude !== undefined && localDate
      ? sunTimes(venue.latitude, venue.longitude, localDate)
      : null;
  const zone = venue.timezone;
  const hour =
    venue.conditions.status === "ready" ? venue.conditions.hour : undefined;
  const point =
    sun?.sunrise != null && sun.sunset != null
      ? sunPoint(now, sun.sunrise, sun.sunset)
      : null;

  let words: string;
  if (!sun || sun.sunset === null || sun.sunrise === null) {
    words = sun
      ? "The sun doesn’t rise and set here today."
      : "We can’t show the sun’s path without this venue’s location.";
  } else if (now >= sun.sunset) {
    words = `The sun went down at ${clockIn(sun.sunset, zone)}.`;
  } else if (sun.goldenHourStart !== null && now < sun.goldenHourStart) {
    words = `Golden hour starts at ${clockIn(sun.goldenHourStart, zone)}. Sunset at ${clockIn(sun.sunset, zone)}.`;
  } else {
    words = `It’s golden hour now. Sunset at ${clockIn(sun.sunset, zone)}.`;
  }
  if (lit) words += " The courts are lit after dark.";

  const chips: string[] = [];
  if (hour?.windSpeedKph !== undefined) {
    const mph = Math.round(hour.windSpeedKph / 1.609344);
    const from =
      hour.windFromDeg !== undefined
        ? ` ${COMPASS[Math.round(hour.windFromDeg / 45) % 8]}`
        : "";
    chips.push(`Wind ${mph} mph${from}`);
  }
  if (hour?.temperatureC !== undefined) {
    chips.push(`${Math.round((hour.temperatureC * 9) / 5 + 32)}°F`);
  }
  if (sun?.sunset != null) chips.push(`Sunset ${clockIn(sun.sunset, zone)}`);

  const weatherMissing = !hour
    ? venue.conditions.status === "not-configured"
      ? "Wind and temperature aren’t shown here yet."
      : "Wind and temperature aren’t available for this venue right now."
    : null;

  return (
    <section aria-labelledby="vn-light" className="vn-sec">
      <Surface className="vn-light" variant="golden-hour">
        <div className="vn-light__copy">
          <h2 className="vn-h2" id="vn-light">
            The light today
          </h2>
          <p>{words}</p>
          {weatherMissing ? <p>{weatherMissing}</p> : null}
          {hour && venue.conditions.attribution ? (
            <p className="vn-light__credit">{venue.conditions.attribution}</p>
          ) : null}
        </div>
        <Glass className="vn-light__pane">
          <SunArc point={point} />
          {chips.length > 0 ? (
            <ul className="site-gchips">
              {chips.map((chip) => (
                <li className="td-num" key={chip}>
                  {chip}
                </li>
              ))}
            </ul>
          ) : null}
        </Glass>
      </Surface>
    </section>
  );
}

/* ---------------------------------------------------------------- */
/* Rows                                                               */
/* ---------------------------------------------------------------- */

/** A game this week: the time largest, then what and how full. */
function WeekRow({ row }: { readonly row: ResultRow }) {
  const start = splitClock(row.time?.split(" to ")[0] ?? "");
  const small = [weekdayWords(row.localDate), start.meridiem]
    .filter(Boolean)
    .join(", ");
  const detail = [row.group?.words, row.price?.label, row.level].filter(
    Boolean,
  );
  return (
    <li className="vn-row">
      {row.live ? (
        <span className="vn-row__when">
          <StatusChip tone="live">Live now</StatusChip>
        </span>
      ) : (
        <span className="vn-row__when td-num">
          {row.startsAt ? (
            <time dateTime={row.startsAt}>{start.clock}</time>
          ) : (
            <span>{start.clock}</span>
          )}
          {small ? <small>{small}</small> : null}
        </span>
      )}
      <span className="vn-row__body">
        <Link className="vn-row__link" href={row.href} prefetch={false}>
          {row.title}
        </Link>
        <span className="vn-row__detail">
          {[row.kindLabel, ...detail].join(" · ")}
        </span>
      </span>
      <span aria-hidden="true" className="vn-row__act">
        {row.live ? "Watch" : row.kind === "open" ? "Join" : "Book"}
      </span>
    </li>
  );
}

function CoachRow({ row }: { readonly row: ResultRow }) {
  const art = row.imageUrl;
  return (
    <li className="vn-row vn-row--person">
      <span className="vn-row__mark">
        {art ? (
          <img alt="" decoding="async" loading="lazy" src={art} />
        ) : (
          <LaterClubMark decorative name={row.title} size={44} />
        )}
      </span>
      <span className="vn-row__body">
        <Link className="vn-row__link" href={row.href} prefetch={false}>
          {row.title}
        </Link>
        {row.place ? <span className="vn-row__detail">{row.place}</span> : null}
      </span>
      <span aria-hidden="true" className="vn-row__act">
        View
      </span>
    </li>
  );
}

/* ---------------------------------------------------------------- */
/* The page                                                           */
/* ---------------------------------------------------------------- */

/**
 * A venue: its photograph across the page (or a quiet First light band
 * with the club's mark), the name alone as the headline, who runs it, then
 * court time when it can be booked online, the light today on Golden hour,
 * the games here this week, coaches, and how to get there.
 */
export function VenueView({
  venue,
  discoverPath,
  booking,
  map = "on",
}: VenueViewProps) {
  const now = Date.now();
  const lit = venue.inventory?.courts.some((court) => court.lit) ?? false;
  const nearHere =
    venue.latitude !== undefined && venue.longitude !== undefined
      ? discoverHref(
          {
            ...DEFAULT_DISCOVER_STATE,
            where: {
              kind: "place",
              label: venue.name,
              latitude: venue.latitude,
              longitude: venue.longitude,
              venueId: venue.id,
            },
            when: { kind: "preset", preset: "week" },
          },
          discoverPath,
        )
      : discoverPath;
  const directions = directionsHref(venue);
  // Tags that repeat the court count say nothing new.
  const tags = venue.tags.filter((tag) => !/^\d+\s+courts?$/i.test(tag));
  const place = venue.address ?? `${venue.city}, ${venue.region}`;
  const courts = `${venue.courtCount} ${venue.courtCount === 1 ? "court" : "courts"}`;
  const lead =
    venue.description ??
    `${courts} in ${venue.city}, ${venue.region}${
      tags.length > 0 ? `. ${tags.join(", ")}` : ""
    }.`;
  const facts = [
    venue.description ? courts : null,
    venue.openNow === true ? "Open now" : null,
    ...(venue.description ? tags : []),
    ...venue.amenities,
  ].filter(Boolean);
  const games = venue.week.flatMap((day) => day.rows);

  return (
    <article className="vn">
      <figure className="vn-photo td-rise">
        {venue.imageUrl ? (
          // The club's own photo, sized so the page never shifts.
          <img
            alt={venue.name}
            decoding="async"
            fetchPriority="high"
            height={540}
            src={venue.imageUrl}
            width={1200}
          />
        ) : (
          <Surface className="vn-photo__none" variant="first-light">
            <LaterClubMark
              decorative
              name={venue.club?.name ?? venue.name}
              size="xl"
            />
            <figcaption className="vn-photo__caption">
              No photos of {venue.name} yet
            </figcaption>
          </Surface>
        )}
      </figure>

      <div className="vn-body" data-book={venue.inventory ? "" : undefined}>
        <header className="vn-head td-rise">
          <SectionHeadline level={1}>{venue.name}</SectionHeadline>
          <p className="site-lead">{lead}</p>
          {venue.club ? (
            <p className="vn-club">
              <LaterClubMark decorative name={venue.club.name} size={28} />
              <span>
                Run by{" "}
                {venue.club.href ? (
                  <Link className="site-lnk" href={venue.club.href}>
                    {venue.club.name}
                  </Link>
                ) : (
                  venue.club.name
                )}
              </span>
            </p>
          ) : null}
        </header>

        {venue.inventory ? (
          <CourtBooking
            defaultLocalStartsAt={booking.defaultLocalStartsAt}
            inventory={venue.inventory}
            {...(booking.mode === "guest"
              ? { guest: true }
              : {
                  bookingSubjects: booking.bookingSubjects,
                  suggestedPlayers: booking.suggestedPlayers,
                  isDunaPlus: booking.isDunaPlus,
                  defaultDurationMinutes: booking.defaultDurationMinutes,
                  initialCheckoutSessionId: booking.initialCheckoutSessionId,
                  initialNotice: booking.initialNotice,
                  initialCheckoutIntent: booking.initialCheckoutIntent,
                })}
          />
        ) : null}

        <LightToday lit={lit} now={now} venue={venue} />

        <section aria-labelledby="vn-week" className="vn-sec" id="on-this-week">
          <h2 className="vn-h2" id="vn-week">
            Games here this week
          </h2>
          {games.length === 0 ? (
            <div className="vn-quiet">
              <p>Nothing is listed here in the next seven days.</p>
              <Link className="site-lnk" href={nearHere}>
                Find a game nearby
              </Link>
            </div>
          ) : (
            <ul className="vn-rows">
              {games.map((row) => (
                <WeekRow key={row.id} row={row} />
              ))}
            </ul>
          )}
        </section>

        {venue.coaches.length > 0 ? (
          <section aria-labelledby="vn-coaches" className="vn-sec">
            <h2 className="vn-h2" id="vn-coaches">
              Coaches here
            </h2>
            <ul className="vn-rows">
              {venue.coaches.map((row) => (
                <CoachRow key={row.id} row={row} />
              ))}
            </ul>
          </section>
        ) : null}

        <section aria-labelledby="vn-there" className="vn-sec vn-there">
          <h2 className="vn-h2" id="vn-there">
            Getting there
          </h2>
          <p className="vn-there__place">{place}</p>
          {facts.length > 0 ? (
            <p className="site-meta">{facts.join(" · ")}</p>
          ) : null}
          <p className="vn-there__links">
            {directions ? (
              <a
                className="site-lnk"
                href={directions}
                rel="noopener"
                target="_blank"
              >
                Get directions
              </a>
            ) : null}
            <a
              className="site-lnk"
              href={`/add-score?where=${encodeURIComponent(venue.name)}`}
            >
              Played here? Add your score
            </a>
          </p>
          {venue.latitude !== undefined && venue.longitude !== undefined ? (
            <VenueMap
              id={venue.id}
              latitude={venue.latitude}
              longitude={venue.longitude}
              name={venue.name}
              presence={map}
            />
          ) : null}
        </section>
      </div>
      {venue.inventory ? null : (
        <SiteFab href={nearHere} icon="find" label="Find a game nearby" />
      )}
    </article>
  );
}
