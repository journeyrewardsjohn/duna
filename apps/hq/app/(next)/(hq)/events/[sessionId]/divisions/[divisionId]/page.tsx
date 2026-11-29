import { notFound } from "next/navigation";
import { EventDivision } from "@/components/events/event-division";
import { EventScreen, eventPage } from "@/components/events/event-screen";

/**
 * An event › Divisions and entries › one division: its readiness, field and
 * waitlist, seeds, size, the draw and its pools, and its matches. Inside the
 * event's workspace, so the header, tabs and live state stay.
 */
export default async function EventDivisionPage({
  params,
}: {
  readonly params: Promise<{ sessionId: string; divisionId: string }>;
}) {
  const { sessionId, divisionId } = await params;
  const found = await eventPage(sessionId);
  if (found.kind === "state") return found.node;
  const { loaded } = found;
  const division = loaded.view.divisions.find(
    (entry) => entry.id === divisionId,
  );
  const detail = loaded.details.find(
    (entry) => entry.division.id === divisionId,
  );
  if (!division || !detail) notFound();
  return (
    <EventScreen
      askStarters={[
        `Who is waiting in ${division.name}?`,
        `Which ${division.name} matches have no court yet?`,
        "Suggest pools that keep clubmates apart",
      ]}
      loaded={loaded}
      tab="entries"
    >
      <EventDivision
        capabilities={loaded.context.capabilities}
        detail={detail}
        division={division}
        permissions={loaded.context.permissions}
        view={loaded.view}
      />
    </EventScreen>
  );
}
