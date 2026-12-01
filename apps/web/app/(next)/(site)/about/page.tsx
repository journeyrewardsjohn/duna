import "../pages.css";

import { SectionHeadline, Surface } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { EditorialPage } from "@/components/site/editorial";
import { LinkButton } from "@/components/site/link-button";
import { siteLinks } from "@/components/site/links";
import { siteOgImage } from "@/components/site/og";
import { SiteFab } from "@/components/site/site-fab";

const title = "About Duna";
const description =
  "Beach volleyball has always had the community, the ritual and the ambition. Duna gives all of it a home: one network for players, clubs and coaches.";
const ogImage = siteOgImage({
  title: "The network belongs on the same sand as the game.",
  eyebrow: "About Duna",
  concept: "club",
});

export const metadata: Metadata = {
  title: "About",
  description,
  alternates: {
    canonical: "/about",
    types: { "text/markdown": "/about.md" },
  },
  openGraph: {
    title,
    description,
    url: "/about",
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

/** About (`/about`): what Duna is for, in the site's language. */
export default function AboutPage() {
  return (
    <EditorialPage
      after={
        <>
          <section
            aria-labelledby="about-close-title"
            className="site-wrap site-sec"
          >
            <Surface className="site-closer" variant="golden-hour">
              <SectionHeadline id="about-close-title">
                Meet you at the net.
              </SectionHeadline>
              <LinkButton href={siteLinks.findGame} variant="light">
                Find a game
              </LinkButton>
            </Surface>
          </section>
          <SiteFab
            href={siteLinks.findGame}
            icon="search"
            label="Find a game"
          />
        </>
      }
      id="about-title"
      lead="Beach volleyball has always had the community, the ritual, and the ambition. Duna gives all of it a home."
      title="The network belongs on the same sand as the game."
    >
      <h2>One graph, two sides.</h2>
      <p>
        Clubs, coaches, facilities, leagues, and tournament directors run their
        businesses in Duna. Players and parents use Duna to learn, find, book,
        compete, connect, and carry their history. Every verified match makes
        the network more useful; every player makes the operators stronger.
      </p>
      <h2>Built for the shape of this sport.</h2>
      <p>
        Doubles ratings, partner claims, work teams, weather holds, purse
        payouts, public-court pickup, minors safety, and offline scoring are not
        add-ons. They are the architecture.
      </p>
      <blockquote>
        The operating system for sand. The network for everyone who plays on it.
      </blockquote>
    </EditorialPage>
  );
}
