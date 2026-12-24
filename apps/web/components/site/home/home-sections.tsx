import { ORGANIZATION_PLANS } from "@duna/core";
import type { DiscoveryMapItem } from "@duna/api/discovery-search";
import {
  Glass,
  GlassCard,
  Icon,
  type IconName,
  PhotoWash,
  SectionHeadline,
  StatusChip,
  Surface,
} from "@duna/ui/tideline";
import Image from "next/image";
import Link from "@/components/site/site-link";
import { NightChapter } from "../chapter";
import { LaterLiveScoreLoop, LaterSunArcLoop } from "../deferred";
import { ArrowLink, LinkButton } from "../link-button";
import { siteLinks } from "../links";
import { sitePhotos } from "../media";
import { SitePicture } from "../picture";
import { dollars, percent } from "../pricing/pricing-data";
import { Reveal } from "../reveal";
import { SearchCard } from "../search/search-card";
import { SearchFab } from "../search/search-fab";
import { DEFAULT_SEARCH, discoveryHref } from "../search/search-query";

/* ------------------------------------------------------------------ */
/* Hero                                                                */
/* ------------------------------------------------------------------ */

/**
 * The first screen: the brand line alone on white, one photograph, and the
 * search docked on the photograph in a glass frame. Everything is in the
 * first paint; the headline and photograph only travel into place.
 */
export function HomeHero() {
  return (
    <section aria-labelledby="home-title" className="site-wrap site-hero">
      <div className="site-hero__head">
        <SectionHeadline className="td-rise" id="home-title" level={1}>
          Meet you at the net.
        </SectionHeadline>
        <p className="site-lead td-rise">
          Find a game tonight, book a court for the weekend or join a clinic.
          Beach and indoor volleyball near you, in one place.
        </p>
      </div>
      {/* The dock sits over the photograph, outside its clipped frame, so
          the pickers can open below it. */}
      <div className="site-hero__stage td-rise" data-glass-ground="">
        <PhotoWash
          className="site-hero__photo"
          image={
            <SitePicture
              photo={sitePhotos.beachToIndoor}
              priority
              sizes="(max-width: 1360px) 100vw, 1296px"
            />
          }
          radius="panel"
          wash="foot"
        />
        <Glass className="site-hero__dock" variant="frame">
          <GlassCard className="site-hero__card">
            <SearchCard />
          </GlassCard>
        </Glass>
      </div>
      <SearchFab />
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Coming up                                                           */
/* ------------------------------------------------------------------ */

/** What a card shows: a public session or event on Duna, as listed. */
export interface RailSession {
  readonly id: string;
  readonly title: string;
  readonly place: string;
  readonly href: string;
  readonly startsAt: string;
  readonly kind: string;
  readonly imageUrl?: string;
  readonly live?: boolean;
  readonly spotsRemaining?: number;
  readonly level?: string;
  readonly price?: { amountMinor: number; currency: string };
}

const MAX_RAIL = 4;

/** The next public sessions on Duna, soonest first (no invented examples). */
export function railSessions(
  items: ReadonlyArray<DiscoveryMapItem>,
  now: Date = new Date(),
): RailSession[] {
  return items
    .filter(
      (item) =>
        item.entityType === "event" &&
        item.startsAt !== undefined &&
        (item.live === true || Date.parse(item.startsAt) >= now.getTime()),
    )
    .sort(
      (left, right) => Date.parse(left.startsAt!) - Date.parse(right.startsAt!),
    )
    .slice(0, MAX_RAIL)
    .map((item) => ({
      id: item.id,
      title: item.title,
      place: item.subtitle,
      href: item.href,
      startsAt: item.startsAt!,
      kind: item.kind,
      imageUrl: item.imageUrl,
      live: item.live,
      spotsRemaining: item.spotsRemaining,
      level: item.level,
      price: item.price,
    }));
}

const when = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function priceText(price: RailSession["price"]) {
  if (!price) return null;
  if (price.amountMinor === 0) return "Free";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: price.currency.toUpperCase(),
    maximumFractionDigits: price.amountMinor % 100 === 0 ? 0 : 2,
  }).format(price.amountMinor / 100);
}

/** The library photograph that stands in when a listing has none of its own. */
const LIBRARY = "/media/event-library/duna-event-";
function cardArt(session: RailSession): string {
  if (session.imageUrl) return session.imageUrl;
  const kind = session.kind;
  const name =
    kind === "tournament" || kind === "league"
      ? "sunrise-tournament"
      : kind === "clinic" || kind === "training" || kind === "private-lesson"
        ? "elite-clinic"
        : kind === "court-rental"
          ? "court-rental"
          : "golden-hour-pickup";
  return `${LIBRARY}${name}.webp`;
}

function spotsText(session: RailSession): string {
  if (session.spotsRemaining === undefined) {
    return session.level ?? "Open to book";
  }
  if (session.spotsRemaining === 0) return "Full";
  return `${session.spotsRemaining} ${session.spotsRemaining === 1 ? "place" : "places"} left`;
}

