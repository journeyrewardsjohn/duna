import type { Metadata } from "next";
import { AccessDeniedState } from "@/lib/access-state";
import { CampaignComposer } from "@/components/marketing/campaign-composer";
import {
  loadAudiences,
  loadCampaign,
  loadChannels,
  marketingContext,
} from "@/components/marketing/marketing-data";
import { MarketingScreen } from "@/components/marketing/marketing-screen";
import { MarketingBlockState } from "@/components/marketing/marketing-states";
import { Button } from "@duna/ui/tideline";

export const metadata: Metadata = { title: "New campaign" };

/**
 * Marketing › New campaign (H-MARKETING): write it, choose the audience
 * (`?audience=<id>` starts with one chosen; `?from=<id>` continues a draft),
 * review, confirm.
 */
export default async function NewCampaignPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ audience?: string; from?: string }>;
}) {
  const [params, context] = await Promise.all([
    searchParams,
    marketingContext(),
  ]);
  const allowed =
    context.session.access === "operator" &&
    context.canProposeCampaigns &&
    context.capabilities.campaigns;
  const [audiences, channels, from] = allowed
    ? await Promise.all([
        loadAudiences(),
        loadChannels(),
        params.from ? loadCampaign(params.from) : Promise.resolve(undefined),
      ])
    : [undefined, undefined, undefined];
  const draft =
    from?.state === "ok" && from.data.status === "draft"
      ? from.data
      : undefined;
  const audienceList =
    audiences?.state === "ok" ? audiences.data.audiences : [];
  const preset =
    params.audience &&
    (params.audience === "everyone" ||
      audienceList.some((a) => a.id === params.audience && !a.restricted))
      ? params.audience
      : "";
  return (
    <MarketingScreen
      askLabel="New campaign"
      askStarters={[
        "Write a friendly message about our spring clinics",
        "Make this message shorter",
        "Which audience fits a junior camp?",
      ]}
      back={{ href: "/marketing", label: "Campaigns" }}
      crumb="New campaign"
      description="Write it once, check who gets it and on which channel, then send"
      showTabs={false}
      tab="campaigns"
      title="New campaign"
    >
      {!allowed ? (
        <div className="hqs-state">
          <AccessDeniedState
            action={
              <Button href="/marketing" variant="secondary">
                Back to campaigns
              </Button>
            }
            area="Writing campaigns"
            grantedBy={`an owner or manager of ${context.organization}`}
          />
        </div>
      ) : from && from.state !== "ok" ? (
        <MarketingBlockState
          backHref="/marketing"
          loaded={from}
          organization={context.organization}
          what="that campaign"
        />
      ) : (
        <div className="hqs-section mk-pad">
          <CampaignComposer
            audiences={audienceList}
            audiencesUnavailable={audiences?.state !== "ok"}
            canSend={context.canSendCampaigns}
            channels={channels?.state === "ok" ? channels.data : undefined}
            everyoneCount={
              audiences?.state === "ok"
                ? audiences.data.everyoneCount
                : undefined
            }
            initial={{
              ...(draft ? { campaignId: draft.campaignId } : {}),
              name: draft?.name ?? "",
              audienceId: preset,
              body: draft?.body ?? "",
            }}
            organization={context.organization}
          />
        </div>
      )}
    </MarketingScreen>
  );
}
