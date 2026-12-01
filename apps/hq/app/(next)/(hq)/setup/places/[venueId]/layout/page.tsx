import { hqHref } from "@duna/core/hq-routes";
import { ObjectHeader } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LayoutStudio } from "@/components/setup/layout/layout-studio";
import { PlaceSubNav } from "@/components/setup/place-controls";
import { settle } from "@/components/setup/setup-data";
import { SetupScreen, setupContext } from "@/components/setup/setup-screen";
import { SetupBlockState } from "@/components/setup/setup-states";
import { getServerCaller } from "@/lib/api";

export const metadata: Metadata = { title: "Layout on the map" };

/**
 * The place layout studio: a place's courts and spaces drawn to scale as a
 * private draft, and published on purpose. The published layout is what the
 * public Courts page and the event-day court map draw.
 */
export default async function PlaceLayoutPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ venueId: string }>;
  readonly searchParams: Promise<{ layout?: string }>;
}) {
  const { venueId } = await params;
  const { layout } = await searchParams;
  const context = await setupContext();
  const caller = await getServerCaller();
  const loaded = await settle(
    () => caller.operator.venueLayoutWorkspace({ venueId }),
    "venueLayoutWorkspace",
  );
  if (loaded.state === "not-found") notFound();
  if (loaded.state !== "ok") {
    return (
      <SetupScreen
        askLabel="Place layout"
        askStarters={[]}
        tab="places"
        title="Layout on the map"
      >
        <div className="hqs-section">
          <SetupBlockState
            loaded={loaded}
            organization={context.organization}
            retryHref={hqHref("placeLayout", { venueId })}
            what="this place's layout"
          />
        </div>
      </SetupScreen>
    );
  }
  const workspace = loaded.data;
  if (workspace.venue.id !== venueId) notFound();
  const { venue } = workspace;
  return (
    <SetupScreen
      askLabel={`${venue.name} layout`}
      askStarters={[
        `Which courts at ${venue.name} are not on the map yet?`,
        "What do visitors see on the court map today?",
        "How should I number the courts?",
      ]}
      crumb={venue.name}
      header={
        <ObjectHeader
          back={{ href: hqHref("places"), label: "Places and courts" }}
          description={
            venue.environment === "indoor"
              ? "Indoors: drawn on a floor plan."
              : "Outdoors: drawn to scale where each court really is."
          }
          subnav={
            <PlaceSubNav
              current="layout"
              name={venue.name}
              venueId={venue.id}
            />
          }
          title={venue.name}
        />
      }
      parentHref={hqHref("places")}
      tab="places"
      title={venue.name}
    >
      <LayoutStudio
        initialLayoutId={layout}
        organizationId={context.session.organization?.id ?? ""}
        workspace={workspace}
      />
    </SetupScreen>
  );
}
