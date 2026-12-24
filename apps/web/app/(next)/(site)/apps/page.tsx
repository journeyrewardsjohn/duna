import "../pages.css";
import "../depth.css";
import "./apps.css";

import { CrestMark, SectionHeadline, Surface } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { DeviceTrio } from "@/components/site/apps/device-trio";
import { AppStoreLink } from "@/components/site/apps/store-link";
import { ConceptWallet } from "@/components/site/concepts/concept-wallet";
import { ConceptTile } from "@/components/site/concept-tile";
import { ArrowLink, LinkButton } from "@/components/site/link-button";
import { siteLinks } from "@/components/site/links";
import { sitePhotos } from "@/components/site/media";
import { siteOgImage } from "@/components/site/og";
import { PageHero, SectionHead, Split } from "@/components/site/page-parts";
import { Chapter, ChapterStage, NightChapter } from "@/components/site/chapter";
import { Reveal } from "@/components/site/reveal";
import { ConceptStage } from "@/components/site/stage";
import { absolutePublicUrl, serializeJsonLd } from "@/lib/pro-seo";
import {
  LaterConceptCourtBook,
  LaterConceptEventDay,
  LaterConceptFeedback,
  LaterConceptFilm,
  LaterConceptHealth,
  LaterConceptOpenGame,
  LaterConceptRating,
  LaterConceptSchedule,
  LaterConceptScore,
  LaterConceptWatch,
} from "@/components/site/deferred";

const title = "The Duna apps";
const description =
  "Find a match, keep score, book a court and enter a tournament. With your club: the schedule, coach feedback, film and health. On iPhone, iPad and Apple Watch.";
const ogImage = siteOgImage({
  title: "Two apps. One game.",
  eyebrow: "Duna and Duna Pro",
  concept: "score",
});

export const metadata: Metadata = {
  title,
  description,
  alternates: {
    canonical: "/apps",
    types: { "text/markdown": "/apps.md" },
  },
  openGraph: {
    title: `${title} · Duna`,
    description,
    url: "/apps",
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
  const page = absolutePublicUrl("/apps");
  const app = (name: string, about: string) => ({
    "@type": "MobileApplication",
    "@id": `${page}#${name.toLowerCase().replace(/\s+/g, "-")}`,
    name,
    applicationCategory: "SportsApplication",
    operatingSystem: "iOS, watchOS",
    description: about,
  });
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${page}#webpage`,
        url: page,
        name: title,
        description,
        isPartOf: { "@id": `${absolutePublicUrl("/")}#website` },
      },
      app(
        "Duna",
        "For players and parents: find a match, keep score, book a court, enter a tournament and follow your club's schedule, feedback, film and health.",
      ),
      app(
        "Duna Pro",
        "For coaches and club staff: the day with the conditions, the plan, the roster, the scorer and getting paid.",
      ),
    ],
  };
}

const PRO = [
  { name: "Today", body: "Sessions with the conditions for each court." },
  { name: "The plan", body: "Practice plans and drills on a court." },
  { name: "The roster", body: "Who is booked, paid and new." },
  { name: "The scorer", body: "On the phone or the watch." },
  { name: "Getting paid", body: "Bookings and payouts in one list." },
] as const;

/**
 * The apps (`/apps`): Duna and Duna Pro. What a player does with the app as
 * live concepts on photographs (find a match, Duna Rating, book a court,
 * keep score), a tournament day as its own chapter, then a Night court the
 * page dissolves into for what the app does with your club (the schedule,
 * coach feedback, film, health). The coach app in brief on Tide, Apple Watch
 * with the gestures it ships with, and one app at every size. Store links
 * read "link coming" until the owner adds the listings.
 */