/** One listed game, clinic or event: its photograph, when, what and where. */
export function SessionCard({ session }: { readonly session: RailSession }) {
  const price = priceText(session.price);
  const art = cardArt(session);
  return (
    <Link className="site-gcard" href={session.href}>
      <PhotoWash
        className="site-gcard__photo"
        image={
          art.startsWith("/") ? (
            // Duna's own library: sized for the card by the optimiser.
            <Image
              alt=""
              fill
              sizes="(max-width: 899px) 248px, 25vw"
              src={art}
            />
          ) : (
            // The organiser's own upload: a plain lazy image in a fixed frame.
            <img alt="" decoding="async" loading="lazy" src={art} />
          )
        }
        ratio="4 / 5"
        wash="none"
      />
      <span className="site-gcard__when">
        {session.live ? (
          <StatusChip tone="live">Live</StatusChip>
        ) : (
          <span className="site-photo-chip td-num">
            {when.format(new Date(session.startsAt))}
          </span>
        )}
      </span>
      <span className="site-gcard__text">
        <span className="site-h4">{session.title}</span>
        <span className="site-gcard__place">{session.place}</span>
        <span className="site-gcard__foot">
          <span>{spotsText(session)}</span>
          {price ? <span className="td-num">{price}</span> : null}
        </span>
      </span>
    </Link>
  );
}

/**
 * What is on next: the soonest public sessions listed on Duna as photo
 * cards (a rail on phones, four across on desktop). With none listed, one
 * quiet panel offers to add a court and a score.
 */
