"use client";

/* eslint-disable @typescript-eslint/no-require-imports --
   Each part is also required for the server alone, behind
   `typeof window === "undefined"` (a constant the bundler folds, so the
   browser build drops the branch): the server then draws the part in place
   instead of streaming it as a hidden segment. See `defer-hydration.tsx`. */

import type { ComponentProps } from "react";
import { deferHydration } from "./defer-hydration";
import type { SiteFabAction } from "./site-fab-action";

/**
 * A page's one floating action on phones. The server renders the link, so it
 * is there and works from the first byte; the script that folds its label on
 * scroll arrives after the first screen has settled (a scroll settles it).
 */
export const SiteFab = deferHydration<ComponentProps<typeof SiteFabAction>>(
  () => import("./site-fab-action").then((module) => module.SiteFabAction),
  typeof window === "undefined"
    ? (require("./site-fab-action") as typeof import("./site-fab-action"))
        .SiteFabAction
    : undefined,
);
