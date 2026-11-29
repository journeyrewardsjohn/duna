import { Button } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { AccessDeniedState } from "@/lib/access-state";
import { AudienceEditor } from "@/components/marketing/audience-editor";
import {
  loadAudiencePeople,
  loadAudienceReferences,
  loadAudiences,
  marketingContext,
} from "@/components/marketing/marketing-data";
import { MarketingScreen } from "@/components/marketing/marketing-screen";
import { MarketingBlockState } from "@/components/marketing/marketing-states";

export const metadata: Metadata = { title: "New audience" };

/** Marketing › Audiences › New (H-MARKETING). */
export default async function NewAudiencePage() {
  const context = await marketingContext();
  const allowed =
    context.session.access === "operator" &&
    context.canWriteAudiences &&
    context.capabilities.audiences;
  const [people, audiences, references] = allowed
    ? await Promise.all([
        loadAudiencePeople(),
        loadAudiences(),
        loadAudienceReferences(),
      ])
    : [undefined, undefined, []];
  return (
    <MarketingScreen
      askLabel="New audience"
      askStarters={["Which rules would find lapsed members?"]}
      back={{ href: "/marketing/audiences", label: "Audiences" }}
      crumb="New audience"
      description="Choose people, set rules, or both, and see who is in it before you save"
      showTabs={false}
      tab="audiences"
      title="New audience"
    >
      {!allowed ? (
        <div className="hqs-state">
          <AccessDeniedState
            action={
              <Button href="/marketing/audiences" variant="secondary">
                Back to audiences
              </Button>
            }
            area="new audiences"
            grantedBy={`an owner or manager of ${context.organization}`}
          />
        </div>
      ) : people && people.state !== "ok" ? (
        <MarketingBlockState
          loaded={people}
          organization={context.organization}
          retryHref="/marketing/audiences/create"
          what="the people at your club"
        />
      ) : people?.state === "ok" ? (
        <div className="hqs-section mk-pad">
          <AudienceEditor
            canSeePaymentRules={
              audiences?.state === "ok" && audiences.data.canSeePaymentRules
            }
            canUseRules={
              audiences?.state === "ok" && audiences.data.canUseRules
            }
            people={people.data}
            references={references}
          />
        </div>
      ) : null}
    </MarketingScreen>
  );
}
