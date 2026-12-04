import "server-only";

import {
  type DiscoveryMapItem,
  usesDemoData,
  type VenueSummary,
} from "@duna/api";
import { unstable_cache } from "next/cache";
import { createPublicCaller } from "./public-api";

/**
 * The public feeds, read once and shared by every visitor for a short while.
 *
 * `public.discoveryMap`, `public.venues`, `public.proCoverage` and
 * `public.worldRankings` take no viewer: they answer the same for everyone.
 * Reading them afresh for each visit made Find a game and the Pro Tour wait
 * about two seconds before the first byte (measured 4 December 2026), and
 * every filter change on Find a game waited the same again.
 *
 * Here each feed is kept for `FEED_SECONDS`. After that the next visitor
 * still gets the kept answer at once while a fresh one is read behind it, so
 * nobody waits on the read. A listing can therefore be up to about a minute
 * behind; booking and checkout always read live.
 *
 * Demo data (local and end-to-end runs) is never kept: tests change it and
 * expect the next page to show the change.
 */
export const FEED_SECONDS = 30;

export interface PublicDiscoveryFeed {
  readonly items: readonly DiscoveryMapItem[];
  readonly venues: readonly VenueSummary[];
}

async function readDiscoveryFeed(): Promise<PublicDiscoveryFeed> {
  const caller = createPublicCaller();
  const [discovery, venues] = await Promise.all([
    caller.public.discoveryMap(),
    caller.public.venues().catch(() => [] as VenueSummary[]),
  ]);
  return { items: discovery.items, venues };
}

const keptDiscoveryFeed = unstable_cache(
  readDiscoveryFeed,
  ["site-discovery-feed-v1"],
  { revalidate: FEED_SECONDS },
);

/** Every public listing and venue (Find a game, the map, the home rail). */
export function publicDiscoveryFeed(): Promise<PublicDiscoveryFeed> {
  return usesDemoData() ? readDiscoveryFeed() : keptDiscoveryFeed();
}

async function readProTour() {
  const caller = createPublicCaller();
  const [coverage, rankings] = await Promise.all([
    caller.public.proCoverage().catch(() => undefined),
    caller.public.worldRankings().catch(() => undefined),
  ]);
  return { coverage, rankings };
}

const keptProTour = unstable_cache(readProTour, ["site-pro-tour-v1"], {
  revalidate: FEED_SECONDS,
});

/** The Pro Tour's coverage and world rankings (`/pro`). */
export function publicProTour(): ReturnType<typeof readProTour> {
  return usesDemoData() ? readProTour() : keptProTour();
}
