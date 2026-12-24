import "../pages.css";
import "../depth.css";

import { ORGANIZATION_PLAN_IDS, ORGANIZATION_PLANS } from "@duna/core";
import {
  Glass,
  Icon,
  type IconName,
  PhotoWash,
  SectionHeadline,
  Surface,
} from "@duna/ui/tideline";
import type { Metadata } from "next";
import Image from "next/image";
import { Chapter, ChapterStage, NightChapter } from "@/components/site/chapter";
import { ConceptGameFill } from "@/components/site/concepts/club-concepts";
import {
  LaterConceptBracket,
  LaterConceptCourts,
  LaterConceptLeague,
  LaterConceptLesson,
  LaterConceptPayout,
  LaterConceptRoster,
  LaterConceptShop,
  LaterConceptTeams,
} from "@/components/site/deferred";
import Link from "@/components/site/site-link";
import { LinkButton } from "@/components/site/link-button";
import { clubSignupHref, siteLinks } from "@/components/site/links";
import { sitePhotos } from "@/components/site/media";
import { siteOgImage } from "@/components/site/og";
import { ownerContent } from "@/components/site/owner-content";
import { OwnerSlot } from "@/components/site/page-parts";
import { SitePicture } from "@/components/site/picture";
import {
  dollars,
  organizationFeeLine,
} from "@/components/site/pricing/pricing-data";
import { Reveal } from "@/components/site/reveal";
import { SiteFab } from "@/components/site/site-fab";
import { absolutePublicUrl, serializeJsonLd } from "@/lib/pro-seo";
import beachEliteSite from "@/public/site/club-site-beach-elite.webp";

const title = "Run your volleyball club";
const description =
  "Run leagues, tournaments, programs, tryouts, lessons, court time, memberships, gear and payments in one place, with a club website that stays in step. Start free.";
const ogImage = siteOgImage({
  title: "Run the whole club from one place.",
  eyebrow: "For clubs and coaches",
  concept: "club",
});

export const metadata: Metadata = {
  title,
  description,
  alternates: {
    canonical: "/run-your-club",
    types: { "text/markdown": "/run-your-club.md" },
  },
  openGraph: {
    title: `${title} · Duna`,
    description,
    url: "/run-your-club",
    siteName: "Duna",
    type: "website",
    images: [{ url: ogImage, width: 1200, height: 630, alt: title }],
  },
  twitter: {
    card: "summary_large_image",
    title: `${title} · Duna`,
    description,
    images: [ogImage],
  },
};

const free = ORGANIZATION_PLANS.coach;

function structuredData() {
  const page = absolutePublicUrl("/run-your-club");
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${page}#webpage`,
        url: page,
        name: "Run your volleyball club on Duna",
        description,
        inLanguage: "en-US",
        isPartOf: { "@id": `${absolutePublicUrl("/")}#website` },
        encoding: {
          "@type": "MediaObject",
          encodingFormat: "text/markdown",
          contentUrl: absolutePublicUrl("/run-your-club.md"),
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Duna",
            item: absolutePublicUrl("/"),
          },
          {
            "@type": "ListItem",
            position: 2,
            name: "For clubs",
            item: page,
          },
        ],
      },
    ],
  };
}

const feature = (key: string) => `/run-your-club/features/${key}`;

/** The chapters below, in order: the jump chips and the home page link here. */
const JOBS = [
  ["Leagues", "leagues"],
  ["Tournaments", "tournaments"],
  ["Tryouts and teams", "tryouts"],
  ["Programs", "programs"],
  ["Private lessons", "lessons"],
  ["Court time", "court-time"],
  ["Memberships and gear", "memberships"],
  ["Payments", "payments"],
  ["Your website", "website"],
] as const;

