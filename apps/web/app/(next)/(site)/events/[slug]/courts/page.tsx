import "@/components/live/live.css";
import type { Metadata } from "next";
import {
  eventSectionMetadata,
  loadEventFrame,
} from "@/components/live/event-frame";
import { EventSubPage } from "@/components/live/event-sub-page";
import { LiveCourts } from "@/components/live/live-views";
import { getServerCaller } from "@/lib/api";

type Props = { readonly params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return eventSectionMetadata(
    slug,
    "courts",
    (event) =>
      `Every court at ${event.title}: what is on it now and what is next.`,
  );
}

/**
 * The courts of the venue's published layout, in the layout's own order
 * (`public.venueLayout`). Undefined when the venue has no layout: the page
 * then shows the list alone.
 */
async function layoutCourts(
  venueId: string | undefined,
): Promise<readonly string[] | undefined> {
  if (!venueId) return undefined;
  const caller = await getServerCaller();
  const layout = await caller.public
    .venueLayout({ venueId })
    .catch(() => undefined);
  const courts = (layout?.assets ?? []).flatMap((asset) =>
    asset.kind === "court" && asset.courtId ? [asset.courtId] : [],
  );
  return courts.length ? courts : undefined;
}

/** Every court with now and next (`/events/[slug]/courts`). */
export default async function EventCourtsPage({ params }: Props) {
  const { slug } = await params;
  const frame = await loadEventFrame(slug);
  const order =
    frame.live.status === "ok"
      ? await layoutCourts(frame.live.value.snapshot.event.venueId)
      : undefined;
  return (
    <EventSubPage
      frame={frame}
      lead="What is on each court now, and what is next."
      section="courts"
      title="Courts"
    >
      {() => <LiveCourts layoutOrder={order} />}
    </EventSubPage>
  );
}
