import { hqHref } from "@duna/core/hq-routes";
import type { Metadata } from "next";
import { DescribeToAsk } from "@/components/setup/place-ask";
import { PlaceForm } from "@/components/setup/place-form";
import { loadWorkspace } from "@/components/setup/setup-data";
import { SetupScreen, setupContext } from "@/components/setup/setup-screen";
import { SetupBlockState } from "@/components/setup/setup-states";
import { PageSection } from "@/components/shell/page-header";

export const metadata: Metadata = { title: "Add a place" };

/**
 * Club setup › Places › Add a place: describe it to Ask Duna, or fill it in
 * by hand. Either way it is a private draft until it is published.
 */
export default async function CreatePlacePage() {
  const context = await setupContext();
  const workspace = await loadWorkspace();
  return (
    <SetupScreen
      askLabel="Add a place"
      askStarters={[
        "Help me add a venue with two outdoor sand courts",
        "Set up a temporary location for a weekend tournament",
      ]}
      crumb="Add a place"
      description="Where you play: a beach, a park or a hall. Courts come next."
      parentHref={hqHref("places")}
      tab="places"
      title="Add venue"
    >
      <PageSection id="describe" title="Describe it">
        <DescribeToAsk
          examples={[
            "Help me add a venue with two outdoor sand courts.",
            "Set up a temporary location for a weekend tournament.",
          ]}
          noun="place"
        />
      </PageSection>
      <PageSection id="by-hand" title="Or fill it in by hand">
        {workspace.state !== "ok" ? (
          <SetupBlockState
            loaded={workspace}
            organization={context.organization}
            retryHref={hqHref("placeCreate")}
            what="your places"
          />
        ) : (
          <PlaceForm
            initial={{
              locationKind: "public-location",
              environment: "outdoor",
              name: "",
              capacity: 0,
              timezone: workspace.data.organization.timezone,
              description: "",
              address: { countryCode: "US" },
              heroImageUrl: "",
              amenities: [],
              temporary: false,
            }}
            mode="create"
            organizationId={workspace.data.organization.id}
          />
        )}
      </PageSection>
    </SetupScreen>
  );
}
