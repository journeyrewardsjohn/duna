import "@/components/live/live.css";
import type { Metadata } from "next";
import {
  chosenDivision,
  DivisionSwitcher,
  eventSectionMetadata,
  loadEventFrame,
} from "@/components/live/event-frame";
import { EventSubPage } from "@/components/live/event-sub-page";
import { LiveSchedule } from "@/components/live/live-views";

type Props = {
  readonly params: Promise<{ slug: string }>;
  readonly searchParams: Promise<{ division?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return eventSectionMetadata(
    slug,
    "schedule",
    (event) =>
      `Match times, courts and results at ${event.title}, in playing order.`,
  );
}

/** An event's matches in playing order (`/events/[slug]/schedule`). */
export default async function EventSchedulePage({
  params,
  searchParams,
}: Props) {
  const [{ slug }, { division }] = await Promise.all([params, searchParams]);
  const frame = await loadEventFrame(slug);
  return (
    <EventSubPage
      frame={frame}
      lead="Every match in playing order, with its court and result. Times are in the venue's time zone."
      section="schedule"
      title="Schedule"
    >
      {(snapshot) => {
        const chosen = chosenDivision(snapshot, division);
        return (
          <>
            <DivisionSwitcher
              activeId={chosen?.id}
              href={`/events/${slug}/schedule`}
              snapshot={snapshot}
            />
            <LiveSchedule divisionId={chosen?.id} />
          </>
        );
      }}
    </EventSubPage>
  );
}
