"use client";

/* eslint-disable @typescript-eslint/no-require-imports --
   Each part is also required for the server alone, behind
   `typeof window === "undefined"` (a constant the bundler folds, so the
   browser build drops the branch): the server then draws the part in place
   instead of streaming it as a hidden segment. See `defer-hydration.tsx`. */

/**
 * The public site's islands below the first screen, hydrated after it has
 * settled (`deferHydration`): the server still renders each one in full, so
 * the page looks and reads the same from the first byte; only its script
 * waits. A page's hero keeps the eager component.
 *
 * Each import is type-only or dynamic, so none of these lands in a page's
 * first-view script. See docs/design/website-performance.md §7.
 */
import type { ComponentProps } from "react";
import type { ConceptFilm } from "./concepts/concept-film";
import type { ConceptOpenGame } from "./concepts/concept-open-game";
import type { ConceptRating } from "./concepts/concept-rating";
import type { ConceptScore } from "./concepts/concept-score";
import type { ConceptWatch } from "./concepts/concept-watch";
import { deferHydration } from "./defer-hydration";
import type { PlayerFinder } from "./pro/player-finder";

export const LaterConceptFilm = deferHydration<
  ComponentProps<typeof ConceptFilm>
>(
  () => import("./concepts/concept-film").then((module) => module.ConceptFilm),
  typeof window === "undefined"
    ? (
        require("./concepts/concept-film") as typeof import("./concepts/concept-film")
      ).ConceptFilm
    : undefined,
);

export const LaterConceptOpenGame = deferHydration<
  ComponentProps<typeof ConceptOpenGame>
>(
  () =>
    import("./concepts/concept-open-game").then(
      (module) => module.ConceptOpenGame,
    ),
  typeof window === "undefined"
    ? (
        require("./concepts/concept-open-game") as typeof import("./concepts/concept-open-game")
      ).ConceptOpenGame
    : undefined,
);

export const LaterConceptRating = deferHydration<
  ComponentProps<typeof ConceptRating>
>(
  () =>
    import("./concepts/concept-rating").then((module) => module.ConceptRating),
  typeof window === "undefined"
    ? (
        require("./concepts/concept-rating") as typeof import("./concepts/concept-rating")
      ).ConceptRating
    : undefined,
);

export const LaterConceptScore = deferHydration<
  ComponentProps<typeof ConceptScore>
>(
  () =>
    import("./concepts/concept-score").then((module) => module.ConceptScore),
  typeof window === "undefined"
    ? (
        require("./concepts/concept-score") as typeof import("./concepts/concept-score")
      ).ConceptScore
    : undefined,
);

export const LaterConceptWatch = deferHydration<
  ComponentProps<typeof ConceptWatch>
>(
  () =>
    import("./concepts/concept-watch").then((module) => module.ConceptWatch),
  typeof window === "undefined"
    ? (
        require("./concepts/concept-watch") as typeof import("./concepts/concept-watch")
      ).ConceptWatch
    : undefined,
);

export const LaterFeeCalculator = deferHydration<Record<string, never>>(
  () =>
    import("./pricing/fee-calculator").then((module) => module.FeeCalculator),
  typeof window === "undefined"
    ? (
        require("./pricing/fee-calculator") as typeof import("./pricing/fee-calculator")
      ).FeeCalculator
    : undefined,
);

export const LaterPlayerFinder = deferHydration<
  ComponentProps<typeof PlayerFinder>
>(
  () => import("./pro/player-finder").then((module) => module.PlayerFinder),
  typeof window === "undefined"
    ? (require("./pro/player-finder") as typeof import("./pro/player-finder"))
        .PlayerFinder
    : undefined,
);

export const LaterRatingStory = deferHydration<Record<string, never>>(
  () => import("./rating/rating-story").then((module) => module.RatingStory),
  typeof window === "undefined"
    ? (
        require("./rating/rating-story") as typeof import("./rating/rating-story")
      ).RatingStory
    : undefined,
);

/* The looping concepts (docs/design/web-shell.md, "Concept loops"): one
   chunk per file, fetched after the first screen has settled. */

type Bare = Record<string, never>;
type Placed = { readonly className?: string };

const homeLive = () => import("./concepts/home-live");
const homeLiveServer =
  typeof window === "undefined"
    ? (require("./concepts/home-live") as typeof import("./concepts/home-live"))
    : undefined;

export const LaterLiveScoreLoop = deferHydration<Bare>(
  () => homeLive().then((module) => module.LiveScoreLoop),
  homeLiveServer?.LiveScoreLoop,
);
export const LaterSunArcLoop = deferHydration<Bare>(
  () => homeLive().then((module) => module.SunArcLoop),
  homeLiveServer?.SunArcLoop,
);

const club = () => import("./concepts/club-concepts");
const clubServer =
  typeof window === "undefined"
    ? (require("./concepts/club-concepts") as typeof import("./concepts/club-concepts"))
    : undefined;

export const LaterConceptLeague = deferHydration<Bare>(
  () => club().then((module) => module.ConceptLeague),
  clubServer?.ConceptLeague,
);
export const LaterConceptBracket = deferHydration<Bare>(
  () => club().then((module) => module.ConceptBracket),
  clubServer?.ConceptBracket,
);
export const LaterConceptRoster = deferHydration<Bare>(
  () => club().then((module) => module.ConceptRoster),
  clubServer?.ConceptRoster,
);
export const LaterConceptTeams = deferHydration<Bare>(
  () => club().then((module) => module.ConceptTeams),
  clubServer?.ConceptTeams,
);
export const LaterConceptLesson = deferHydration<Bare>(
  () => club().then((module) => module.ConceptLesson),
  clubServer?.ConceptLesson,
);
export const LaterConceptCourts = deferHydration<Bare>(
  () => club().then((module) => module.ConceptCourts),
  clubServer?.ConceptCourts,
);
export const LaterConceptShop = deferHydration<Bare>(
  () => club().then((module) => module.ConceptShop),
  clubServer?.ConceptShop,
);
export const LaterConceptPayout = deferHydration<Bare>(
  () => club().then((module) => module.ConceptPayout),
  clubServer?.ConceptPayout,
);

const player = () => import("./concepts/player-concepts");
const playerServer =
  typeof window === "undefined"
    ? (require("./concepts/player-concepts") as typeof import("./concepts/player-concepts"))
    : undefined;

export const LaterConceptEventDay = deferHydration<Placed>(
  () => player().then((module) => module.ConceptEventDay),
  playerServer?.ConceptEventDay,
);
export const LaterConceptCourtBook = deferHydration<Placed>(
  () => player().then((module) => module.ConceptCourtBook),
  playerServer?.ConceptCourtBook,
);
export const LaterConceptSchedule = deferHydration<Placed>(
  () => player().then((module) => module.ConceptSchedule),
  playerServer?.ConceptSchedule,
);
export const LaterConceptFeedback = deferHydration<Placed>(
  () => player().then((module) => module.ConceptFeedback),
  playerServer?.ConceptFeedback,
);
export const LaterConceptHealth = deferHydration<Placed>(
  () => player().then((module) => module.ConceptHealth),
  playerServer?.ConceptHealth,
);
