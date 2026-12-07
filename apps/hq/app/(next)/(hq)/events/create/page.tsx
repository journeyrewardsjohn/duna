import { Button, ErrorState, NotConfigured } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { EventScreen, eventPage } from "@/components/events/event-screen";
import { EventStudio } from "@/components/events/event-studio";
import { loadStudio } from "@/components/events/events-data";
import {
  draftFromEditor,
  hasPrefill,
  isUuid,
  newDraft,
  prefillFrom,
} from "@/components/events/studio-model";
import { PageHeader } from "@/components/shell/page-header";
import { getHqSession } from "@/components/shell/hq-session";
import { ShellPage } from "@/components/shell/shell-context";
import { AccessDeniedState } from "@/lib/access-state";

export const metadata: Metadata = {
  title: "Event setup",
  description: "Create or edit a tournament in six steps.",
};

/**
 * The event setup (H-LIVE, on H-EVENTS-2's studio). `?draft=` opens a saved event inside its
 * workspace (header, tabs, live state); `?type=&title=&summary=&venue=&starts=`
 * is the public site's starter and opens the steps already filled in;
 * otherwise it opens on "Describe your event" with "Fill it in yourself"
 * beside it.
 */
export default async function EventStudioPage({
  searchParams,
}: {
  readonly searchParams: Promise<{
    readonly draft?: string;
    readonly type?: string;
    readonly title?: string;
    readonly summary?: string;
    readonly venue?: string;
    readonly starts?: string;
  }>;
}) {
  const query = await searchParams;
  if (query.type === "league") {
    // Leagues are seasons now: the starter's name and summary carry over.
    const carry = new URLSearchParams();
    if (query.title) carry.set("title", query.title.slice(0, 120));
    if (query.summary) carry.set("summary", query.summary.slice(0, 600));
    const search = carry.toString();
    redirect(`/events/leagues/create${search ? `?${search}` : ""}`);
  }
  const session = await getHqSession();
  if (session.access !== "operator") return null; // the shell says why
  const draftId = isUuid(query.draft) ? query.draft : undefined;
  const prefill = prefillFrom(query);
  const ask = (
    <ShellPage
      askLabel="Event studio"
      askStarters={[
        "Draft a doubles tournament with two divisions and a waitlist",
        "What should our entry fees be, based on our last events?",
        "Which courts are free on Saturday mornings?",
      ]}
      crumb={draftId ? undefined : "Create tournament"}
    />
  );
  const load = await loadStudio(draftId);
  if (load.state === "missing") notFound();
  if (load.state === "denied") {
    return (
      <div className="ev">
        {ask}
        <AccessDeniedState area="Creating events" />
      </div>
    );
  }
  if (load.state === "error") {
    return (
      <div className="ev">
        {ask}
        <ErrorState
          message="The event studio didn't load. Nothing was changed."
          reference={load.reference}
          title="The studio is unavailable"
        />
      </div>
    );
  }
  if (load.state === "fixture") {
    return (
      <div className="ev">
        {ask}
        <PageHeader
          back={{
            href: `/events/${load.sessionId}`,
            label: "Back to the event",
          }}
          title="Event studio"
        />
        <NotConfigured
          canSetUp
          feature="Editing the demo club's events"
          needs="the club's own data"
          setup={
            <Button href="/events/create" variant="secondary">
              Try a new event instead
            </Button>
          }
        />
      </div>
    );
  }

  const fresh = newDraft({
    prefill,
    venues: load.context.venues,
    timeZone: load.context.timeZone,
    nowMs: Date.now(),
  });
  if (load.editor) {
    const found = await eventPage(load.editor.id);
    if (found.kind === "state") return found.node;
    return (
      <EventScreen
        askStarters={[
          "What's still missing before we publish?",
          "Add a women's division like the open one",
        ]}
        loaded={found.loaded}
        tab="settings"
      >
        <EventStudio
          context={load.context}
          initial={draftFromEditor(load.editor)}
          key={load.editor.id}
          startWith="form"
        />
      </EventScreen>
    );
  }
  return (
    <div className="ev">
      {ask}
      <PageHeader
        back={{ href: "/events", label: "Events" }}
        description="Describe it and let Duna draft it, or fill it in yourself. It stays private until you publish."
        title="Create tournament"
      />
      <EventStudio
        context={load.context}
        initial={fresh}
        startWith={hasPrefill(prefill) ? "form" : "describe"}
      />
    </div>
  );
}
