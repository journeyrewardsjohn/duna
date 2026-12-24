import type { StaticImageData } from "next/image";
import beachAttack from "@/public/site/beach-attack.webp";
import beachToIndoor from "@/public/site/beach-to-indoor.webp";
import coachMorning from "@/public/site/coach-morning.webp";
import coachPortrait from "@/public/site/coach-portrait.webp";
import courtsFirstLight from "@/public/site/courts-first-light.webp";
import digSpray from "@/public/site/dig-spray.webp";
import friendsWalk from "@/public/site/friends-walk.webp";
import heroPortrait from "@/public/site/hero-portrait.webp";
import indoorBlock from "@/public/site/indoor-block.webp";
import indoorHighFives from "@/public/site/indoor-high-fives.webp";
import indoorHuddle from "@/public/site/indoor-huddle.webp";
import indoorLeagueNight from "@/public/site/indoor-league-night.webp";
import indoorLesson from "@/public/site/indoor-lesson.webp";
import indoorServe from "@/public/site/indoor-serve.webp";
import indoorTeamTalk from "@/public/site/indoor-team-talk.webp";
import partnersLowfive from "@/public/site/partners-lowfive.webp";
import watchRest from "@/public/site/watch-rest.webp";
import homeRally from "@/public/media/brand/duna-home-rally-v3.webp";
import coedSocial from "@/public/media/event-library/duna-event-coed-social.webp";
import communityHuddle from "@/public/media/event-library/duna-event-community-huddle.webp";
import courtRental from "@/public/media/event-library/duna-event-court-rental.webp";
import eliteClinic from "@/public/media/event-library/duna-event-elite-clinic.webp";
import privateCoaching from "@/public/media/event-library/duna-event-private-coaching.webp";

/**
 * The public site's photographs (generated illustrations of adults; credits in
 * `public/site/CREDITS.md`). They illustrate the sport: never captioned as
 * members, clubs or customers. Static imports give `next/image` the size and
 * a blur placeholder, and let it serve AVIF and WebP at each width.
 */
export interface SitePhoto {
  readonly image: StaticImageData;
  readonly alt: string;
  /** CSS object-position, so the subject stays in frame at every crop. */
  readonly focal: string;
}

export const sitePhotos = {
  /* The approved site board's photographs, from Duna's image library. */
  homeRally: {
    image: homeRally,
    alt: "Two players at sunset: one dives for the ball while her partner waits at the net.",
    focal: "70% 55%",
  },
  coedSocial: {
    image: coedSocial,
    alt: "Two players high-five at the net as the sun sets.",
    focal: "50% 50%",
  },
  communityHuddle: {
    image: communityHuddle,
    alt: "A team with their hands together in a huddle on the sand.",
    focal: "70% 50%",
  },
  courtRental: {
    image: courtRental,
    alt: "An empty court at sunrise with two balls on the sand.",
    focal: "50% 50%",
  },
  eliteClinic: {
    image: eliteClinic,
    alt: "A coach shows three players a block at the net.",
    focal: "86% 50%",
  },
  privateCoaching: {
    image: privateCoaching,
    alt: "A coach watches a player set the ball.",
    focal: "50% 50%",
  },
  heroPortrait: {
    image: heroPortrait,
    alt: "A beach volleyball player rests between rallies in late sun, sand on her shoulder.",
    focal: "30% 50%",
  },
  friendsWalk: {
    image: friendsWalk,
    alt: "Four friends walk across the sand to the courts at sunset.",
    focal: "50% 50%",
  },
  beachAttack: {
    image: beachAttack,
    alt: "A player attacks the ball over the block at golden hour.",
    focal: "50% 40%",
  },
  partnersLowfive: {
    image: partnersLowfive,
    alt: "Two partners touch hands after winning a point.",
    focal: "50% 40%",
  },
  watchRest: {
    image: watchRest,
    alt: "A player checks her watch while resting on the sand.",
    focal: "50% 50%",
  },
  digSpray: {
    image: digSpray,
    alt: "A player dives to dig the ball, sand spraying.",
    focal: "50% 50%",
  },
  indoorHuddle: {
    image: indoorHuddle,
    alt: "An indoor team huddles between sets, a coach with a clipboard beside them.",
    focal: "50% 40%",
  },
  courtsFirstLight: {
    image: courtsFirstLight,
    alt: "Empty beach courts at first light.",
    focal: "50% 50%",
  },
  coachMorning: {
    image: coachMorning,
    alt: "A coach shows two players a passing platform on the beach.",
    focal: "50% 40%",
  },
  indoorServe: {
    image: indoorServe,
    alt: "A player jump-serves in a gym under warm lights.",
    focal: "50% 40%",
  },
  coachPortrait: {
    image: coachPortrait,
    alt: "A beach volleyball coach stands by a net post at sunset with a bag of balls on his shoulder.",
    focal: "50% 22%",
  },
  beachToIndoor: {
    image: beachToIndoor,
    alt: "One net runs from a beach court at sunset into an indoor arena.",
    focal: "50% 60%",
  },
  indoorBlock: {
    image: indoorBlock,
    alt: "Two players block the ball above an indoor net.",
    focal: "62% 40%",
  },
  indoorHighFives: {
    image: indoorHighFives,
    alt: "Four players high-five at the net in a sunlit gym.",
    focal: "56% 45%",
  },
  indoorLeagueNight: {
    image: indoorLeagueNight,
    alt: "Players in a gym start a rally on league night.",
    focal: "42% 55%",
  },
  indoorLesson: {
    image: indoorLesson,
    alt: "A coach tosses a ball to a player practicing her pass in a gym.",
    focal: "50% 40%",
  },
  indoorTeamTalk: {
    image: indoorTeamTalk,
    alt: "A coach with a whiteboard talks to a team sitting on a gym floor.",
    focal: "50% 55%",
  },
} as const satisfies Record<string, SitePhoto>;
