import { Button, Chip, FeatureOff } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { CampaignList } from "@/components/marketing/campaign-list";
import {
  loadCampaigns,
  loadJourneyDrafts,
  marketingContext,
} from "@/components/marketing/marketing-data";
import { MarketingScreen } from "@/components/marketing/marketing-screen";
import { MarketingBlockState } from "@/components/marketing/marketing-states";
import { PageSection } from "@/components/shell/page-header";

export const metadata: Metadata = { title: "Marketing" };

/**
 * Marketing › Campaigns (H-MARKETING): the club's campaigns and
 * announcements. A campaign is written once, reviewed (who gets it, on which
 * channel, who can't be reached and why) and sent only when a person
 * confirms. Journeys saved on the old page are listed, read-only.
 */
export default async function MarketingPage() {
  const context = await marketingContext();
  const ready =
    context.session.access === "operator" && context.canReadCampaigns;
  const [campaigns, journeys] = ready
    ? await Promise.all([loadCampaigns(), loadJourneyDrafts()])
    : [undefined, undefined];
  const canCompose =
    context.canProposeCampaigns && context.capabilities.campaigns;
  const hasAny = campaigns?.state === "ok" && campaigns.data.length > 0;
  const savedJourneys = journeys?.state === "ok" ? journeys.data : [];
  return (
    <MarketingScreen
      actions={
        canCompose && hasAny ? (
          <Button href="/marketing/create" variant="primary">
            New campaign
          </Button>
        ) : undefined
      }
      askLabel="Marketing"
      askStarters={[
        "Draft a message about our spring clinics",
        "Who hasn't played in a month?",
        "Which audience should hear about the new league?",
      ]}
      description={`Campaigns and announcements from ${context.organization}`}
      tab="campaigns"
      title="Marketing"
    >
      <PageSection flush id="campaigns" title="Campaigns">
        {!campaigns ? null : campaigns.state !== "ok" ? (
          <MarketingBlockState
            loaded={campaigns}
            organization={context.organization}
            retryHref="/marketing"
            what="your campaigns"
          />
        ) : (
          <CampaignList campaigns={campaigns.data} canCompose={canCompose} />
        )}
      </PageSection>
      {savedJourneys.length > 0 && !context.capabilities.automations ? (
        <PageSection flush id="journeys" title="Saved journeys">
          <div className="mk-pad">
            <FeatureOff
              compact
              feature="Automatic journeys"
              reason="Every club message is checked and confirmed by a person before it goes out, so these saved drafts don't send anything. Send one as a campaign instead."
            />
          </div>
          <ul aria-label="Saved journeys" className="mk-rows">
            {savedJourneys.map((journey) => (
              <li className="mk-row" key={journey.id}>
                <p className="mk-row__label">
                  {journey.name}
                  <Chip tone="neutral">Draft</Chip>
                </p>
                {journey.description ? (
                  <p className="mk-row__meta">{journey.description}</p>
                ) : null}
              </li>
            ))}
          </ul>
        </PageSection>
      ) : null}
    </MarketingScreen>
  );
}