/** What else Duna runs around the court, each with what is true today. */
const MORE: ReadonlyArray<{
  readonly id: string;
  readonly icon: IconName;
  readonly name: string;
  readonly body: string;
  readonly href?: string;
  readonly status: "Live today" | "In build";
}> = [
  {
    id: "team",
    icon: "coach",
    name: "Staff and roles",
    body: "Coach profiles, availability, hours and pay, with access that fits each job.",
    href: feature("team-management"),
    status: "Live today",
  },
  {
    id: "people",
    icon: "member-card",
    name: "Players and parents",
    body: "One profile for each player, with the household, goals and attendance behind it.",
    href: feature("people"),
    status: "Live today",
  },
  {
    id: "check-in",
    icon: "pass",
    name: "Check-in",
    body: "Check players in from Duna Pro as they arrive, and take a payment courtside.",
    href: siteLinks.forCoaches,
    status: "Live today",
  },
  {
    id: "messaging",
    icon: "message",
    name: "Messaging",
    body: "Message a team, a league or one family by app, email or text. Guardian rules are checked at send.",
    href: feature("messaging"),
    status: "Live today",
  },
  {
    id: "waivers",
    icon: "waiver",
    name: "Waivers and safety",
    body: "Versioned waivers signed by the right adult, and guardian controls for every minor.",
    href: feature("safety-privacy"),
    status: "Live today",
  },
  {
    id: "video",
    icon: "film",
    name: "Coach video",
    body: "Film a session, flag the moments that matter and share them with the player.",
    href: feature("coach-video"),
    status: "Live today",
  },
  {
    id: "marketing",
    icon: "layout",
    name: "Marketing",
    body: "Audiences built from real bookings, and messages you approve before they send.",
    href: feature("marketing"),
    status: "Live today",
  },
  {
    id: "concierge",
    icon: "thread",
    name: "Concierge",
    body: "One inbox for every message to the club.",
    status: "In build",
  },
];

const STEPS = [
  {
    title: "Create your club",
    body: "Name, colour and logo, or a two-letter monogram.",
  },
  {
    title: "Add courts and sessions",
    body: "Open play, clinics, leagues and court time.",
  },
  {
    title: "Connect Duna Pay",
    body: "Verify once, then get paid out on your schedule.",
  },
] as const;

/**
 * For clubs (`/run-your-club`): the promise on white with a game filling on
 * a photograph, then every job a club does as its own chapter: the words on
 * white and, beside them, the live object that job produces on glass (a
 * table that re-sorts, a bracket that advances, a tryout list that becomes
 * teams). Tournaments and tryouts sit on a full-width Night court the page
 * dissolves into. Then a club's own site in a browser, the rest of the week
 * as a plain list with an honest status each, three steps to opening, a slot
 * for a real club's result (renders nothing until supplied) and the close on
 * Golden hour with the plans' prices from the plan table. Every number in a
 * concept is an example and is marked as one.
 */
