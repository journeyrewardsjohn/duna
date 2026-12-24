import { hqHref } from "@duna/core/hq-routes";
import type { TidelineTone } from "@duna/ui/tideline";
import type { Change, ChangeSummary, Site, Version } from "./website-data";

/** How Website says its states. Pure, so the words are tested on their own. */
type Status = ChangeSummary["status"];

export const STATUS: Record<
  Status,
  { readonly label: string; readonly tone: TidelineTone | "neutral" }
> = {
  draft: { label: "Waiting to start", tone: "neutral" },
  asking: { label: "Duna has a question", tone: "attention" },
  "in-progress": { label: "Duna is working", tone: "info" },
  "ready-for-review": { label: "Ready to review", tone: "attention" },
  "out-of-date": { label: "Needs an update", tone: "warning" },
  scheduled: { label: "Scheduled", tone: "info" },
  published: { label: "Published", tone: "positive" },
  discarded: { label: "Discarded", tone: "neutral" },
  failed: { label: "Didn't finish", tone: "warning" },
  undone: { label: "Undone", tone: "neutral" },
};

export const CHECK_NAMES: Record<Change["checks"][number]["kind"], string> = {
  build: "The site builds",
  "checkout-test-mode": "Booking and checkout work",
  links: "Links work",
  "phone-layout": "Fits a phone",
  accessibility: "Easy to use for everyone",
  speed: "Loads fast",
  "pages-changed": "Only the pages asked for changed",
  "duna-areas-untouched": "Duna's parts are untouched",
};

export const PAGE_KIND = {
  new: "New",
  changed: "Changed",
  removed: "Removed",
} as const;

export const VERSION_KIND: Record<Version["kind"], string> = {
  publish: "Published",
  undo: "Undid a change",
  restore: "Went back to an earlier version",
};

/** Whether the screen should look again by itself. */
export const isMoving = (
  site: Site,
  changes: readonly Pick<ChangeSummary, "status">[],
) =>
  (site.publishing !== undefined && site.publishing.status !== "failed") ||
  changes.some((change) => change.status === "in-progress");

/** Whether a person can still ask for more on a change. */
export const takesMessages = (status: Status) =>
  ["asking", "ready-for-review", "out-of-date", "failed", "draft"].includes(
    status,
  );
export const canDiscard = (status: Status) =>
  !["published", "discarded", "undone"].includes(status);

/** Why Duna can't take a request right now, if it can't. */
export function askBlocked(
  plan: {
    readonly active: boolean;
    readonly creditsAvailable: number;
    readonly changeCredits: number;
  },
  setup: { readonly editor: boolean; readonly hosting: boolean },
): "setup" | "plan" | "credits" | undefined {
  if (!setup.editor || !setup.hosting) return "setup";
  if (!plan.active) return "plan";
  if (plan.creditsAvailable < plan.changeCredits) return "credits";
  return undefined;
}

export function planPrice(minor: number, currency: string): string {
  const amount = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
    maximumFractionDigits: minor % 100 === 0 ? 0 : 2,
  }).format(minor / 100);
  return `${amount} a month`;
}

export const when = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));

export const fileSize = (bytes: number) =>
  bytes < 1_000_000
    ? `${Math.max(1, Math.round(bytes / 1000))} KB`
    : `${(bytes / 1_000_000).toFixed(1)} MB`;

/** A page's address as a person reads it: `/coaches/[slug]` is `/coaches/…`. */
export const pageAddress = (path: string) =>
  path.replaceAll(/\[+[^\]]*\]+/g, "…");

/** Goes to the club's own site with the editor open. A plain link, never
 * prefetched: opening it signs the person in there. */
export const onSiteHref = (
  to: { readonly site: string } | { readonly change: string },
) => `${hqHref("website")}/on-site?${new URLSearchParams(to).toString()}`;
