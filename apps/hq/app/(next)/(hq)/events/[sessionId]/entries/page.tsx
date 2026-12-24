import { ErrorState } from "@duna/ui/tideline";
import { EventClubs } from "@/components/events/event-clubs";
import { EventEntries } from "@/components/events/event-entries";
import { EventScreen, eventPage } from "@/components/events/event-screen";
import { settle } from "@/components/training/training-data";
import { getServerCaller } from "@/lib/api";

/** Teams clubs entered themselves; absent when this person can't see them. */
async function loadClubEntries(sessionId: string) {
  const caller = await getServerCaller();
  return settle(
    () => caller.operator.clubEntries.list({ sessionId }),
    "event-club-entries",
  );
}

/** An event › Divisions and entries: the field, the waitlist and check-in. */
export default async function EventEntriesPage({
  params,
}: {
  readonly params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await params;
  const found = await eventPage(sessionId);
  if (found.kind === "state") return found.node;
  const { loaded } = found;
  const clubs = loaded.view.competition
    ? await loadClubEntries(sessionId)
    : undefined;
  return (
    <EventScreen
      askStarters={[
        "Who is on the waitlist?",
        "Which teams still owe money?",
        "Who hasn't checked in?",
      ]}
      loaded={loaded}
      tab="entries"
    >
      {clubs?.state === "ok" ? (
        <EventClubs
          canRefund={loaded.context.permissions.money}
          entries={clubs.data.entries}
          sessionId={sessionId}
        />
      ) : clubs?.state === "error" ? (
        <ErrorState
          compact
          reference={clubs.reference}
          title="Could not load the clubs that entered"
        />
      ) : null}
      <EventEntries
        permissions={loaded.context.permissions}
        view={loaded.view}
      />
    </EventScreen>
  );
}
