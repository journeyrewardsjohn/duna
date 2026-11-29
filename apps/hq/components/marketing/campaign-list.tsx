import type { MarketingCampaignSummary } from "@duna/api";
import {
  Button,
  Chip,
  EmptyFirstUse,
  rallyStyle,
  riseClassName,
} from "@duna/ui/tideline";
import Link from "next/link";
import { campaignStatusWords, peopleCount } from "./marketing-model";

function dateOf(value: string) {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(
    new Date(value),
  );
}

/**
 * The club's campaigns, newest first: name, state, audience, and how many
 * people it reached. No open or click rates: Duna doesn't measure them, so
 * they aren't shown.
 */
export function CampaignList({
  campaigns,
  canCompose,
}: {
  readonly campaigns: readonly MarketingCampaignSummary[];
  readonly canCompose: boolean;
}) {
  if (campaigns.length === 0)
    return (
      <EmptyFirstUse
        action={
          canCompose ? (
            <Button href="/marketing/create" variant="primary">
              New campaign
            </Button>
          ) : undefined
        }
        description={
          canCompose
            ? "Write one message, choose an audience, check who gets it and on which channel, then send. Each person gets it in their own conversation with the club."
            : "Nobody at the club has sent a campaign yet."
        }
        icon="send"
        title="No campaigns yet"
      />
    );
  return (
    <ul aria-label="Campaigns" className="mk-rows">
      {campaigns.map((campaign, index) => {
        const status = campaignStatusWords[campaign.status];
        return (
          <li
            className={`mk-row mk-row--link ${riseClassName()}`}
            key={campaign.campaignId}
            style={rallyStyle(index)}
          >
            <Link
              className="mk-row__link"
              href={`/marketing/campaigns/${campaign.campaignId}`}
            >
              <span className="mk-row__label">
                {campaign.name}
                <Chip tone={status.tone}>{status.label}</Chip>
              </span>
              <span className="mk-row__meta">
                {campaign.audienceName ? (
                  <span>{campaign.audienceName}</span>
                ) : null}
                {campaign.status === "sent" &&
                campaign.sentCount !== undefined ? (
                  <span>Sent to {peopleCount(campaign.sentCount)}</span>
                ) : campaign.recipientCount !== undefined &&
                  campaign.status === "ready" ? (
                  <span>Reaches {peopleCount(campaign.recipientCount)}</span>
                ) : null}
                <span>
                  {campaign.sentAt
                    ? `Sent ${dateOf(campaign.sentAt)}`
                    : `Started ${dateOf(campaign.createdAt)}`}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
