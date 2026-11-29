import { hqHref } from "@duna/core/hq-routes";
import { Notice, ObjectHeader } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hoursSummary } from "@/components/setup/court-model";
import { CourtWorkspace } from "@/components/setup/court-workspace";
import { loadWorkspace } from "@/components/setup/setup-data";
import { SetupScreen, setupContext } from "@/components/setup/setup-screen";
import { SetupBlockState } from "@/components/setup/setup-states";

export async function generateMetadata({
  params,
}: {
  readonly params: Promise<{ venueId: string; courtId: string }>;
}): Promise<Metadata> {
  const { venueId, courtId } = await params;
  const workspace = await loadWorkspace();
  const court =
    workspace.state === "ok"
      ? workspace.data.venues
          .find((venue) => venue.id === venueId)
          ?.courts.find((item) => item.id === courtId)
      : undefined;
  return { title: court?.name ?? "Court" };
}

/** One court: details, weekly hours and closures, booking rules. */
export default async function CourtPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ venueId: string; courtId: string }>;
  readonly searchParams: Promise<{ created?: string }>;
}) {
  const { venueId, courtId } = await params;
  const { created } = await searchParams;
  const context = await setupContext();
  const workspace = await loadWorkspace();
  if (workspace.state !== "ok") {
    return (
      <SetupScreen askLabel="Court" askStarters={[]} tab="places" title="Court">
        <div className="hqs-section">
          <SetupBlockState
            loaded={workspace}
            organization={context.organization}
            retryHref={hqHref("placeCourt", { venueId, courtId })}
            what="this court"
          />
        </div>
      </SetupScreen>
    );
  }
  const data = workspace.data;
  const venue = data.venues.find((item) => item.id === venueId);
  const court = venue?.courts.find((item) => item.id === courtId);
  if (!venue || !court) notFound();
  const membershipConfigured = data.catalog.some(
    (item) =>
      item.type === "plan" &&
      item.subtype === "membership" &&
      item.status === "active",
  );
  const surface =
    court.surface.charAt(0).toUpperCase() +
    court.surface.slice(1).replaceAll("-", " ");
  return (
    <SetupScreen
      askLabel={court.name}
      askStarters={[
        `Close ${court.name} on Mondays before 10 am`,
        `Open ${court.name} until 10 pm on weekdays`,
        `How busy was ${court.name} this month?`,
      ]}
      crumb={court.name}
      header={
        <ObjectHeader
          back={{
            href: hqHref("place", { venueId }),
            label: venue.name,
          }}
          description={`${surface} · up to ${court.capacity} players · ${court.lit ? "Lit after dark" : "Daylight only"}`}
          facts={[
            {
              label: "Weekly hours",
              value: hoursSummary(court.schedule),
            },
            {
              label: "Bookings, 30 days",
              value: String(court.utilization.bookingCount30d),
              numeric: true,
            },
            {
              label: "Used, 30 days",
              value: `${court.utilization.percent.toFixed(0)}%`,
              numeric: true,
            },
          ]}
          status={{
            label: court.status === "active" ? "Bookable" : "Draft",
            tone: court.status === "active" ? "positive" : "neutral",
          }}
          title={court.name}
        />
      }
      parentHref={hqHref("place", { venueId })}
      tab="places"
      title={court.name}
    >
      {created === "true" ? (
        <Notice role="status" tone="positive" title="Court saved as a draft">
          Set its weekly hours and check its price, then make it bookable.
        </Notice>
      ) : null}
      <div className="hqs-section">
        <CourtWorkspace
          court={court}
          membershipConfigured={membershipConfigured}
          organizationId={data.organization.id}
          ratePlans={data.ratePlans}
          venue={venue}
        />
      </div>
    </SetupScreen>
  );
}
