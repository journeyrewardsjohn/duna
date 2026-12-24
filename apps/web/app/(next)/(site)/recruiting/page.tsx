import "../pages.css";
import "@/components/site/recruiting/recruiting.css";

import {
  Avatar,
  Glass,
  GlassCard,
  Icon,
  PhotoWash,
  SectionHeadline,
  Surface,
} from "@duna/ui/tideline";
import type { Metadata } from "next";
import { ArrowLink, LinkButton } from "@/components/site/link-button";
import { clubSignupHref } from "@/components/site/links";
import { sitePhotos } from "@/components/site/media";
import { siteOgImage } from "@/components/site/og";
import { SitePicture } from "@/components/site/picture";
import { PublicRules } from "@/components/site/recruiting/public-rules";
import {
  recruitingDescription as description,
  recruitingFaqs,
  recruitingTitle as title,
} from "@/components/site/recruiting/recruiting-content";
import {
  collegeRecruitingHref,
  playerRecruitingHref,
} from "@/components/site/recruiting/recruiting-links";
import { Reveal } from "@/components/site/reveal";
import { SiteFab } from "@/components/site/site-fab";
import { absolutePublicUrl, serializeJsonLd } from "@/lib/pro-seo";
import { createPublicCaller } from "@/lib/public-api";

/** The first answer follows the day; every other one is asked for live. */
export const revalidate = 3_600;

const ogImage = siteOgImage({
  title: "Get seen by college coaches.",
  eyebrow: "Recruiting, free on Duna",
  concept: "score",
});

export const metadata: Metadata = {
  title,
  description,
  alternates: {
    canonical: "/recruiting",
    types: { "text/markdown": "/recruiting.md" },
  },
  openGraph: {
    title: `${title} · Duna`,
    description,
    url: "/recruiting",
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

function structuredData() {
  const page = absolutePublicUrl("/recruiting");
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
      },
      {
        "@type": "FAQPage",
        "@id": `${page}#faq`,
        mainEntity: recruitingFaqs.map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: { "@type": "Answer", text: item.answer },
        })),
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
          { "@type": "ListItem", position: 2, name: "Recruiting", item: page },
        ],
      },
    ],
  };
}

const EXAMPLE_COLLEGES = [
  { name: "Harbor State University", level: "NCAA Division I" },
  { name: "Lakeshore University", level: "NCAA Division II" },
  { name: "Mesa Pacific College", level: "NAIA" },
] as const;

const SIDES = [
  {
    id: "players",
    variant: "first-light",
    name: "Players and families",
    points: [
      "One page: class, positions, height, film and grades",
      "Your list of colleges, best first",
      "How many colleges are interested, and who, once the rules allow it",
    ],
    action: { href: playerRecruitingHref, label: "Make your page" },
  },
  {
    id: "clubs",
    variant: "tide",
    name: "Clubs",
    points: [
      "Every player by class, with their top colleges",
      "How strong each player's college interest is",
      "One recruiting contact that college coaches reach first",
    ],
    action: {
      href: clubSignupHref("coach", "month", "recruiting"),
      label: "Set up your club",
    },
  },
  {
    id: "colleges",
    variant: "night-court",
    name: "College coaches",
    points: [
      "Search by class, position, height, state and film",
      "Favorites and lists that your whole staff shares",
      "Upcoming tournaments, ranked by how many of your players are there",
    ],
    action: { href: collegeRecruitingHref, label: "Recruit on Duna" },
  },
] as const;

/**
 * Recruiting (`/recruiting`): the promise beside a sample page; the three
 * sides it serves; the contact dates, live and with their sources; how
 * players are protected; and the questions families ask.
 */
