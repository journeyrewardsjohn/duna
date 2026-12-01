import "../pages.css";

import {
  Glass,
  GlassCard,
  PhotoWash,
  SectionHeadline,
  Surface,
} from "@duna/ui/tideline";
import type { Metadata } from "next";
import { AppStoreLink } from "@/components/site/apps/store-link";
import { ArrowLink, LinkButton } from "@/components/site/link-button";
import { clubSignupHref, siteLinks } from "@/components/site/links";
import { sitePhotos } from "@/components/site/media";
import { siteOgImage } from "@/components/site/og";
import { ownerContent } from "@/components/site/owner-content";
import { OwnerSlot } from "@/components/site/page-parts";
import { SitePicture } from "@/components/site/picture";
import { Reveal } from "@/components/site/reveal";
import { SiteFab } from "@/components/site/site-fab";
import { absolutePublicUrl, serializeJsonLd } from "@/lib/pro-seo";

const title = "Duna Pro for coaches";
const description =
  "Your coaching day in your pocket: today's sessions with the wind for each court, practice plans drawn on a court, a scorer, and getting paid.";
const ogImage = siteOgImage({
  title: "Your coaching day, in your pocket.",
  eyebrow: "Duna Pro, for coaches",
  concept: "coach",
});

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: {
    canonical: "/coaches",
    types: { "text/markdown": "/coaches.md" },
  },
  openGraph: {
    title,
    description,
    url: "/coaches",
    siteName: "Duna",
    type: "website",
    images: [{ url: ogImage, width: 1200, height: 630, alt: title }],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: [ogImage],
  },
};

function structuredData() {
  const page = absolutePublicUrl("/coaches");
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${page}#webpage`,
        url: page,
        name: title,
        description,
        inLanguage: "en-US",
        isPartOf: { "@id": `${absolutePublicUrl("/")}#website` },
        mainEntity: { "@id": `${page}#app` },
      },
      {
        "@type": "MobileApplication",
        "@id": `${page}#app`,
        name: "Duna Pro",
        applicationCategory: "SportsApplication",
        operatingSystem: "iOS",
        description:
          "For coaches and club staff: the day with the conditions, the plan, the roster, the scorer, and getting paid.",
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
          { "@type": "ListItem", position: 2, name: "For coaches", item: page },
        ],
      },
    ],
  };
}

const PRO_FEATURES = [
  {
    name: "Today",
    body: "Your sessions, who is coming, and the conditions for each court.",
  },
  {
    name: "The plan",
    body: "Practice plans from your drill library, block by block.",
  },
  { name: "The roster", body: "Who is booked, who has paid, who is new." },
  { name: "The scorer", body: "Keep score on your phone or your watch." },
  {
    name: "Getting paid",
    body: "Every booking and payout, on the schedule you choose.",
  },
] as const;

const DAY = [
  { time: "7:00 AM", what: "Private lesson", state: "Paid" },
  { time: "8:00 AM", what: "Small group, Court 3", state: "3 of 4" },
  { time: "5:00 PM", what: "Clinic, defence", state: "9 of 12" },
] as const;

/** A drill on a court, drawn in line. Decoration: the words beside it say it. */
function DrillArt() {
  return (
    <svg
      aria-hidden="true"
      className="site-drill"
      fill="none"
      focusable="false"
      viewBox="0 0 320 200"
    >
      <g className="site-drill__court">
        <rect height="168" width="280" x="20" y="16" />
        <path d="M160 8V192" strokeDasharray="3 5" />
      </g>
      <path
        className="site-drill__run"
        d="M176 64C220 52 232 88 244 130"
        strokeDasharray="5 6"
      />
      <path className="site-drill__ball" d="M240 132C210 100 196 88 186 84" />
      <circle className="site-drill__solid" cx="172" cy="66" r="8" />
      <circle className="site-drill__solid" cx="248" cy="138" r="8" />
      <circle className="site-drill__open" cx="182" cy="88" r="8" />
      <circle className="site-drill__open" cx="80" cy="70" r="8" />
      <circle className="site-drill__open" cx="96" cy="136" r="8" />
    </svg>
  );
}

/**
 * For coaches (`/coaches`, the approved site board): Duna Pro, the coach's
 * app. The promise on white beside a coaching photograph with the day's
 * sessions in a glass-framed card; the three tools side by side, one surface
 * each (the plan in line on First light, the score on Night court, the
 * payout on Tide); the app and where to get it; and the close on Golden hour.
 */