export function ComingUp({ sessions }: { readonly sessions: RailSession[] }) {
  return (
    <section aria-labelledby="rail-title" className="site-wrap site-sec">
      <Reveal className="site-sec__row">
        <SectionHeadline id="rail-title">Coming up on Duna</SectionHeadline>
        <ArrowLink href={siteLinks.findGame}>See every game</ArrowLink>
      </Reveal>
      {sessions.length > 0 ? (
        <ul
          aria-label="Games coming up, scroll sideways"
          className="site-cardrail"
          tabIndex={0}
        >
          {sessions.map((session) => (
            <li key={session.id}>
              <SessionCard session={session} />
            </li>
          ))}
        </ul>
      ) : (
        <Surface className="site-nothing" variant="first-light">
          <p>
            <strong>No open games are listed yet.</strong> Played somewhere? Add
            the court and your score, and it starts here.
          </p>
          <ArrowLink href={siteLinks.addScore}>Add a court and score</ArrowLink>
        </Surface>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Golden hour: book a court                                           */
/* ------------------------------------------------------------------ */

const courtsHref = discoveryHref({ ...DEFAULT_SEARCH, what: ["court"] });
const coachesHref = discoveryHref({ ...DEFAULT_SEARCH, what: ["coach"] });

/**
 * Booking by the light: the sun travels the last hour of its arc while a
 * court is picked and booked for it (`SunArcLoop`; the server renders it at
 * rest, 4:15 with the court booked).
 */
export function GoldenHourBand() {
  return (
    <section aria-labelledby="light-title" className="site-wrap site-sec">
      <Surface className="site-panel" variant="golden-hour">
        <Reveal className="site-panel__copy">
          <SectionHeadline id="light-title">
            Book the last hour of light.
          </SectionHeadline>
          <p className="site-lead">
            Every court shows its free hours and when golden hour starts, so you
            can pick the good one.
          </p>
          <LinkButton href={courtsHref} variant="light">
            Find a court
          </LinkButton>
        </Reveal>
        <LaterSunArcLoop />
      </Surface>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Three ways onto the court                                           */
/* ------------------------------------------------------------------ */

const WAYS = [
  {
    title: "Join a game",
    body: "Open play and pickup that still needs players, by level and by time.",
    link: "Find a game",
    href: siteLinks.findGame,
    photo: sitePhotos.indoorHighFives,
  },
  {
    title: "Book a court",
    body: "Free hours at public and club courts, with the light and the wind for each.",
    link: "Find a court",
    href: courtsHref,
    photo: sitePhotos.courtRental,
  },
  {
    title: "Train with a coach",
    body: "Private lessons, small groups and clinics, booked in the same place.",
    link: "Find a coach",
    href: coachesHref,
    photo: sitePhotos.indoorLesson,
  },
] as const;

export function ThreeWays() {
  return (
    <section aria-labelledby="ways-title" className="site-wrap site-sec">
      <Reveal>
        <SectionHeadline id="ways-title">
          Three ways onto the court
        </SectionHeadline>
      </Reveal>
      <Reveal as="ul" className="site-three" rally>
        {WAYS.map((way) => (
          <li key={way.title}>
            <Link className="site-way" href={way.href}>
              <PhotoWash
                image={
                  <SitePicture
                    photo={way.photo}
                    sizes="(max-width: 899px) 100vw, 33vw"
                  />
                }
                ratio="4 / 3"
                wash="none"
              />
              <span className="site-way__text">
                <span className="site-h3">{way.title}</span>
                <span className="site-way__body">{way.body}</span>
                <span className="site-lnk">{way.link}</span>
              </span>
            </Link>
          </li>
        ))}
      </Reveal>
      <p className="site-sec__after">
        Played somewhere Duna doesn’t know yet?{" "}
        <Link className="site-lnk" href={siteLinks.addScore}>
          Add the court and your score
        </Link>
      </p>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Night court: live events, and the rest of your game in the app      */
/* ------------------------------------------------------------------ */

const IN_THE_APP: ReadonlyArray<{
  readonly icon: IconName;
  readonly title: string;
  readonly body: string;
}> = [
  {
    icon: "search",
    title: "Find a match",
    body: "Games near you that still need players, by level and by time. Join and pay in two taps.",
  },
  {
    icon: "score",
    title: "Track every match",
    body: "Keep score on your phone or your watch. Results both sides confirm move your Duna Rating.",
  },
  {
    icon: "court",
    title: "Book a court",
    body: "Free hours at public and club courts, with the light and the wind for each.",
  },
  {
    icon: "tournament",
    title: "Enter a tournament",
    body: "Register with your partner, then follow your pool, your court and your next match on the day.",
  },
];

/**
 * The page's change of light: white dissolves into a full-width Night
 * court. A live match whose score moves as points are called, then what the
 * app does for a player, each on its own pane of glass.
 */
export function LiveBand() {
  return (
    <NightChapter>
      <section aria-labelledby="live-title" className="site-panel">
        <Reveal className="site-panel__copy">
          <SectionHeadline id="live-title">
            Follow every point from the sand.
          </SectionHeadline>
          <p className="site-lead">
            On event day a tournament page goes live. Scores, courts and
            brackets update as points are called.
          </p>
          <LinkButton className="site-btn-glass" href={siteLinks.events}>
            See events
          </LinkButton>
        </Reveal>
        <LaterLiveScoreLoop />
      </section>
      <section aria-labelledby="app-title" className="dp-approw" id="app">
        <Reveal className="site-sec__row">
          <SectionHeadline id="app-title">
            Your whole game, in one app.
          </SectionHeadline>
          <ArrowLink href={siteLinks.apps}>See the Duna app</ArrowLink>
        </Reveal>
        <Reveal as="ul" className="dp-quad" rally>
          {IN_THE_APP.map((item) => (
            <li key={item.title}>
              <Glass>
                <Icon name={item.icon} size="nav" />
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </Glass>
            </li>
          ))}
        </Reveal>
      </section>
    </NightChapter>
  );
}

/* ------------------------------------------------------------------ */
/* First light: the door for clubs and coaches                         */
/* ------------------------------------------------------------------ */

/** What a club runs on Duna: each opens its chapter on the clubs page. */
const CLUB_JOBS = [
  ["Leagues", "leagues"],
  ["Tournaments", "tournaments"],
  ["Programs", "programs"],
  ["Tryouts and teams", "tryouts"],
  ["Private lessons", "lessons"],
  ["Court time", "court-time"],
  ["Memberships and gear", "memberships"],
  ["Payments", "payments"],
  ["Your website", "website"],
] as const;

export function ClubsDoor() {
  const free = ORGANIZATION_PLANS.coach;
  return (
    <section
      aria-labelledby="clubs-title"
      className="site-wrap site-sec"
      id="clubs"
    >
      <Surface className="site-panel" variant="first-light">
        <Reveal className="site-panel__copy">
          <SectionHeadline id="clubs-title">
            Run a club, or coach?
          </SectionHeadline>
        </Reveal>
        <div className="site-panel__side site-door">
          <p className="site-lead">
            Duna runs your leagues, tournaments, programs, tryouts, lessons,
            court time, shop and payments, so your time goes to the sand. The{" "}
            {free.name} plan is{" "}
            <span className="td-num">{dollars(free.monthlyPriceMinor)}</span> a
            month with a{" "}
            <span className="td-num">{percent(free.defaultCommissionBps)}</span>{" "}
            fee on what you sell.
          </p>
          <ul aria-label="What a club runs on Duna" className="dp-index">
            {CLUB_JOBS.map(([label, anchor]) => (
              <li key={anchor}>
                <Link href={`${siteLinks.forClubs}#${anchor}`}>{label}</Link>
              </li>
            ))}
          </ul>
          <div className="site-actions">
            <LinkButton href={siteLinks.forClubs} variant="secondary">
              For clubs
            </LinkButton>
            <LinkButton href={siteLinks.forCoaches} variant="secondary">
              For coaches
            </LinkButton>
            <Link className="site-lnk" href={siteLinks.pricing}>
              See pricing
            </Link>
          </div>
        </div>
      </Surface>
    </section>
  );
}