export default async function RecruitingPage() {
  const now = new Date();
  // Seniors change over on August 1, as the associations count.
  const senior = now.getUTCFullYear() + (now.getUTCMonth() >= 7 ? 1 : 0);
  const question = {
    program: "womens-indoor",
    body: "ncaa",
    division: "I",
    gradYear: senior + 1,
  } as const;
  const answer = await createPublicCaller()
    .public.recruiting.rules(question)
    .catch(() => undefined);
  return (
    <main className="site-page-main" id="main" tabIndex={-1}>
      <script
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData()) }}
        type="application/ld+json"
      />
      <section
        aria-labelledby="recruiting-title"
        className="site-wrap site-phero"
        data-stage=""
      >
        <div className="site-phero__copy">
          <SectionHeadline className="td-rise" id="recruiting-title" level={1}>
            Get seen by college coaches.
          </SectionHeadline>
          <p className="site-lead td-rise">
            Put up your page, list the colleges you want, and let coaches see
            where you play next. Beach and indoor, women’s and men’s.
          </p>
          <div className="site-actions td-rise">
            <LinkButton
              className="site-wide-only"
              href={playerRecruitingHref}
              variant="primary"
            >
              Make your page
            </LinkButton>
            <LinkButton href={collegeRecruitingHref} variant="secondary">
              I coach at a college
            </LinkButton>
          </div>
          <p className="site-meta td-rise">
            Free for players, clubs and colleges. Under 18, a parent or guardian
            decides what is shown.
          </p>
        </div>
        <PhotoWash
          className="site-phero__stage site-dayphoto td-rise"
          image={
            <SitePicture
              photo={sitePhotos.indoorServe}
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
                <b>Avery L.</b>
                <span className="site-example">Example</span>
              </p>
              <p className="site-meta">
                Class of {senior + 1}, outside hitter, 6&apos;1&quot;
              </p>
              <ul className="site-recruit-mini">
                {EXAMPLE_COLLEGES.map((college) => (
                  <li key={college.name}>
                    <Avatar
                      decorative
                      kind="club"
                      name={college.name}
                      size="sm"
                    />
                    <span>
                      <b>{college.name}</b>
                      <span className="site-meta">{college.level}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="site-card-foot">
                <span className="td-num">3 colleges interested</span>
              </p>
            </GlassCard>
          </Glass>
        </PhotoWash>
      </section>

      <section aria-labelledby="sides-title" className="site-wrap site-sec">
        <Reveal>
          <SectionHeadline id="sides-title">
            One place for all three sides
          </SectionHeadline>
        </Reveal>
        <Reveal className="site-tools">
          {SIDES.map((side) => (
            <Surface
              as="article"
              className="site-tool site-recruit-side"
              id={side.id}
              key={side.id}
              variant={side.variant}
            >
              <h3 className="site-h3">{side.name}</h3>
              <ul className="site-recruit-points">
                {side.points.map((point) => (
                  <li key={point}>
                    <Icon name="check" size="sm" />
                    {point}
                  </li>
                ))}
              </ul>
              <LinkButton
                href={side.action.href}
                variant={side.id === "colleges" ? "light" : "secondary"}
              >
                {side.action.label}
              </LinkButton>
            </Surface>
          ))}
        </Reveal>
      </section>

      <section
        aria-labelledby="dates-title"
        className="site-wrap site-sec site-recruit-dates"
        id="dates"
      >
        <Reveal>
          <SectionHeadline id="dates-title">
            When may a college contact you?
          </SectionHeadline>
          <p className="site-lead">
            It depends on the program, the division and your class. Pick yours.
          </p>
        </Reveal>
        {answer ? (
          <PublicRules
            answer={answer}
            gradYears={[0, 1, 2, 3, 4].map((step) => senior + step)}
            question={question}
          />
        ) : (
          <p className="site-notice" role="status">
            The contact dates did not load. Refresh the page to try again.
          </p>
        )}
      </section>

      <section aria-labelledby="safe-title" className="site-wrap site-sec">
        <div className="site-g2">
          <Reveal className="site-g2__lead">
            <SectionHeadline id="safe-title">
              Built around the family’s yes.
            </SectionHeadline>
            <ArrowLink href="/safety">How Duna keeps juniors safe</ArrowLink>
          </Reveal>
          <ul className="site-rows site-g2__side">
            {[
              {
                name: "A parent or guardian puts it up",
                body: "A junior can fill in the page. Only a verified guardian can share it.",
              },
              {
                name: "Every college is confirmed by a person",
                body: "No college account sees a player before someone at Duna confirms who runs it.",
              },
              {
                name: "The club comes first",
                body: "Coaches get the club's recruiting contact. Your own details stay private unless you share them.",
              },
              {
                name: "Take it down at any time",
                body: "Pausing the page hides it from every college at once.",
              },
            ].map((item) => (
              <li className="site-row" key={item.name}>
                <span className="site-row__text">
                  <b className="site-h4">{item.name}</b>
                  <span className="site-meta">{item.body}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section
        aria-labelledby="recruiting-faq-title"
        className="site-wrap site-sec"
        id="faq"
      >
        <SectionHeadline id="recruiting-faq-title">
          Good questions
        </SectionHeadline>
        <div className="site-faq">
          {recruitingFaqs.map((item) => (
            <details key={item.question}>
              <summary>
                {item.question}
                <Icon name="plus" size="sm" />
              </summary>
              <p>{item.answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section
        aria-labelledby="recruiting-close-title"
        className="site-wrap site-sec"
      >
        <Surface className="site-closer" variant="golden-hour">
          <SectionHeadline id="recruiting-close-title">
            Your next team might be looking.
          </SectionHeadline>
          <div className="site-actions">
            <LinkButton href={playerRecruitingHref} variant="light">
              Make your page
            </LinkButton>
            <LinkButton href="/recruiting/players" variant="secondary">
              See open listings
            </LinkButton>
          </div>
        </Surface>
      </section>
      <SiteFab href={playerRecruitingHref} label="Make your page" />
    </main>
  );
}
