"use client";

/* eslint-disable @typescript-eslint/no-require-imports --
   Each part is also required for the server alone, behind
   `typeof window === "undefined"` (a constant the bundler folds, so the
   browser build drops the branch): the server then draws the part in place
   instead of streaming it as a hidden segment. See `defer-hydration.tsx`. */

/**
 * Kit parts whose script waits for the first screen on public pages
 * (`deferHydration`). The server draws each one in full; what waits is
 * behaviour nobody needs in the first second: the avatar swapping its
 * initials for a photograph that loaded or failed (a club's mark does the
 * same with its logo), and the offline banner,
 * which draws nothing while the visitor is online. Without these, one avatar
 * on a page brought the kit's whole popup machinery into its first view.
 */
import type { ComponentProps } from "react";
import type {
  Avatar,
  ClubMark,
  ConditionsLine,
  OfflineBanner,
} from "@duna/ui/tideline";
import { deferHydration } from "../defer-hydration";

export const LaterAvatar = deferHydration<ComponentProps<typeof Avatar>>(
  () => import("./avatar").then((module) => module.Avatar),
  typeof window === "undefined"
    ? (require("./avatar") as typeof import("./avatar")).Avatar
    : undefined,
);

export const LaterOfflineBanner = deferHydration<
  ComponentProps<typeof OfflineBanner>
>(
  () => import("./offline-banner").then((module) => module.OfflineBanner),
  typeof window === "undefined"
    ? (require("./offline-banner") as typeof import("./offline-banner"))
        .OfflineBanner
    : undefined,
);

export const LaterClubMark = deferHydration<ComponentProps<typeof ClubMark>>(
  () => import("./club-mark").then((module) => module.ClubMark),
  typeof window === "undefined"
    ? (require("./club-mark") as typeof import("./club-mark")).ClubMark
    : undefined,
);

/** The weather line: its details popover is what waits. */
export const LaterConditionsLine = deferHydration<
  ComponentProps<typeof ConditionsLine>
>(
  () => import("./conditions-line").then((module) => module.ConditionsLine),
  typeof window === "undefined"
    ? (require("./conditions-line") as typeof import("./conditions-line"))
        .ConditionsLine
    : undefined,
);
