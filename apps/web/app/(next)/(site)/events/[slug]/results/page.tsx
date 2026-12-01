import "@/components/live/live.css";
import { EmptyState } from "@duna/ui/tideline";
import type { Metadata } from "next";
import {
  DivisionSwitcher,
  eventSectionMetadata,
  loadEventFrame,
} from "@/components/live/event-frame";
import { EventSubPage } from "@/components/live/event-sub-page";
import { PlacingsTable, PrizeTable } from "@/components/live/event-extras";
import { confirmedOn, prizeOf } from "@/components/live/event-extras-model";
import { loadEventExtras } from "@/components/live/live-data";

type Props = {
  readonly params: Promise<{ slug: string }>;
  readonly searchParams: Promise<{ division?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return eventSectionMetadata(
    slug,
    "results",
    (event) => `Final placings at ${event.title}, division by division.`,
  );
}

/**
 * An event's final results (`/events/[slug]/results`): each division's
 * placings as the club's last confirmation stored them
 * (`public.live.finalResults`), shared places said in words, and the
 * published prize beside a place. Before confirmation it says where the
 * event stands and shows no placing.
 */
export default async function EventResultsPage({
  params,
  searchParams,
}: Props) {
  const [{ slug }, { division }] = await Promise.all([params, searchParams]);
  const [frame, extras] = await Promise.all([
    loadEventFrame(slug),
    loadEventExtras(slug),
  ]);
  const results = extras.results;
  const confirmed = results?.phase === "confirmed";
  return (
    <EventSubPage
      frame={frame}
      lead={
        confirmed
          ? `Confirmed by the club${
              frame.live.status === "ok" &&
              confirmedOn(
                results.confirmedAt,
                frame.live.value.snapshot.event.timezone,
              )
                ? ` on ${confirmedOn(results.confirmedAt, frame.live.value.snapshot.event.timezone)}`
                : ""
            }. Teams that went out in the same round share a place.`
          : undefined
      }
      section="results"
      title="Final results"
    >
      {(snapshot) => {
        if (!results || !confirmed || results.divisions.length === 0) {
          return (
            <EmptyState
              description={
                results?.phase === "finished"
                  ? "Play has finished and the club is confirming the results. Final places appear here once they are confirmed; every match result is on the schedule now."
                  : results?.phase === "confirmed"
                    ? "The club confirmed this event with no final places to show."
                    : "Final places appear here after the last match, once the club confirms the results. Scores so far are on the schedule."
              }
              title={
                results?.phase === "finished"
                  ? "Results are being confirmed"
                  : "No final results yet"
              }
            />
          );
        }
        const chosen =
          results.divisions.find((entry) => entry.id === division) ??
          results.divisions[0]!;
        const prize = prizeOf(extras.prizes, chosen.id);
        // The switcher lists the divisions that have results.
        const listed = {
          ...snapshot,
          divisions: snapshot.divisions.filter((entry) =>
            results.divisions.some((placed) => placed.id === entry.id),
          ),
        };
        return (
          <>
            <DivisionSwitcher
              activeId={chosen.id}
              href={`/events/${slug}/results`}
              snapshot={listed}
            />
            <section
              aria-label={`${chosen.name} final results`}
              className="live-results"
            >
              <h3 className="live-h3">{chosen.name}</h3>
              <PlacingsTable
                division={chosen}
                own={frame.viewer.ownTeamIds}
                prize={prize}
              />
              {prize ? <PrizeTable heading={false} prize={prize} /> : null}
            </section>
          </>
        );
      }}
    </EventSubPage>
  );
}
