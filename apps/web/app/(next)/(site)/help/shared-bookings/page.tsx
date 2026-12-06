import "../../pages.css";

import {
  SHARED_BOOKING_RULES_DESCRIPTION,
  SHARED_BOOKING_RULES_PATH,
  SHARED_BOOKING_RULES_TITLE,
  sharedBookingRules,
} from "@duna/core";
import type { Metadata } from "next";
import Link from "@/components/site/site-link";
import { EditorialPage } from "@/components/site/editorial";
import { siteOgImage } from "@/components/site/og";
import { serializeJsonLd } from "@/lib/pro-seo";

const ogImage = siteOgImage({
  title: "Share the court. Know the rules.",
  eyebrow: "Help",
  concept: "club",
});

export const metadata: Metadata = {
  title: SHARED_BOOKING_RULES_TITLE,
  description: SHARED_BOOKING_RULES_DESCRIPTION,
  alternates: {
    canonical: SHARED_BOOKING_RULES_PATH,
    types: { "text/markdown": `${SHARED_BOOKING_RULES_PATH}.md` },
  },
  openGraph: {
    title: SHARED_BOOKING_RULES_TITLE,
    description: SHARED_BOOKING_RULES_DESCRIPTION,
    url: SHARED_BOOKING_RULES_PATH,
    siteName: "Duna",
    type: "website",
    images: [
      {
        url: ogImage,
        width: 1200,
        height: 630,
        alt: SHARED_BOOKING_RULES_TITLE,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: SHARED_BOOKING_RULES_TITLE,
    description: SHARED_BOOKING_RULES_DESCRIPTION,
    images: [ogImage],
  },
};

/**
 * Duna's rules for shared court bookings, join requests and open matches
 * (`/help/shared-bookings`). The words come from `sharedBookingRules()` in
 * @duna/core, the same source as the in-app sheets and Ask Duna, with the
 * defaults a club may change.
 */
export default function SharedBookingRulesPage() {
  const sections = sharedBookingRules();
  const faq = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: sections.flatMap((section) =>
      section.questions.map((item) => ({
        "@type": "Question",
        name: item.question,
        acceptedAnswer: { "@type": "Answer", text: item.answer },
      })),
    ),
  };
  return (
    <EditorialPage
      id="shared-bookings-title"
      lead="Who pays what and by when, what the booking owner is responsible for, how to ask to join a match, and when an open match keeps its court. Times and limits marked as defaults can be changed by a club; the booking always shows the exact ones that apply."
      title="Share the court. Know the rules."
    >
      {sections.map((section) => (
        <section aria-labelledby={`rules-${section.id}`} key={section.id}>
          <h2 id={`rules-${section.id}`}>{section.title}</h2>
          {section.questions.map((item) => (
            <div key={item.question}>
              <h3>{item.question}</h3>
              <p>{item.answer}</p>
            </div>
          ))}
        </section>
      ))}
      <p>
        Refunds and cancellations follow each club&apos;s own policy and{" "}
        <Link className="site-lnk" href="/legal/booking-and-refunds">
          Booking and refunds
        </Link>
        . Your booking in Duna always shows the live state: who has paid, the
        deadline and what happens next.
      </p>
      <script
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(faq) }}
        type="application/ld+json"
      />
    </EditorialPage>
  );
}
