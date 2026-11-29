import { hqHref } from "@duna/core/hq-routes";
import { ObjectHeader } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PlaceSubNav } from "@/components/setup/place-controls";
import { PlaceForm } from "@/components/setup/place-form";
import { RatePlanBuilder, RatePlanList } from "@/components/setup/place-prices";
import { placeAddress, placeStatus } from "@/components/setup/places";
import { loadWorkspace } from "@/components/setup/setup-data";
import { SetupScreen, setupContext } from "@/components/setup/setup-screen";
import { SetupBlockState } from "@/components/setup/setup-states";
import { hasScope } from "@/components/shell/hq-session";
import { PageSection } from "@/components/shell/page-header";
import { AccessDeniedState } from "@/lib/access-state";

export async function generateMetadata({
  params,
}: {
  readonly params: Promise<{ venueId: string }>;
}): Promise<Metadata> {
  const { venueId } = await params;
  const workspace = await loadWorkspace();
  const venue =
    workspace.state === "ok"
      ? workspace.data.venues.find((item) => item.id === venueId)
      : undefined;
  return { title: venue ? `${venue.name} details` : "Place details" };
}

/**
 * A place's details (kind, name, address and exact pin, picture, arrival
 * features) and the court prices that apply there.
 */
export default async function PlaceDetailsPage({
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
        askLabel="Place details"
        askStarters={[]}
        tab="places"
        title="Place details"
      >
        <div className="hqs-section">
          <SetupBlockState
            loaded={workspace}
            organization={context.organization}
            retryHref={hqHref("placeDetails", { venueId })}
            what="this place"
          />
        </div>
      </SetupScreen>
    );
  }
  const data = workspace.data;
  const venue = data.venues.find((item) => item.id === venueId);
  if (!venue) notFound();
  const status = placeStatus(venue);
  const courtIds = new Set(venue.courts.map((court) => court.id));
  const plans = data.ratePlans.filter((rate) =>
    rate.courtIds.some((id) => courtIds.has(id)),
  );
  const courtNames = new Map(
    venue.courts.map((court) => [court.id, court.name]),
  );
  const canPrice = hasScope(context.session, "payments:write");
  return (
    <SetupScreen
      askLabel={`${venue.name} details`}
      askStarters={[
        `Write a short description of ${venue.name} for players`,
        "Which courts have no price yet?",
      ]}
      crumb={venue.name}
      header={
        <ObjectHeader
          back={{ href: hqHref("places"), label: "Places and courts" }}
          description={placeAddress(venue) || "No address yet"}
          status={{ label: status.label, tone: status.tone }}
          subnav={
            <PlaceSubNav
              current="details"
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
      <PageSection id="details" title="Details">
        <PlaceForm
          initial={{
            locationKind: venue.locationKind,
            environment: venue.environment,
            name: venue.name,
            capacity: venue.capacity,
            timezone: venue.timezone,
            description: venue.description ?? "",
            address: {
              googlePlaceId: venue.googlePlaceId,
              addressLine1: venue.addressLine1,
              addressLine2: venue.addressLine2,
              locality: venue.locality,
              administrativeArea: venue.administrativeArea,
              postalCode: venue.postalCode,
              countryCode: venue.countryCode,
              latitude: venue.latitude,
              longitude: venue.longitude,
            },
            heroImageUrl: venue.heroImageUrl ?? "",
            amenities: venue.amenities,
            temporary: venue.temporary,
          }}
          key={venue.id}
          mode="edit"
          organizationId={data.organization.id}
          venueId={venue.id}
        />
      </PageSection>
      <PageSection id="prices" title="Court prices">
        <RatePlanList courtNames={courtNames} plans={plans} />
        {canPrice ? (
          <details className="pl-disclosure">
            <summary className="pl-disclosure__summary">
              Add a court price
            </summary>
            <RatePlanBuilder
              courts={venue.courts.map((court) => ({
                id: court.id,
                name: court.name,
              }))}
              currency={data.organization.currency}
              people={data.people}
            />
          </details>
        ) : (
          <AccessDeniedState
            area="Court prices"
            compact
            grantedBy={`an owner of ${context.organization}`}
          />
        )}
      </PageSection>
    </SetupScreen>
  );
}
