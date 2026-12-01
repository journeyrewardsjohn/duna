import "../pages.css";

import { ORGANIZATION_PLAN_IDS, ORGANIZATION_PLANS } from "@duna/core";
import {
  CrestMark,
  Glass,
  GlassCard,
  Icon,
  type IconName,
  PhotoWash,
  SectionHeadline,
  Surface,
} from "@duna/ui/tideline";
import type { Metadata } from "next";
import type { CSSProperties } from "react";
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

const title = "Run your volleyball club";
const description =
  "Bookings, programs, memberships, payments, staff and your club website in one place, for beach and indoor. Start on Free and move up as you grow.";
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

/** What Duna runs for a club, each with what is true today. */
const MODULES: ReadonlyArray<{
  readonly id: string;
  readonly icon: IconName;
  readonly name: string;
  readonly body: string;
  readonly status: "Live today" | "In build";
}> = [
  {
    id: "bookings",
    icon: "schedule",
    name: "Bookings",
    body: "Courts, sessions and open play, booked and paid in one step.",
    status: "Live today",
  },
  {
    id: "programs",
    icon: "clinic",
    name: "Programs",
    body: "Clinics, leagues and camps with rosters and waitlists.",
    status: "Live today",
  },
  {
    id: "memberships",
    icon: "member-card",
    name: "Memberships",
    body: "One card for every member, with passes on the back.",
    status: "Live today",
  },
  {
    id: "payments",
    icon: "pay",
    name: "Duna Pay",
    body: "Every booking and payout, on the schedule you choose.",
    status: "Live today",
  },
  {
    id: "team",
    icon: "coach",
    name: "Team",
    body: "Every session has a coach, and staff see their own day.",
    status: "Live today",
  },
  {
    id: "website",
    icon: "layout",
    name: "Website",
    body: "Your club’s site, in step with your schedule. Editing it by asking is in build.",
    status: "Live today",
  },
  {
    id: "concierge",
    icon: "thread",
    name: "Concierge",
    body: "One inbox for every message to the club.",
    status: "In build",
  },
  {
    id: "ask-duna",
    icon: "message",
    name: "Ask Duna",
    body: "Proposes changes. You approve every one.",
    status: "Live today",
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
 * For clubs (`/run-your-club`, the approved site board): the promise on
 * white, a photograph of a team with one example game card in a glass frame,
 * the eight jobs as a plain list with an honest status each, Ask Duna as a
 * conversation on glass over Night court, three steps to opening, a slot for
 * a real club's result (renders nothing until supplied) and the close on
 * Golden hour with the plans' prices from the plan table.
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
              Bookings, programs, memberships, payments and your website, for
              beach and indoor. Ask Duna proposes, and you approve every change.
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
              photo={sitePhotos.communityHuddle}
              priority
              sizes="(max-width: 1360px) 100vw, 1296px"
            />
          }
          radius="panel"
          wash="full"
        >
          <Glass className="site-gamecard" variant="frame">
            <GlassCard>
              <p className="site-card-head">
                <b>
                  Open doubles, Thu <span className="td-num">6:30 PM</span>
                </b>
                <span className="site-example">Example</span>
              </p>
              <p className="site-meta">Intermediate, 3 of 4 places taken</p>
              <div
                aria-hidden="true"
                className="site-capbar"
                style={{ "--site-cap": "75%" } as CSSProperties}
              >
                <i />
              </div>
              <p className="site-card-foot">
                <span>Collected</span>
                <b className="td-num">$36 of $48</b>
              </p>
            </GlassCard>
          </Glass>
        </PhotoWash>
      </section>

      <section
        aria-labelledby="runs-title"
        className="site-wrap site-sec"
        id="features"
      >
        <Reveal>
          <SectionHeadline id="runs-title">
            Every job, one login.
          </SectionHeadline>
        </Reveal>
        <Reveal as="ul" className="site-mods">
          {MODULES.map((module) => (
            <li className="site-mod" id={module.id} key={module.id}>
              <Icon name={module.icon} size="nav" />
              <div>
                <h3 className="site-h4">{module.name}</h3>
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

      <section aria-labelledby="ask-title" className="site-wrap site-sec">
        <Surface className="site-panel" variant="night-court">
          <Reveal className="site-panel__copy">
            <SectionHeadline id="ask-title">
              Ask Duna proposes. You approve.
            </SectionHeadline>
            <p className="site-lead">
              It watches what fills and what doesn’t, and suggests the change.
              Nothing happens until you say so.
            </p>
          </Reveal>
          <Glass className="site-panel__side site-convo">
            <p className="site-card-head">
              <b className="site-convo__who">
                <CrestMark className="site-convo__crest" /> Ask Duna
              </b>
              <span className="site-example">Example</span>
            </p>
            <p className="site-bubble">
              Thursday open play has filled for four weeks. Add a second court
              at <span className="td-num">7:30 PM</span>?
            </p>
            <ul aria-label="Your answers" className="site-gchips">
              <li>Approve</li>
              <li data-quiet="">Not now</li>
            </ul>
          </Glass>
        </Surface>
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
