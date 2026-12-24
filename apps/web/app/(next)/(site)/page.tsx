import { DUNA_LEGAL_ENTITY } from "@duna/core/legal-documents";
import "./depth.css";

import type { Metadata } from "next";
import { log } from "@duna/observability";
import {
  ClubsDoor,
  ComingUp,
  GoldenHourBand,
  HomeHero,
  LiveBand,
  type RailSession,
  railSessions,
  ThreeWays,
} from "@/components/site/home/home-sections";
import { absolutePublicUrl, serializeJsonLd } from "@/lib/pro-seo";
import { createPublicCaller } from "@/lib/public-api";

/** Rebuilt every five minutes, so the rail stays current while the page is static. */
export const revalidate = 300;

const title = "Duna · Beach and indoor volleyball near you";
const description =
  "Find a game tonight, book a court for the weekend or join a clinic. Beach and indoor volleyball near you; clubs and coaches run bookings, payments and programs on Duna.";

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: "/", types: { "text/markdown": "/index.md" } },
  openGraph: {
    title,
    description,
    url: "/",
    siteName: "Duna",
    type: "website",
  },
  twitter: { card: "summary_large_image", title, description },
};

async function loadRail(): Promise<RailSession[]> {
  try {
    const discovery = await createPublicCaller().public.discoveryMap();
    return railSessions(discovery.items);
  } catch (error) {
    // The rail shows its empty state; the page still renders.
    log.warn("site.home.rail.unavailable", {
      error: error instanceof Error ? error.name : "unknown",
    });
    return [];
  }
}

function structuredData() {
  const home = absolutePublicUrl("/");
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${home}#organization`,
        name: "Duna",
        legalName: DUNA_LEGAL_ENTITY.name,
        email: DUNA_LEGAL_ENTITY.email,
        address: {
          "@type": "PostalAddress",
          streetAddress: DUNA_LEGAL_ENTITY.street,
          addressLocality: DUNA_LEGAL_ENTITY.city,
          addressRegion: DUNA_LEGAL_ENTITY.region,
          postalCode: DUNA_LEGAL_ENTITY.postalCode,
          addressCountry: DUNA_LEGAL_ENTITY.country,
        },
        url: home,
        description:
          "Duna connects beach and indoor volleyball players, clubs and coaches: find a game, keep score, get a Duna Rating, and run a club.",
      },
      {
        "@type": "WebSite",
        "@id": `${home}#website`,
        url: home,
        name: "Duna",
        publisher: { "@id": `${home}#organization` },
        inLanguage: "en-US",
        potentialAction: {
          "@type": "SearchAction",
          target: {
            "@type": "EntryPoint",
            urlTemplate: `${absolutePublicUrl("/discover")}?where={q}`,
          },
          "query-input": "required name=q",
        },
      },
    ],
  };
}

/**
 * Home (`/`, the approved site board): the brand line on white with the
 * search docked on one photograph, what is coming up, booking by the light
 * (Golden hour, the sun moving on its arc), three ways onto the court, a
 * full-width Night court the page dissolves into (a live score that moves,
 * then what the app does) and one door for clubs and coaches (First light)
 * with every job a club runs. One h1. Statically
 * rendered; the cards refresh every five minutes. On phones the floating
 * "Find a game" is the page's dark button (`SearchFab`, in the hero).
 */
export default async function HomePage() {
  const sessions = await loadRail();
  return (
    <main className="site-home" id="main" tabIndex={-1}>
      <script
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData()) }}
        type="application/ld+json"
      />
      <HomeHero />
      <ComingUp sessions={sessions} />
      <GoldenHourBand />
      <ThreeWays />
      <LiveBand />
      <ClubsDoor />
    </main>
  );
}
