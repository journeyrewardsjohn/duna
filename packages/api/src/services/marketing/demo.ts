/**
 * Marketing campaigns in demo mode (no Duna Database): the same review and
 * confirm rules over the demo club's people, kept in memory for the life of
 * the server. Nothing leaves the machine: demo mode never calls a messaging
 * provider. Everyone is reached in the Duna app (no outside channel has
 * production values in demo); a junior's verified guardian is reached too.
 */
import { createHash } from "node:crypto";
import {
  getAudienceBuilderWorkspace,
  resolveAudienceMembers,
} from "../../audience-service";
import type { ApiActor } from "../../context";
import type {
  MarketingCampaignDetail,
  MarketingCampaignReview,
  MarketingCampaignSummary,
} from "../../contracts/marketing";
import { MarketingCampaignError, MAX_CAMPAIGN_PEOPLE } from "./campaigns";

interface DemoCampaign {
  readonly detail: MarketingCampaignDetail;
  readonly organizationId: string;
}

const campaigns = new Map<string, DemoCampaign>();

/** The demo club's verified guardian for its one junior (see audience-service demo people). */
const demoGuardianOf: Readonly<Record<string, string>> = {
  "10000000-0000-4000-8000-000000000203":
    "10000000-0000-4000-8000-000000000204",
};

export function resetDemoCampaigns() {
  campaigns.clear();
}

export async function demoReviewCampaign(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly campaignId?: string;
  readonly name: string;
  readonly audienceId: string;
  readonly body: string;
  readonly now: Date;
}): Promise<MarketingCampaignReview> {
  const previous = input.campaignId
    ? campaigns.get(input.campaignId)
    : undefined;
  if (input.campaignId && previous?.organizationId !== input.organizationId)
    throw new MarketingCampaignError("NOT_FOUND", "Campaign not found.");
  if (previous && previous.detail.status !== "ready")
    throw new MarketingCampaignError(
      "CONFLICT",
      "This campaign was already sent or cancelled.",
    );
  const { people } = await getAudienceBuilderWorkspace(input.actor);
  const byId = new Map(people.map((person) => [person.id, person]));
  const resolved =
    input.audienceId === "everyone"
      ? {
          audience: { id: "everyone", name: "Everyone at the club" },
          personIds: people.map((person) => person.id),
          partial: false,
        }
      : await resolveAudienceMembers(input.actor, input.audienceId).then(
          (answer) => ({
            audience: answer.audience,
            personIds: answer.personIds,
            partial: answer.projectionStatus === "partial",
          }),
        );
  const personIds = resolved.personIds.filter(
    (id) => id !== input.actor.personId,
  );
  if (personIds.length === 0)
    throw new MarketingCampaignError(
      "PRECONDITION_FAILED",
      "Nobody is in this audience right now.",
    );
  if (personIds.length > MAX_CAMPAIGN_PEOPLE)
    throw new MarketingCampaignError(
      "PRECONDITION_FAILED",
      `This audience has ${personIds.length} people. A campaign reaches up to ${MAX_CAMPAIGN_PEOPLE} at a time; choose a smaller audience.`,
    );
  const recipients: MarketingCampaignReview["recipients"][number][] = [];
  for (const personId of personIds) {
    const person = byId.get(personId);
    if (!person) continue;
    recipients.push({
      personId,
      displayName: person.displayName,
      channel: "duna",
    });
    const guardianId = demoGuardianOf[personId];
    const guardian = guardianId ? byId.get(guardianId) : undefined;
    if (guardian && person.isMinor)
      recipients.push({
        personId: guardian.id,
        displayName: guardian.displayName,
        guardianOf: person.displayName,
        channel: "duna",
      });
  }
  recipients.sort((left, right) =>
    left.displayName.localeCompare(right.displayName),
  );
  const campaignId = previous?.detail.campaignId ?? crypto.randomUUID();
  const reviewHash = createHash("sha256")
    .update(
      JSON.stringify({
        body: input.body,
        recipients: recipients.map((r) => r.personId),
      }),
    )
    .digest("hex");
  const review: MarketingCampaignReview = {
    campaignId,
    name: input.name.trim(),
    body: input.body,
    audience: {
      id: resolved.audience.id,
      name: resolved.audience.name,
      ...("revision" in resolved.audience
        ? { revision: resolved.audience.revision }
        : {}),
      partial: resolved.partial,
    },
    reviewHash,
    expiresAt: new Date(input.now.getTime() + 15 * 60_000).toISOString(),
    recipients,
    unreachable: [],
    recipientCount: recipients.length,
    unreachableCount: 0,
    ...(recipients.some((recipient) => recipient.guardianOf)
      ? {
          guardianNote:
            "Guardians receive messages about the juniors they look after. Juniors see it in their Duna thread only.",
        }
      : {}),
  };
  campaigns.set(campaignId, {
    organizationId: input.organizationId,
    detail: {
      campaignId,
      name: review.name,
      status: "ready",
      audienceName: review.audience.name,
      audienceId: review.audience.id,
      recipientCount: review.recipientCount,
      createdAt: previous?.detail.createdAt ?? input.now.toISOString(),
      body: input.body,
      review,
      deliveries: [],
    },
  });
  return review;
}

