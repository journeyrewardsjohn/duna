import "../pages.css";

import {
  MEMBERSHIP_PLAN_IDS,
  MEMBERSHIP_PLANS,
  ORGANIZATION_PLAN_IDS,
  ORGANIZATION_PLANS,
} from "@duna/core";
import { WEBSITE_MONTHLY_PRICE_MINOR } from "@duna/api/website-billing";
import {
  Glass,
  GlassCard,
  Icon,
  SectionHeadline,
  Surface,
} from "@duna/ui/tideline";
import type { Metadata } from "next";
import Link from "@/components/site/site-link";
import { legalIndex } from "@/components/legal/legal-library";
import { LaterFeeCalculator } from "@/components/site/deferred";
import { LinkButton } from "@/components/site/link-button";
import { clubSignupHref, siteLinks } from "@/components/site/links";
import { siteOgImage } from "@/components/site/og";
import {
  ClubPlans,
  IntervalSwitch,
  PlayerPlans,
  PricingInterval,
} from "@/components/site/pricing/plan-cards";
import {
  dollars,
  feeFacts,
  processingTerms,
} from "@/components/site/pricing/pricing-data";
import { Reveal } from "@/components/site/reveal";
import { SiteFab } from "@/components/site/site-fab";
import { absolutePublicUrl, serializeJsonLd } from "@/lib/pro-seo";

const title = "Pricing · Duna";
const description =
  "Plans for clubs, coaches and players, and where every dollar of a booking goes. Free to start on both sides of the net.";
const ogImage = siteOgImage({
  title: "Free to start, on both sides of the net.",
  eyebrow: "Pricing",
  concept: "price",
});

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: {
    canonical: "/pricing",
    types: { "text/markdown": "/pricing.md" },
  },
  openGraph: {
    title,
    description,
    url: "/pricing",
    siteName: "Duna",
    type: "website",
    images: [{ url: ogImage, width: 1200, height: 630, alt: "Duna pricing" }],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: [ogImage],
  },
};

/** The documents whose terms the prices depend on. */
const TERMS = ["fees-and-premium", "duna-pay", "hq-terms"] as const;

/**
 * Prices are drafts until the owner approves the terms that go with them:
 * the notice shows while any of those documents is a draft (the legal
 * index's status). The fee policy has a version
 * (`ORGANIZATION_FEE_POLICY_VERSION`) but no "final" mark yet, so the legal
 * status is the switch.
 */
function termsAreDraft(): boolean {
  const documents = legalIndex().documents;
  return TERMS.some(
    (slug) =>
      documents.find((document) => document.slug === slug)?.status !==
      "in-effect",
  );
}

interface Faq {
  readonly question: string;
  readonly answer: string;
}

function faqs(): readonly Faq[] {
  const processing = processingTerms();
  const free = ORGANIZATION_PLANS.coach;
  return [
    {
      question: "Is Duna free for players?",
      answer: `Yes. Finding games, booking, keeping score and your Sand Rating are free. Card payments for bookings carry a ${feeFacts.serviceFee} Duna service fee, shown with the total before you pay, unless you have Duna Premium.`,
    },
    {
      question: "What does Duna Premium add?",
      answer: `No service fee on eligible bookings, more uploaded video and live hours each month, and your full Sand Rating history. Premium is ${feeFacts.premiumMonthly} a month or ${feeFacts.premiumYearly} a year; Premium+ is ${feeFacts.premiumPlusMonthly} a month or ${feeFacts.premiumPlusYearly} a year. It renews until you cancel, and you can cancel online at any time.`,
    },
    {
      question: "Can a solo coach use the Free plan?",
      answer: `Yes. ${free.name} has every feature, with no monthly fee and a ${feeFacts.freeClubFee} fee on what you sell, plus card or bank processing.`,
    },
    {
      question: "Who pays card processing?",
      answer: `The club, out of the booking price: about ${processing.card} for a card online, ${processing.bank} for a bank payment. The player’s total never grows because of it.`,
    },
    {
      question: "When do clubs get paid?",
      answer:
        "Money for a sale is released once the payment has settled and the club has delivered what it sold (a session that has taken place, for example). Duna then pays it out within 3 business days on the daily schedule, the default. Weekly and monthly schedules are slower by the club’s choice.",
    },
    {
      question: "Is the club website included?",
      answer: `The club website is an add-on at ${dollars(WEBSITE_MONTHLY_PRICE_MINOR)} a month.`,
    },
  ];
}

function structuredData(list: readonly Faq[]) {
  const page = absolutePublicUrl("/pricing");
  const offer = (name: string, priceMinor: number, href: string) => ({
    "@type": "Offer",
    name,
    price: (priceMinor / 100).toFixed(2),
    priceCurrency: "USD",
    url: href,
  });
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Product",
        "@id": `${page}#duna-hq`,
        name: "Duna HQ",
        description: "Software to run a volleyball club or coaching business.",
        brand: { "@type": "Brand", name: "Duna" },
        offers: ORGANIZATION_PLAN_IDS.map((id) =>
          offer(
            ORGANIZATION_PLANS[id].productName,
            ORGANIZATION_PLANS[id].monthlyPriceMinor,
            clubSignupHref(id),
          ),
        ),
      },
      {
        "@type": "Product",
        "@id": `${page}#duna-premium`,
        name: "Duna Premium",
        description:
          "Player membership: no service fee on bookings and more video.",
        brand: { "@type": "Brand", name: "Duna" },
        offers: MEMBERSHIP_PLAN_IDS.filter((id) => id !== "free").map((id) =>
          offer(
            `Duna ${MEMBERSHIP_PLANS[id].name}`,
            MEMBERSHIP_PLANS[id].monthlyPriceMinor,
            absolutePublicUrl(siteLinks.premium),
          ),
        ),
      },
      {
        "@type": "FAQPage",
        "@id": `${page}#faq`,
        mainEntity: list.map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: { "@type": "Answer", text: item.answer },
        })),
      },
    ],
  };
}

