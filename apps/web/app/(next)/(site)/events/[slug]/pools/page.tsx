import "@/components/live/live.css";
import type { Metadata } from "next";
import {
  chosenDivision,
  DivisionSwitcher,
  eventSectionMetadata,
  loadEventFrame,
} from "@/components/live/event-frame";
import { EventSubPage } from "@/components/live/event-sub-page";
import { LivePools } from "@/components/live/live-views";

type Props = {
  readonly params: Promise<{ slug: string }>;
  readonly searchParams: Promise<{ division?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return eventSectionMetadata(
    slug,
    "pools",
    (event) =>
      `Pool standings at ${event.title}: wins, losses and who advances, updated as results come in.`,
  );
}

/** An event's pool tables (`/events/[slug]/pools`), with who advances. */
export default async function EventPoolsPage({ params, searchParams }: Props) {
  const [{ slug }, { division }] = await Promise.all([params, searchParams]);
  const frame = await loadEventFrame(slug);
  return (
    <EventSubPage
      frame={frame}
      lead="Tables re-sort as results come in. The marked places advance to the bracket."
      section="pools"
      title="Pools"
    >
      {(snapshot) => {
        const chosen = chosenDivision(snapshot, division, "pools");
        return (
          <>
            <DivisionSwitcher
              activeId={chosen?.id}
              href={`/events/${slug}/pools`}
              snapshot={snapshot}
            />
            <LivePools divisionId={chosen?.id} />
          </>
        );
      }}
    </EventSubPage>
  );
}
