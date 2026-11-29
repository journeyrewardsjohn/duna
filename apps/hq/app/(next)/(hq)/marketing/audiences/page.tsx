import { Button } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { AudienceList } from "@/components/marketing/audience-list";
import {
  loadAudienceReferences,
  loadAudiences,
  marketingContext,
} from "@/components/marketing/marketing-data";
import { peopleCount } from "@/components/marketing/marketing-model";
import { MarketingScreen } from "@/components/marketing/marketing-screen";
import { MarketingBlockState } from "@/components/marketing/marketing-states";
import { PageSection } from "@/components/shell/page-header";

export const metadata: Metadata = { title: "Audiences" };

/**
 * Marketing › Audiences (H-MARKETING): named groups with their rule in
 * words, how many people each holds today and who some of them are.
 */
export default async function AudiencesPage() {
  const context = await marketingContext();
  const [audiences, references] =
    context.session.access === "operator" && context.canReadAudiences
      ? await Promise.all([loadAudiences(), loadAudienceReferences()])
      : [undefined, []];
  const canCreate = context.canWriteAudiences && context.capabilities.audiences;
  const data = audiences?.state === "ok" ? audiences.data : undefined;
  return (
    <MarketingScreen
      actions={
        canCreate && data?.audiences.length ? (
          <Button href="/marketing/audiences/create" variant="primary">
            New audience
          </Button>
        ) : undefined
      }
      askLabel="Audiences"
      askStarters={[
        "Build an audience of juniors' parents",
        "Who would be in an audience of new members?",
      ]}
      description={
        data
          ? `Groups to send campaigns to · ${peopleCount(data.everyoneCount)} at ${context.organization}`
          : "Groups to send campaigns to"
      }
      tab="audiences"
      title="Marketing"
    >
      <PageSection flush id="audiences" title="Audiences">
        {!audiences ? null : audiences.state !== "ok" ? (
          <MarketingBlockState
            loaded={audiences}
            organization={context.organization}
            retryHref="/marketing/audiences"
            what="your audiences"
          />
        ) : (
          <AudienceList
            audiences={audiences.data.audiences}
            canCreate={canCreate}
            references={references}
          />
        )}
      </PageSection>
    </MarketingScreen>
  );
}