/**
 * Pricing (`/pricing`, the approved site board): the promise centred on
 * white with the Monthly / Yearly switch; the three club plans side by side
 * from the plan table (Free on First light with the one dark button); the
 * club website add-on; where every dollar of a booking goes, as the real fee
 * calculator in a white card framed in glass on Tide; then the player plans
 * and a short FAQ with only true answers. A notice says the terms are drafts
 * until they are in effect.
 */
export default function PricingPage() {
  const list = faqs();
  const draft = termsAreDraft();
  const startFree = clubSignupHref("coach", "month", "pricing");
  return (
    <main className="site-page-main" id="main" tabIndex={-1}>
      <script
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(structuredData(list)),
        }}
        type="application/ld+json"
      />
      <PricingInterval>
        <section
          aria-labelledby="pricing-title"
          className="site-wrap site-phero"
          id="plans"
        >
          <div className="site-phero__copy">
            <SectionHeadline className="td-rise" id="pricing-title" level={1}>
              Free to start, on both sides of the net.
            </SectionHeadline>
            <p className="site-lead td-rise">
              Clubs and coaches start on Free and pay a fee only on what they
              sell. Players can stay free or add Premium.
            </p>
            <div className="td-rise">
              <IntervalSwitch />
            </div>
          </div>
          <div className="site-phero__below td-rise">
            <ClubPlans />
            <p className="site-row site-row--top">
              <Icon name="layout" size="nav" />
              <span className="site-row__text">
                <b>Club website add-on</b>
                <span className="site-meta">
                  Your club’s own site, in step with your schedule
                </span>
              </span>
              <span className="site-row__price">
                <span className="td-num">
                  {dollars(WEBSITE_MONTHLY_PRICE_MINOR)}
                </span>{" "}
                <small>a month</small>
              </span>
            </p>
            {draft ? (
              <div className="site-notice" role="note">
                <Icon name="info" size="control" />
                <p>
                  These are Duna’s prices today. Our updated fee terms are still
                  in draft.{" "}
                  <Link href="/legal/fees-and-premium">
                    Read the draft fee terms
                  </Link>
                  .
                </p>
              </div>
            ) : null}
          </div>
        </section>

        <section
          aria-labelledby="fees-title"
          className="site-wrap site-sec"
          id="fees"
        >
          <Surface className="site-panel site-panel--top" variant="tide">
            <Reveal className="site-panel__copy">
              <SectionHeadline id="fees-title">
                Where every dollar of a booking goes.
              </SectionHeadline>
              <p className="site-lead">
                Two fees and a processing cost can touch a booking. Each has one
                payer, and the player sees their total before paying.
              </p>
              <ul className="site-points">
                <li>
                  The club pays Duna a share of what it sells:{" "}
                  <span className="td-num">{feeFacts.freeClubFee}</span> on{" "}
                  {ORGANIZATION_PLANS.coach.name},{" "}
                  <span className="td-num">{feeFacts.clubFee}</span> on{" "}
                  {ORGANIZATION_PLANS["small-club"].name},{" "}
                  {ORGANIZATION_PLANS.club.defaultCommissionBps === 0
                    ? "none"
                    : feeFacts.scaleFee}{" "}
                  on {ORGANIZATION_PLANS.club.name}.
                </li>
                <li>
                  The player pays a{" "}
                  <span className="td-num">{feeFacts.serviceFee}</span> service
                  fee on card payments, shown with the total. None with Premium.
                </li>
                <li>
                  Processing is an estimate the club bears: card{" "}
                  {processingTerms().card}; bank {processingTerms().bank}.
                </li>
              </ul>
            </Reveal>
            <Glass className="site-panel__side site-calc-frame" variant="frame">
              <GlassCard>
                <LaterFeeCalculator />
              </GlassCard>
            </Glass>
          </Surface>
        </section>

        <section
          aria-labelledby="players-title"
          className="site-wrap site-sec"
          id="players"
        >
          <div className="site-g2">
            <Reveal>
              <SectionHeadline id="players-title">For players</SectionHeadline>
            </Reveal>
            <div className="site-g2__side">
              <PlayerPlans />
              <div className="site-actions">
                <LinkButton href={siteLinks.signUp} variant="secondary">
                  Join free
                </LinkButton>
                <Link className="site-lnk" href={siteLinks.premium}>
                  Get Premium
                </Link>
              </div>
              <div className="site-faq" id="faq">
                <h3 className="site-h4">Questions, answered</h3>
                {list.map((item) => (
                  <details key={item.question}>
                    <summary>
                      <span>{item.question}</span>
                      <Icon name="plus" size="nav" />
                    </summary>
                    <p>{item.answer}</p>
                  </details>
                ))}
              </div>
            </div>
          </div>
        </section>
      </PricingInterval>
      <SiteFab href={startFree} label="Start free" />
    </main>
  );
}