export default function CoachesPage() {
  const signup = clubSignupHref("coach", "month", "coaches");
  return (
    <main className="site-page-main" id="main" tabIndex={-1}>
      <script
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData()) }}
        type="application/ld+json"
      />
      <section
        aria-labelledby="coaches-title"
        className="site-wrap site-phero"
        data-stage=""
      >
        <div className="site-phero__copy">
          <SectionHeadline className="td-rise" id="coaches-title" level={1}>
            Your coaching day, in your pocket.
          </SectionHeadline>
          <p className="site-lead td-rise">
            Your sessions, who’s coming and the conditions on each court. Get
            paid when the session is played. Coach on your own or inside a club.
          </p>
          <div className="site-actions td-rise">
            <LinkButton
              className="site-wide-only"
              href={signup}
              variant="primary"
            >
              Start coaching on Duna
            </LinkButton>
            <LinkButton href="#app" variant="secondary">
              Get the Duna Pro app
            </LinkButton>
          </div>
          <p className="site-meta td-rise">
            Free to start: no monthly fee, a fee only on what you sell.
          </p>
        </div>
        <PhotoWash
          className="site-phero__stage site-dayphoto td-rise"
          image={
            <SitePicture
              photo={sitePhotos.eliteClinic}
              priority
              sizes="(max-width: 899px) 100vw, 40vw"
            />
          }
          radius="panel"
          wash="full"
        >
          <Glass className="site-daycard" variant="frame">
            <GlassCard>
              <p className="site-card-head">
                <b>Today</b>
                <span className="site-example">Example</span>
              </p>
              <p className="site-meta td-num">
                9 mph SW, 64°F, golden hour 4:15 PM
              </p>
              <ul className="site-kv td-num">
                {DAY.map((row) => (
                  <li key={row.time}>
                    <b>{row.time}</b>
                    <span>{row.what}</span>
                    <span>{row.state}</span>
                  </li>
                ))}
              </ul>
            </GlassCard>
          </Glass>
        </PhotoWash>
      </section>

      <section aria-labelledby="tools-title" className="site-wrap site-sec">
        <Reveal>
          <SectionHeadline id="tools-title">
            The tools, built for the sand
          </SectionHeadline>
        </Reveal>
        <Reveal className="site-tools">
          <Surface
            as="article"
            className="site-tool"
            id="plan"
            variant="first-light"
          >
            <h3 className="site-h3">The plan</h3>
            <p>
              Build a session from timed blocks, on one court or several, from
              your own drill library.
            </p>
            <div className="site-tool__art">
              <DrillArt />
            </div>
            <p className="site-meta">
              Plans are live today. Animated drill scenes are in build.
            </p>
          </Surface>
          <Surface
            as="article"
            className="site-tool"
            id="scorer"
            variant="night-court"
          >
            <h3 className="site-h3">The scorer</h3>
            <p>Keep score on your phone or your watch.</p>
            <Glass className="site-tool__art">
              <dl className="site-score site-score--big">
                <div>
                  <dt>Your side</dt>
                  <dd className="td-num">18</dd>
                </div>
                <div data-trailing="">
                  <dt>Them</dt>
                  <dd className="td-num" data-dim="">
                    16
                  </dd>
                </div>
              </dl>
            </Glass>
          </Surface>
          <Surface as="article" className="site-tool" id="paid" variant="tide">
            <h3 className="site-h3">Getting paid</h3>
            <p>Every booking and payout, on the schedule you choose.</p>
            <Glass className="site-tool__art" variant="frame">
              <GlassCard>
                <p className="site-card-head">
                  <span className="site-meta">Next payout</span>
                  <span className="site-example">Example</span>
                </p>
                <p className="site-payfig td-num">$412.00</p>
                <ul className="site-kv">
                  <li>
                    <span>Private lesson</span>
                    <span>Paid</span>
                  </li>
                  <li>
                    <span>Small group</span>
                    <span>New</span>
                  </li>
                </ul>
              </GlassCard>
            </Glass>
          </Surface>
        </Reveal>
      </section>

      <section
        aria-labelledby="pro-app-title"
        className="site-wrap site-sec"
        id="app"
      >
        <div className="site-g2">
          <Reveal className="site-g2__lead">
            <SectionHeadline id="pro-app-title">
              Duna Pro: the whole day, one app.
            </SectionHeadline>
            <div className="site-actions">
              <AppStoreLink app="dunaPro" />
              <ArrowLink href={siteLinks.apps}>Both Duna apps</ArrowLink>
            </div>
          </Reveal>
          <ul className="site-rows site-g2__side">
            {PRO_FEATURES.map((feature) => (
              <li className="site-row" key={feature.name}>
                <span className="site-row__text">
                  <b className="site-h4">{feature.name}</b>
                  <span className="site-meta">{feature.body}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <OwnerSlot>
        {ownerContent.coachQuote ? (
          <section aria-label="A coach on Duna" className="site-wrap site-sec">
            <figure className="site-quote">
              <blockquote>{ownerContent.coachQuote.text}</blockquote>
              <figcaption>{ownerContent.coachQuote.attribution}</figcaption>
            </figure>
          </section>
        ) : null}
      </OwnerSlot>

      <section
        aria-labelledby="coach-close-title"
        className="site-wrap site-sec"
      >
        <Surface className="site-closer" variant="golden-hour">
          <SectionHeadline id="coach-close-title">
            Coach your first session this week.
          </SectionHeadline>
          <LinkButton href={signup} variant="light">
            Start coaching on Duna
          </LinkButton>
        </Surface>
      </section>
      <SiteFab href={signup} label="Start coaching" />
    </main>
  );
}
