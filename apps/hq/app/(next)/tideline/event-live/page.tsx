import "@duna/ui/tideline/styles.css";
import "@/components/events/events.css";
import "@/components/events/live.css";
import "@/components/events/live-event.css";
import "@/components/events/studio.css";

import { Tideline } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EventLiveSpecimens } from "./specimens";
import { isTidelineGalleryEnabled } from "../gallery-guard";

// Read the flag per request, so one build serves both answers.
export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return {
    title: isTidelineGalleryEnabled()
      ? "Scorekeepers and prize money · Tideline gallery"
      : "Not found",
    robots: { index: false, follow: false },
  };
}

/**
 * Scorekeepers, prize tables and prize awards in the states the demo day
 * does not have (illustrative data, no server): a projected pool, a role
 * that only reads, a junior division, an award changed after it was paid,
 * a scorekeeper gone quiet, a hidden one, a match locked to staff.
 * Development only, like the rest of the gallery.
 */
export default async function EventLiveSpecimenPage({
  searchParams,
}: {
  searchParams: Promise<{ theme?: string; show?: string }>;
}) {
  if (!isTidelineGalleryEnabled()) notFound();
  const { theme, show } = await searchParams;
  return (
    <Tideline ground theme={theme === "dark" ? "dark" : undefined}>
      <main className="ev-desk-specimen ev-live-specimen" data-zone="hq">
        <h1 className="ev-sr">Scorekeepers and prize money</h1>
        <div className="ev">
          <EventLiveSpecimens show={show ?? "all"} />
        </div>
      </main>
    </Tideline>
  );
}