function withoutReview(
  detail: MarketingCampaignDetail,
): MarketingCampaignDetail {
  const copy = { ...detail };
  delete (copy as { review?: unknown }).review;
  return copy;
}

function own(organizationId: string, campaignId: string): DemoCampaign {
  const found = campaigns.get(campaignId);
  if (!found || found.organizationId !== organizationId)
    throw new MarketingCampaignError("NOT_FOUND", "Campaign not found.");
  return found;
}

export function demoConfirmCampaign(input: {
  readonly organizationId: string;
  readonly campaignId: string;
  readonly reviewHash: string;
  readonly now: Date;
}): MarketingCampaignDetail {
  const found = own(input.organizationId, input.campaignId);
  const review = found.detail.review;
  if (found.detail.status === "sent") {
    if (review?.reviewHash === input.reviewHash) return found.detail;
    throw new MarketingCampaignError(
      "CONFLICT",
      "This campaign was already sent.",
    );
  }
  if (found.detail.status !== "ready" || !review)
    throw new MarketingCampaignError(
      "CONFLICT",
      "This campaign has no open review. Review it again.",
    );
  if (review.reviewHash !== input.reviewHash)
    throw new MarketingCampaignError(
      "CONFLICT",
      "The campaign changed since you reviewed it. Review it again.",
    );
  if (new Date(review.expiresAt) <= input.now)
    throw new MarketingCampaignError(
      "CONFLICT",
      "This review expired. Review it again.",
    );
  const sentAt = input.now.toISOString();
  const detail: MarketingCampaignDetail = {
    ...found.detail,
    status: "sent",
    sentAt,
    sentCount: review.recipientCount,
    deliveries: review.recipients.map((recipient) => ({
      personId: recipient.personId,
      displayName: recipient.displayName,
      ...(recipient.guardianOf ? { guardianOf: recipient.guardianOf } : {}),
      channel: recipient.channel,
      status: "sent" as const,
      at: sentAt,
    })),
  };
  campaigns.set(input.campaignId, { ...found, detail });
  return detail;
}

export function demoCancelCampaign(input: {
  readonly organizationId: string;
  readonly campaignId: string;
}): MarketingCampaignDetail {
  const found = own(input.organizationId, input.campaignId);
  if (found.detail.status !== "ready")
    throw new MarketingCampaignError(
      "CONFLICT",
      "Only a campaign that hasn't been sent can be cancelled.",
    );
  const detail: MarketingCampaignDetail = {
    ...withoutReview(found.detail),
    status: "cancelled",
  };
  campaigns.set(input.campaignId, { ...found, detail });
  return detail;
}

export function demoCampaigns(
  organizationId: string,
): readonly MarketingCampaignSummary[] {
  return [...campaigns.values()]
    .filter((entry) => entry.organizationId === organizationId)
    .map(({ detail }): MarketingCampaignSummary => ({
      campaignId: detail.campaignId,
      name: detail.name,
      status: detail.status,
      ...(detail.audienceName ? { audienceName: detail.audienceName } : {}),
      ...(detail.recipientCount !== undefined
        ? { recipientCount: detail.recipientCount }
        : {}),
      ...(detail.sentCount !== undefined
        ? { sentCount: detail.sentCount }
        : {}),
      createdAt: detail.createdAt,
      ...(detail.sentAt ? { sentAt: detail.sentAt } : {}),
    }))
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

export function demoCampaign(
  organizationId: string,
  campaignId: string,
  now: Date,
): MarketingCampaignDetail {
  const { detail } = own(organizationId, campaignId);
  if (
    detail.status === "ready" &&
    detail.review &&
    new Date(detail.review.expiresAt) <= now
  ) {
    return { ...withoutReview(detail), status: "draft" };
  }
  return detail;
}
