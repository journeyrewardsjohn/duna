import "@/components/live/live.css";
import type { Metadata } from "next";
import {
  chosenDivision,
  DivisionSwitcher,
  eventSectionMetadata,
  loadEventFrame,
} from "@/components/live/event-frame";
import { EventSubPage } from "@/components/live/event-sub-page";
import { LiveBracket } from "@/components/live/live-views";

type Props = {
  readonly params: Promise<{ slug: string }>;
  readonly searchParams: Promise<{ division?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return eventSectionMetadata(
    slug,
    "bracket",
    (event) =>
      `The bracket of ${event.title}: every round, the match in play and who goes through, updated as results come in.`,
  );
}

/**
 * An event's bracket (`/events/[slug]/bracket`), one division at a time: the
 * tree on a wide screen with the followed team outlined and the match in
 * play ringed; on a phone the followed team's path, then one round at a time.
 */
export default async function EventBracketPage({
  params,
  searchParams,
}: Props) {
  const [{ slug }, { division }] = await Promise.all([params, searchParams]);
  const frame = await loadEventFrame(slug);
  return (
    <EventSubPage
      frame={frame}
      lead="The match in play is marked live. Pin or follow a team on its page to see its path here."
      section="bracket"
      title="Bracket"
    >
      {(snapshot) => {
        const chosen = chosenDivision(snapshot, division, "bracket");
        return (
          <>
            <DivisionSwitcher
              activeId={chosen?.id}
              href={`/events/${slug}/bracket`}
              snapshot={snapshot}
            />
            <LiveBracket divisionId={chosen?.id} />
          </>
        );
      }}
    </EventSubPage>
  );
}
