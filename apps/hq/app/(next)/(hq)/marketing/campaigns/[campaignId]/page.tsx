import { Chip } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { CampaignDraftActions } from "@/components/marketing/campaign-actions";
import { CampaignDeliveries } from "@/components/marketing/campaign-deliveries";
import { CampaignReview } from "@/components/marketing/campaign-review";
import {
  loadCampaign,
  marketingContext,
} from "@/components/marketing/marketing-data";
import {
  campaignStatusWords,
  peopleCount,
} from "@/components/marketing/marketing-model";
import { MarketingScreen } from "@/components/marketing/marketing-screen";
import { MarketingBlockState } from "@/components/marketing/marketing-states";
import { PageSection } from "@/components/shell/page-header";

export const metadata: Metadata = { title: "Campaign" };

/**
 * Marketing › a campaign (H-MARKETING): before sending, its open review with
 * the one Send; after, each person's channel and delivery, or why it wasn't
 * sent to them.
 */
export default async function CampaignPage({
  params,
}: {
  readonly params: Promise<{ campaignId: string }>;
}) {
  const [{ campaignId }, context] = await Promise.all([
    params,
    marketingContext(),
  ]);
  const loaded =
    context.session.access === "operator" && context.canReadCampaigns
      ? await loadCampaign(campaignId)
      : undefined;
  const campaign = loaded?.state === "ok" ? loaded.data : undefined;
  const status = campaign ? campaignStatusWords[campaign.status] : undefined;
  const reached = campaign?.deliveries.filter((d) => d.status !== "not-sent");
  const notSent = campaign?.deliveries.filter((d) => d.status === "not-sent");
  return (
    <MarketingScreen
      askLabel={campaign ? `The ${campaign.name} campaign` : "Campaign"}
      askStarters={["Who didn't get this campaign, and why?"]}
      back={{ href: "/marketing", label: "Campaigns" }}
      crumb={campaign?.name ?? "Campaign"}
      description={
        campaign
          ? campaign.audienceName
            ? `To ${campaign.audienceName}`
            : "No audience chosen yet"
          : undefined
      }
      showTabs={false}
      tab="campaigns"
      title={campaign?.name ?? "Campaign"}
    >
      {!loaded ? null : loaded.state !== "ok" ? (
        <MarketingBlockState
          backHref="/marketing"
          loaded={loaded}
          organization={context.organization}
          retryHref={`/marketing/campaigns/${campaignId}`}
          what="this campaign"
        />
      ) : campaign && campaign.review && campaign.status === "ready" ? (
        <>
          <CampaignReview
            canSend={context.canSendCampaigns}
            organization={context.organization}
            review={campaign.review}
          />
          {context.canProposeCampaigns ? (
            <CampaignDraftActions
              audienceId={campaign.audienceId}
              body={campaign.body}
              campaignId={campaign.campaignId}
              canReview
              hasOpenReview
              name={campaign.name}
            />
          ) : null}
        </>
      ) : campaign ? (
        <>
          <PageSection
            aside={
              status ? <Chip tone={status.tone}>{status.label}</Chip> : null
            }
            id="message"
            title="The message"
          >
            <p className="mk-message">{campaign.body}</p>
            {campaign.status === "draft" ? (
              <p className="mk-quiet">
                Not sent. Its review expired or it was saved before reviews
                existed; review it again to send it.
              </p>
            ) : campaign.status === "cancelled" ? (
              <p className="mk-quiet">Cancelled before it was sent.</p>
            ) : null}
          </PageSection>
          {campaign.status === "draft" && context.canProposeCampaigns ? (
            <CampaignDraftActions
              audienceId={campaign.audienceId}
              body={campaign.body}
              campaignId={campaign.campaignId}
              canReview={context.capabilities.campaigns}
              hasOpenReview={false}
              name={campaign.name}
            />
          ) : null}
          {reached && reached.length ? (
            <PageSection
              aside={
                <Chip
                  kind="metric"
                  value={reached.length.toLocaleString("en-US")}
                >
                  {reached.length === 1 ? "Person" : "People"}
                </Chip>
              }
              flush
              id="delivered"
              title="Who it went to"
            >
              <CampaignDeliveries deliveries={reached} />
            </PageSection>
          ) : campaign.status === "sent" ? (
            <PageSection id="delivered" title="Who it went to">
              <p className="mk-quiet">
                Nobody could be reached when it was sent.
              </p>
            </PageSection>
          ) : null}
          {notSent && notSent.length ? (
            <PageSection
              flush
              id="not-sent"
              title={`Not sent to ${peopleCount(notSent.length)}`}
            >
              <CampaignDeliveries deliveries={notSent} />
            </PageSection>
          ) : null}
        </>
      ) : null}
    </MarketingScreen>
  );
}