export default function RunYourClubPage() {
  const startFree = clubSignupHref("coach", "month", "run-your-club");
  return (
    <main className="site-page-main" id="main" tabIndex={-1}>
      <script
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData()) }}
        type="application/ld+json"
      />
      <section aria-labelledby="clubs-title" className="site-wrap site-hero">
        <div className="site-hero__head">
          <SectionHeadline className="td-rise" id="clubs-title" level={1}>
            Run the whole club from one place.
          </SectionHeadline>
          <div className="site-hero__aside td-rise">
            <p className="site-lead">
              Leagues, tournaments, programs, tryouts, lessons, court time,
              memberships and gear, paid through Duna Pay and sold on a website
              that stays in step. For beach and indoor.
            </p>
            <div className="site-actions">
              <LinkButton
                className="site-wide-only"
                href={startFree}
                variant="primary"
              >
                Start your club free
              </LinkButton>
              <LinkButton href={siteLinks.talkToUs} variant="secondary">
                Talk to us
              </LinkButton>
            </div>
            <p className="site-meta">
              {free.name} plan:{" "}
              <span className="td-num">{dollars(free.monthlyPriceMinor)}</span>{" "}
              a month,{" "}
              {organizationFeeLine(free.defaultCommissionBps).toLowerCase()},
              plus card processing.{" "}
              <Link className="site-lnk" href={siteLinks.pricing}>
                See pricing
              </Link>
            </p>
          </div>
        </div>
        <PhotoWash
          className="site-hero__photo site-hero__photo--tall td-rise"
          image={
            <SitePicture
              photo={sitePhotos.indoorLeagueNight}
              priority
              sizes="(max-width: 1360px) 100vw, 1296px"
            />
          }
          radius="panel"
          wash="full"
        >
          <ConceptGameFill />
        </PhotoWash>
      </section>

      <section
        aria-labelledby="runs-title"
        className="site-wrap site-sec"
        id="features"
      >
        <Reveal className="site-section__head site-section__head--row">
          <SectionHeadline id="runs-title">
            Every job, one login.
          </SectionHeadline>
          <p className="site-lead">
            What a club does every week is built in, on one schedule, one member
            list and one set of books.
          </p>
        </Reveal>
        <Reveal as="ul" className="dp-index">
          {JOBS.map(([label, anchor]) => (
            <li key={anchor}>
              <a href={`#${anchor}`}>{label}</a>
            </li>
          ))}
        </Reveal>
      </section>

      <Chapter
        anchor="leagues"
        facts={[
          {
            name: "Registration.",
            body: "Sign up full teams, or build rosters from players who join alone.",
          },
          {
            name: "The season.",
            body: "Dates, rounds, divisions and courts in one schedule. When weather moves a night, everyone gets the new time.",
          },
          {
            name: "Standings.",
            body: "Accepted results update records and the table on their own.",
          },
          {
            name: "Substitutions.",
            body: "Roster changes stay with the match they affect.",
          },
        ]}
        id="leagues-title"
        lead="Open registration, schedule the season across your courts and let the results keep the table."
        links={[{ href: feature("leagues"), label: "How leagues work" }]}
        stage={
          <ChapterStage surface="tide">
            <LaterConceptLeague />
          </ChapterStage>
        }
        title="The league runs itself. You run the night."
      />

      <NightChapter>
        <Chapter
          anchor="tournaments"
          bare
          facts={[
            {
              name: "Entries.",
              body: "Divisions, team or player pricing, capacity, waitlists and members-only entry.",
            },
            {
              name: "Waivers.",
              body: "Signed by the right adult before anyone steps on the sand.",
            },
            {
              name: "Game day.",
              body: "Scores, courts and brackets update on every phone as points are called.",
            },
            {
              name: "Results.",
              body: "Verified results go to each player’s record.",
            },
          ]}
          flip
          id="tournaments-title"
          lead="Set the divisions, pools and brackets and take entries before the day. On the day the event page goes live and the bracket fills in as scores are called."
          links={[
            { href: feature("events"), label: "How events work" },
            { href: siteLinks.events, label: "See events on Duna" },
          ]}
          stage={
            <ChapterStage surface="none">
              <LaterConceptBracket />
            </ChapterStage>
          }
          title="Run the tournament. Everyone follows it live."
        />
        <Chapter
          anchor="tryouts"
          bare
          facts={[
            {
              name: "Sign-ups and attendance.",
              body: "Every athlete registered, and who came each day.",
            },
            {
              name: "Coach scores.",
              body: "Scores and private notes that only staff can see.",
            },
            {
              name: "Team builder.",
              body: "Drag athletes into teams, preview the reveal, then publish it now or schedule it.",
            },
          ]}
          id="tryouts-title"
          lead="Take sign-ups, mark who came, score what you saw and build balanced teams by dragging names. Families see the result when you publish it."
          stage={
            <ChapterStage surface="none">
              <LaterConceptTeams />
            </ChapterStage>
          }
          title="From tryout to team, in one afternoon."
        />
      </NightChapter>

      <Chapter
        anchor="programs"
        facts={[
          {
            name: "Rosters.",
            body: "Capacity, the waitlist and who has paid, on one list.",
          },
          {
            name: "Billing.",
            body: "One payment, installments or a membership benefit.",
          },
          {
            name: "Practice plans.",
            body: "Timed blocks across courts, built from your drill library.",
          },
          {
            name: "The season.",
            body: "Phases, competitions and travel on the same calendar.",
          },
        ]}
        flip
        id="programs-title"
        lead="Clinics, camps and seasons, each with a roster, a waitlist and a practice plan for every session."
        links={[
          {
            href: feature("products/services"),
            label: "Programs and services",
          },
          { href: feature("training"), label: "Practice plans and drills" },
        ]}
        stage={
          <ChapterStage photo={sitePhotos.indoorTeamTalk} place="start">
            <LaterConceptRoster />
          </ChapterStage>
        }
        title="Programs that fill, bill and plan themselves."
      />

      <Chapter
        anchor="lessons"
        facts={[
          {
            name: "Availability.",
            body: "Coaches, courts, durations and blackout dates decide what can be booked.",
          },
          {
            name: "Checkout.",
            body: "A single lesson, a pack of credits or a membership benefit.",
          },
          {
            name: "Courtside.",
            body: "Check players in, take a payment and write private session notes from a phone.",
          },
        ]}
        id="lessons-title"
        lead="Each coach sets when they are free. Players pick a time and pay, and the lesson is on the coach’s day in Duna Pro."
        links={[
          { href: feature("products/services"), label: "How lessons work" },
          { href: siteLinks.forCoaches, label: "Duna Pro for coaches" },
        ]}
        stage={
          <ChapterStage photo={sitePhotos.indoorLesson}>
            <LaterConceptLesson />
          </ChapterStage>
        }
        title="Private lessons that book themselves."
      />

      <Chapter
        anchor="court-time"
        facts={[
          {
            name: "Who can book.",
            body: "Open each court to anyone, to members, to chosen memberships or to staff only.",
          },
          {
            name: "Rates and rules.",
            body: "Hours, increments, notice, buffers and cancellation terms for each court.",
          },
          {
            name: "Found by players.",
            body: "Open hours appear in Duna’s search and on the map, where players nearby look for a court.",
          },
        ]}
        flip
        id="court-time-title"
        lead="Ask Duna watches what fills and what doesn’t, and suggests the change. Nothing happens until you approve it."
        links={[{ href: feature("venues"), label: "How courts work" }]}
        stage={
          <ChapterStage surface="golden-hour">
            <LaterConceptCourts />
          </ChapterStage>
        }
        title="An empty court at seven? Fill it."
      >
        <p className="site-meta" id="ask-duna">
          Ask Duna proposes changes across the club, from a new session to a
          price. You approve every one.
        </p>
      </Chapter>

      <Chapter
        anchor="memberships"
        facts={[
          {
            name: "Memberships.",
            body: "Member-only courts, schedules and priority windows, billed monthly or up front.",
          },
          {
            name: "Passes and credits.",
            body: "A balance players spend on sessions, with every redemption listed.",
          },
          {
            name: "Gear.",
            body: "Apparel and equipment with sizes, stock by location, and pick-up or shipping.",
          },
          {
            name: "The member card.",
            body: "One card for every member, in the app and in the phone’s wallet.",
          },
        ]}
        id="memberships-title"
        lead="Everything you sell sits in one catalogue, and every purchase lands on the member’s card."
        links={[
          { href: feature("products/plans"), label: "Memberships and passes" },
          {
            href: feature("products/goods-equipment"),
            label: "Gear and equipment",
          },
        ]}
        stage={
          <ChapterStage surface="tide">
            <LaterConceptShop />
          </ChapterStage>
        }
        title="Sell memberships, passes and gear in one shop."
      />

      <Chapter
        anchor="payments"
        facts={[
          {
            name: "Paid at booking.",
            body: "Cards and bank payments, taken when a player books.",
          },
          {
            name: "Payouts.",
            body: "Once a payment has settled and the session has taken place, the money is paid out within 3 business days.",
          },
          {
            name: "Refunds and credits.",
            body: "Refunds, retries and credit balances sit beside the original order.",
          },
          {
            name: "Reports.",
            body: "Revenue by product, event, court and coach.",
          },
        ]}
        flip
        id="payments-title"
        lead="Duna Pay collects for every booking, sale and entry. Each total opens to the orders behind it."
        links={[
          { href: feature("money"), label: "How Duna Pay works" },
          { href: siteLinks.pricing, label: "See the fees" },
        ]}
        stage={
          <ChapterStage surface="night-court">
            <LaterConceptPayout />
          </ChapterStage>
        }
        title="Every dollar, traced to what earned it."
      />

      <Chapter
        anchor="website"
        facts={[
          {
            name: "Always current.",
            body: "Sessions, coaches and prices come from what you set in Duna.",
          },
          {
            name: "One sign-in.",
            body: "Players use the same Duna account on your site and in the app.",
          },
          {
            name: "Book and pay.",
            body: "Lessons, credit packs and memberships check out through Duna Pay.",
          },
        ]}
        id="website-title"
        lead="Every club gets a site that stays in step with its schedule. Want your own design? Build it your way and let Duna run the sign-in, the booking and the checkout behind it, the way our own academy does."
        links={[
          { href: feature("marketing"), label: "Club sites and marketing" },
        ]}
        stage={
          <ChapterStage surface="golden-hour">
            <Glass as="figure" className="dp-browser" variant="frame">
              <div className="dp-browser__bar">
                <i aria-hidden="true" />
                <i aria-hidden="true" />
                <i aria-hidden="true" />
                <a
                  className="dp-browser__url"
                  href="https://beta.beachelite.org"
                  rel="noopener"
                >
                  beta.beachelite.org
                </a>
              </div>
              <span className="dp-browser__shot">
                <Image
                  alt="The Beach Elite Volleyball Academy home page: a player in the air over the sand, with buttons to book a lesson and buy credit packs."
                  fill
                  placeholder="blur"
                  sizes="(max-width: 1100px) 100vw, 1040px"
                  src={beachEliteSite}
                />
              </span>
              <figcaption>
                <ul className="dp-browser__notes">
                  <li>Coaches from Duna</li>
                  <li>Lessons booked in Duna</li>
                  <li>Paid with Duna Pay</li>
                </ul>
              </figcaption>
            </Glass>
          </ChapterStage>
        }
        status="Editing your site by asking is in build"
        stack
        title="A website that sells what you run."
      />

      <section
        aria-labelledby="more-title"
        className="site-wrap site-sec"
        id="more"
      >
        <Reveal>
          <SectionHeadline id="more-title">
            And everything around the court.
          </SectionHeadline>
        </Reveal>
        <Reveal as="ul" className="site-mods dp-more">
          {MORE.map((module) => (
            <li className="site-mod" id={module.id} key={module.id}>
              <Icon name={module.icon} size="nav" />
              <div>
                <h3 className="site-h4">
                  {module.href ? (
                    <Link href={module.href}>{module.name}</Link>
                  ) : (
                    module.name
                  )}
                </h3>
                <p className="site-meta">{module.body}</p>
              </div>
              <span
                className="site-mod__status"
                data-build={module.status === "In build" ? "" : undefined}
              >
                {module.status}
              </span>
            </li>
          ))}
        </Reveal>
      </section>

      <section
        aria-labelledby="start-title"
        className="site-wrap site-sec"
        id="start"
      >
        <Reveal>
          <SectionHeadline id="start-title">
            Open for bookings in three steps
          </SectionHeadline>
        </Reveal>
        <Reveal as="ol" className="site-steps" rally>
          {STEPS.map((step) => (
            <li key={step.title}>
              <h3 className="site-h3">{step.title}</h3>
              <p>{step.body}</p>
            </li>
          ))}
        </Reveal>
      </section>

      <OwnerSlot>
        {ownerContent.clubResult ? (
          <section aria-label="A club on Duna" className="site-wrap site-sec">
            <figure className="site-quote">
              <blockquote>{ownerContent.clubResult.text}</blockquote>
              <figcaption>{ownerContent.clubResult.attribution}</figcaption>
            </figure>
          </section>
        ) : null}
      </OwnerSlot>

      <section
        aria-labelledby="close-title"
        className="site-wrap site-sec"
        id="plans"
      >
        <Surface className="site-closer" variant="golden-hour">
          <SectionHeadline id="close-title">
            Open your club this week.
          </SectionHeadline>
          <p>
            {ORGANIZATION_PLAN_IDS.map((id, index) => {
              const plan = ORGANIZATION_PLANS[id];
              const last = index === ORGANIZATION_PLAN_IDS.length - 1;
              return (
                <span key={id}>
                  {index === 0 ? "" : last ? " or " : ", "}
                  <span>{plan.name}</span>{" "}
                  <span className="td-num">
                    {dollars(plan.monthlyPriceMinor)}
                  </span>
                </span>
              );
            })}{" "}
            a month.
          </p>
          <LinkButton href={startFree} variant="light">
            Start your club free
          </LinkButton>
        </Surface>
      </section>
      <SiteFab href={startFree} label="Start free" />
    </main>
  );
}
