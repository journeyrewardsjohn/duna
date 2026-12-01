import { EmptyState } from "@duna/ui/tideline";
import { redirect } from "next/navigation";
import { deskAction } from "@/app/(next)/(hq)/events/live-actions";
import { EventDesk, type DeskLoad } from "@/components/events/event-desk";
import {
  deskIsOn,
  EventScreen,
  eventPage,
} from "@/components/events/event-screen";

/**
 * An event › Event-day desk: who is waiting for a court, every court, and
 * the court that is picked. On once the event is live.
 */
export default async function EventDeskPage({
  params,
}: {
  readonly params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await params;
  const found = await eventPage(sessionId);
  if (found.kind === "state") return found.node;
  const { loaded } = found;
  const { view } = loaded;
  if (!view.competition) redirect(`/events/${sessionId}`);
  const on = deskIsOn(view);
  let initial: DeskLoad = {};
  if (on) {
    const answer = await deskAction({ sessionId });
    initial = answer.ok
      ? { desk: answer.data }
      : answer.code === "denied"
        ? { denied: true }
        : {
            failure: { message: answer.message, reference: answer.reference },
          };
  }
  return (
    <EventScreen
      askStarters={[
        "Which court is free next?",
        "Who is waiting for a court?",
        "Which matches are running late?",
      ]}
      loaded={loaded}
      tab="desk"
    >
      {on ? (
        <EventDesk
          demo={loaded.context.demo}
          eventId={view.id}
          initial={initial}
          slug={view.slug}
          timeZone={view.timeZone}
          title={view.title}
        />
      ) : (
        <EmptyState
          description={
            view.stages?.current === "finished"
              ? "The event is finished and its results are confirmed. They are in Brackets and results."
              : "The desk turns on when the event goes live: every court, who is waiting, and the score of the court you pick. The event's header shows what is left before then."
          }
          icon="calendar"
          title={
            view.stages?.current === "finished"
              ? "The day is over"
              : "The desk opens when the event is live"
          }
        />
      )}
    </EventScreen>
  );
}
