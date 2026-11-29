import { hqHref } from "@duna/core/hq-routes";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CourtCreate } from "@/components/setup/court-create";
import { loadWorkspace } from "@/components/setup/setup-data";
import { SetupScreen, setupContext } from "@/components/setup/setup-screen";
import { SetupBlockState } from "@/components/setup/setup-states";

export const metadata: Metadata = { title: "Add a court" };

/** Adds one court to a place; hours, prices and rules follow on the court. */
export default async function CreateCourtPage({
  params,
}: {
  readonly params: Promise<{ venueId: string }>;
}) {
  const { venueId } = await params;
  const context = await setupContext();
  const workspace = await loadWorkspace();
  if (workspace.state !== "ok") {
    return (
      <SetupScreen
        askLabel="Add a court"
        askStarters={[]}
        tab="places"
        title="Add a court"
      >
        <div className="hqs-section">
          <SetupBlockState
            loaded={workspace}
            organization={context.organization}
            retryHref={hqHref("placeCourtCreate", { venueId })}
            what="this place"
          />
        </div>
      </SetupScreen>
    );
  }
  const data = workspace.data;
  const venue = data.venues.find((item) => item.id === venueId);
  if (!venue) notFound();
  const membershipConfigured = data.catalog.some(
    (item) =>
      item.type === "plan" &&
      item.subtype === "membership" &&
      item.status === "active",
  );
  return (
    <SetupScreen
      askLabel={`Add a court at ${venue.name}`}
      askStarters={[
        `Add two lit sand courts at ${venue.name}`,
        "What do courts need before people can book them?",
      ]}
      crumb={venue.name}
      description={`${venue.name}. After saving, set its weekly hours and price.`}
      parentHref={hqHref("place", { venueId })}
      tab="places"
      title="Add a court"
    >
      <div className="hqs-section">
        <CourtCreate
          membershipConfigured={membershipConfigured}
          organizationId={data.organization.id}
          ratePlans={data.ratePlans}
          venueId={venue.id}
          venueName={venue.name}
        />
      </div>
    </SetupScreen>
  );
}