export default function AppsPage() {
  return (
    <main className="site-page-main" id="main" tabIndex={-1}>
      <script
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData()) }}
        type="application/ld+json"
      />
      <PageHero
        actions={
          <>
            <AppStoreLink app="duna" />
            <AppStoreLink app="dunaPro" />
          </>
        }
        id="apps-title"
        lead="Duna is for players and parents: find a match, keep score, book a court, enter a tournament and keep up with your club. Duna Pro is for coaches and club staff. One account, on iPhone, iPad and Apple Watch."
        stage={
          <ConceptStage
            credit="Generated image · demo clubs"
            photo={sitePhotos.friendsWalk}
            priority
            sizes="(max-width: 1000px) 100vw, 50vw"
          >
            <ConceptWallet />
          </ConceptStage>
        }
        title="Two apps. One game."
      />

      <section
        aria-labelledby="duna-title"
        className="site-wrap site-section"
        id="duna"
      >
        <SectionHead
          id="duna-title"
          lead="Find a match, book the court, keep the score and watch your Duna Rating move. Your club cards sit in the same app."
          row
          title="Everything after “who’s playing?”"
        />
        <div className="site-tiles apps-tiles">
          <ConceptTile
            anchor="find"
            body="Search by where, when and what, then join a game that needs two more. Or host your own and let it fill."
            concept={<LaterConceptOpenGame />}
            credit="Generated image · demo game"
            label="Find a match"
            photo={sitePhotos.courtsFirstLight}
            span="wide"
            title="A match tonight, two taps away."
          />
          <ConceptTile
            anchor="rating"
            body={
              <>
                When both sides confirm a result, your rating moves.{" "}
                <a href={siteLinks.dunaRating}>How it works</a>
              </>
            }
            concept={
              <LaterConceptRating
                from={3.12}
                label="After this match"
                reliability={2}
                size={168}
                status="Confirmed by both sides"
                to={3.2}
              />
            }
            credit="Generated image · demo numbers"
            label="Duna Rating"
            photo={sitePhotos.partnersLowfive}
            span="narrow"
            title="Your level, earned on the sand."
          />
          <ConceptTile
            anchor="book"
            body="See the free hours at courts near you with the light for each, pick one, pay and add your friends."
            concept={<LaterConceptCourtBook />}
            credit="Generated image · demo court"
            label="Book a court"
            photo={sitePhotos.courtRental}
            span="narrow"
            title="Book the court for the light you want."
          />
          <ConceptTile
            anchor="scorekeeper"
            body="Tap a side for each point. It keeps the server and every set, and the match is saved to your record. The buttons on this card work."
            concept={<LaterConceptScore />}
            credit="Generated image · demo match"
            label="Track every match"
            photo={sitePhotos.indoorBlock}
            span="wide"
            title="Keep score with one hand."
          />
        </div>
      </section>

      <Chapter
        anchor="tournaments"
        facts={[
          {
            name: "Enter.",
            body: "Pick a division, add your partner, sign the waiver and pay in the app.",
          },
          {
            name: "Game day.",
            body: "Your next court and time, and a call when you are up.",
          },
          {
            name: "Follow it.",
            body: "Pools and brackets fill in as scores are called, for you and anyone watching.",
          },
          {
            name: "Afterwards.",
            body: "Verified results go to your record.",
          },
        ]}
        id="tournaments-title"
        lead="Find an event near you and enter with a partner. On the day the app tells you where to be, and the bracket moves as points are called."
        links={[{ href: siteLinks.events, label: "See events on Duna" }]}
        stage={
          <ChapterStage photo={sitePhotos.indoorHighFives} place="start">
            <LaterConceptEventDay />
          </ChapterStage>
        }
        title="Enter a tournament. Know where to be."
      />

      <NightChapter id="club" labelledBy="club-title">
        <Reveal className="dp-night__head">
          <SectionHeadline id="club-title">
            And with your club, the whole week.
          </SectionHeadline>
          <p className="site-lead">
            When your club runs on Duna, its week reaches you in the same app.
          </p>
        </Reveal>
        <ul className="dp-feats">
          <li className="dp-feat" id="schedule">
            <div className="dp-feat__stage">
              <LaterConceptSchedule />
            </div>
            <div className="dp-feat__copy">
              <h3 className="site-h3">See the schedule.</h3>
              <p>
                Practices, sessions and events you are booked into, in one list,
                with any change sent to your phone.
              </p>
            </div>
          </li>
          <li className="dp-feat" id="feedback">
            <div className="dp-feat__stage">
              <LaterConceptFeedback />
            </div>
            <div className="dp-feat__copy">
              <h3 className="site-h3">Hear it from your coach.</h3>
              <p>
                Your coach marks the rallies that matter and says what to
                change. Each note opens at that moment on film.
              </p>
            </div>
          </li>
          <li className="dp-feat" id="film">
            <div className="dp-feat__stage">
              <LaterConceptFilm />
            </div>
            <div className="dp-feat__copy">
              <h3 className="site-h3">Record it. Watch it back.</h3>
              <p>
                Film a match and see your heart rate and every rally laid over
                the video, point by point.
              </p>
            </div>
          </li>
          <li className="dp-feat" id="health">
            <div className="dp-feat__stage">
              <LaterConceptHealth />
            </div>
            <div className="dp-feat__copy">
              <h3 className="site-h3">Know when you are ready.</h3>
              <p>
                Sleep, resting heart rate and readiness from your watch. It is
                private to you unless you choose to share it.
              </p>
            </div>
          </li>
        </ul>
      </NightChapter>

      <section
        aria-labelledby="pro-title"
        className="site-wrap site-section"
        id="pro"
      >
        <SectionHead id="pro-title" title="The coach’s day, in one app." />
        <Surface className="td apps-pro" data-theme="dark" variant="tide">
          <div className="apps-pro__copy">
            <span aria-hidden="true" className="site-app__icon">
              <CrestMark />
            </span>
            <p className="site-body">
              Today’s sessions with the wind for each court, the plan, the
              roster, the scorer and the money, for coaches on their own and
              staff inside a club.
            </p>
            <div className="site-actions">
              <AppStoreLink app="dunaPro" />
              <ArrowLink href={siteLinks.forCoaches}>
                Duna Pro for coaches
              </ArrowLink>
            </div>
          </div>
          <Reveal as="ol" className="apps-pro__list" rally>
            {PRO.map((feature) => (
              <li key={feature.name}>
                <b>{feature.name}</b>
                <span>{feature.body}</span>
              </li>
            ))}
          </Reveal>
        </Surface>
      </section>

      <Split
        anchor="watch"
        id="watch-title"
        stage={
          <ConceptStage
            credit="Generated image"
            photo={sitePhotos.watchRest}
            place="start"
            shape="wide"
            sizes="(max-width: 1000px) 100vw, 58vw"
          >
            <LaterConceptWatch />
          </ConceptStage>
        }
        title="Your match, on your wrist."
      >
        <p className="site-lead">
          Start or carry on a match from your watch and keep score without your
          phone on the court. Swipe up or down for a point, left to undo, right
          to save a moment worth seeing again.
        </p>
        <p className="site-body">
          Finished scores wait safely if the connection drops, and send when it
          comes back.
        </p>
      </Split>

      <section
        aria-labelledby="screens-title"
        className="site-wrap site-section"
        id="screens"
      >
        <SectionHead
          id="screens-title"
          lead="Layouts follow the width of the window, not the name of the device. Nothing lives on only one size."
          title="One app, every screen you play with."
        />
        <DeviceTrio />
      </section>

      <section
        aria-labelledby="apps-close-title"
        className="site-wrap site-section site-section--tight"
      >
        <Surface className="site-closer" variant="golden-hour">
          <SectionHeadline id="apps-close-title">
            See you at the net.
          </SectionHeadline>
          <p>Prefer the web? Find a game and book on duna.coach too.</p>
          <LinkButton href={siteLinks.findGame} variant="light">
            Find a game
          </LinkButton>
        </Surface>
      </section>
    </main>
  );
}
