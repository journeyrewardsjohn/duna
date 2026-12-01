import "@duna/ui/tideline/styles.css";
import "@/components/events/events.css";
import "@/components/events/live.css";

import { Tideline } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EventDesk } from "@/components/events/event-desk";
import { EventStages } from "@/components/events/event-stages";
import { eventStages } from "@/components/events/stage-model";
import { deskFixture } from "@/components/events/desk-fixture";
import { isTidelineGalleryEnabled } from "../gallery-guard";

// Read the flag per request, so one build serves both answers.
export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return {
    title: isTidelineGalleryEnabled()
      ? "Event-day desk · Tideline gallery"
      : "Not found",
    robots: { index: false, follow: false },
  };
}

/**
 * The event-day desk with a sixteen-court day (illustrative data, no
 * server): the board's three columns, a proposal card, a delayed court.
 * Development only, like the rest of the gallery.
 */
export default async function EventDeskSpecimenPage({
  searchParams,
}: {
  searchParams: Promise<{ theme?: string; role?: string; stage?: string }>;
}) {
  if (!isTidelineGalleryEnabled()) notFound();
  const { theme, role, stage } = await searchParams;
  const desk =
    role === "coach"
      ? {
          ...deskFixture,
          can: {
            assignCourts: false,
            recordResults: false,
            callTeams: false,
            delay: false,
            score: false,
          },
        }
      : deskFixture;
  return (
    <Tideline ground theme={theme === "dark" ? "dark" : undefined}>
      <main className="ev-desk-specimen" data-zone="hq">
        <h1 className="ev-sr">Event-day desk</h1>
        {stage === "scheduled" ? (
          <div className="ev">
            <EventStages
              facts={{
                id: desk.event.id,
                title: desk.event.title,
                publish: {
                  title: desk.event.title,
                  when: "Sat, Dec 5",
                  divisions: [],
                },
                players: 96,
                entries: 48,
                divisions: 4,
                matches: 46,
                localStartsAt: "2026-12-05T09:00",
                localEndsAt: "2026-12-05T18:00",
                capacity: 64,
                timeZone: desk.event.timezone,
              }}
              primary
              stages={eventStages({
                status: "published",
                past: false,
                competition: true,
                registrationClosed: true,
                divisions: [
                  "Men's Open",
                  "Women's Open",
                  "Coed AA",
                  "Coed B",
                ].map((name, index) => ({
                  id: String(index),
                  name,
                  confirmed: 12,
                  seedsFinal: true,
                  hasBracket: true,
                  drawFinal: true,
                  live: false,
                  scheduled: 12,
                  matchCount: 12,
                })),
                players: 96,
                entries: 48,
                canChange: true,
              })}
            />
          </div>
        ) : (
          <EventDesk
            demo={false}
            eventId={desk.event.id}
            initial={{ desk }}
            poll={false}
            slug={desk.event.slug}
            timeZone={desk.event.timezone}
            title={desk.event.title}
          />
        )}
      </main>
    </Tideline>
  );
}
