"use client";

/* eslint-disable @typescript-eslint/no-require-imports --
   Each part is also required for the server alone, behind
   `typeof window === "undefined"` (a constant the bundler folds, so the
   browser build drops the branch): the server then draws the part in place.
   See `components/site/defer-hydration.tsx`. */

/**
 * The event overview's live parts, hydrated after the first screen has
 * settled (`deferHydration`): the provider that polls, the "live now" panel,
 * the sync note, and the floating action on every event page. The server
 * renders each in full from the snapshot it read; what waits is the script
 * that keeps them current. A tap, a scroll or a key brings it at once.
 *
 * Only small parts are deferred. React moves a deferred part's HTML out of
 * place (revealed by an inline script) once a page holds more than about
 * 12 KB of them, so the schedule, pools, bracket, courts and player pages,
 * whose whole content is live, keep their eager components: their content
 * must read in place without script. See
 * docs/design/website-performance.md §10.
 */
import type { ComponentProps } from "react";
import { deferHydration } from "@/components/site/defer-hydration";
import type { EventFloatingAction } from "./event-fab";
import type { LiveProvider } from "./live-provider";
import type { LiveNowPanel } from "./live-views";

export const LaterLiveProvider = deferHydration<
  ComponentProps<typeof LiveProvider>
>(
  () => import("./live-provider").then((module) => module.LiveProvider),
  typeof window === "undefined"
    ? (require("./live-provider") as typeof import("./live-provider"))
        .LiveProvider
    : undefined,
);

export const LaterEventSyncNote = deferHydration<Record<string, never>>(
  () => import("./live-views").then((module) => module.EventSyncNote),
  typeof window === "undefined"
    ? (require("./live-views") as typeof import("./live-views")).EventSyncNote
    : undefined,
);

export const LaterLiveNowPanel = deferHydration<
  ComponentProps<typeof LiveNowPanel>
>(
  () => import("./live-views").then((module) => module.LiveNowPanel),
  typeof window === "undefined"
    ? (require("./live-views") as typeof import("./live-views")).LiveNowPanel
    : undefined,
);

export const LaterEventFloatingAction = deferHydration<
  ComponentProps<typeof EventFloatingAction>
>(
  () => import("./event-fab").then((module) => module.EventFloatingAction),
  typeof window === "undefined"
    ? (require("./event-fab") as typeof import("./event-fab"))
        .EventFloatingAction
    : undefined,
);
