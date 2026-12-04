import "@/components/discover/discover.css";
import "@/components/discover/map.css";

import { Skeleton, SkeletonListRow } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { Suspense } from "react";
import {
  discoverMetadata,
  loadDiscoverPage,
} from "@/components/discover/discover-data";
import { DiscoverView } from "@/components/discover/discover-view";
import { mapPresence } from "@/components/discover/map-presence.server";
import type { DiscoverQuery } from "@/components/discover/search-state";
import { discoveryCollectionJsonLd } from "@/lib/discovery-seo";
import { serializeJsonLd } from "@/lib/pro-seo";

type Props = { readonly searchParams: Promise<DiscoverQuery> };

export async function generateMetadata({
  searchParams,
}: Props): Promise<Metadata> {
  return discoverMetadata(await searchParams);
}

/** What stands in while the first results arrive (a moment, on a cold read). */
function DiscoverWaiting() {
  return (
    <div aria-busy="true" className="dv dv-wait" role="status">
      <span className="td-sr">Loading games</span>
      <Skeleton kind="lines" lines={2} />
      <div className="dv-wait__body">
        <div className="dv-wait__list">
          <SkeletonListRow lines={3} />
          <SkeletonListRow lines={3} />
          <SkeletonListRow lines={3} />
        </div>
        <Skeleton className="dv-wait__map" kind="card" />
      </div>
    </div>
  );
}

async function DiscoverResults({ searchParams }: Props) {
  const map = await mapPresence();
  const data = await loadDiscoverPage(await searchParams, {
    venueHref: (venueId) => `/venues/${venueId}`,
  });
  return (
    <>
      <script
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(discoveryCollectionJsonLd(data.items)),
        }}
        type="application/ld+json"
      />
      <DiscoverView
        basePath="/discover"
        failure={data.failure}
        map={map}
        results={data.results}
        state={data.state}
      />
    </>
  );
}

/**
 * Find a game (`/discover`): Where · When · What in the address, the first
 * results rendered here on the server, then every change pushed without a
 * full reload (components/discover). Old `/discover/results` and
 * `/discover/map` addresses land here with their query strings.
 *
 * The page answers at once and the results stream into it, so a tap on
 * "Find a game" changes the page immediately instead of holding the old one
 * until the feed is read. A filter change is a transition, so the results
 * already on screen stay until the new ones arrive.
 */
export default function DiscoverPage({ searchParams }: Props) {
  return (
    <main className="dv-main" id="main" tabIndex={-1}>
      <Suspense fallback={<DiscoverWaiting />}>
        <DiscoverResults searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
