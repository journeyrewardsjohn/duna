/**
 * Marketing campaigns (H-MARKETING). A campaign is not a second way to send:
 * it is ONE Concierge Send review per person, each in that person's own
 * club ↔ person thread (so nobody sees who else got it), prepared together
 * and confirmed together by a person.
 *
 * - Review (`reviewCampaign`): the audience is evaluated on the server now
 *   (never a list from the caller); each person's thread is found or opened
 *   and Concierge prepares its review (one channel per person, guardians for
 *   juniors, blocks, STOP, quiet hours as `conversation` messages). Anyone
 *   who said no to club marketing on the channel they would be reached on
 *   is left out and their review withdrawn. Nothing is sent.
 * - Confirm (`confirmCampaign`): only for the review hash the person saw.
 *   Each person's send is confirmed through `confirmConciergeSend`, which
 *   recomputes the roster and channel and refuses anything that changed;
 *   a marketing opt-out recorded since the review is honoured too. Those
 *   people are reported "not sent" with the reason, never retried silently.
 *
 * Stored in `marketing_campaigns` (the review's proposal ids live in its
 * `segment` JSON); no new table. Logs carry ids and counts only.
 */
import { createHash } from "node:crypto";
import {
  auditLog,
  consents,
  getDatabase,
  marketingCampaigns,
  organizationParticipants,
} from "@duna/db";
import { log } from "@duna/observability";
import { and, desc, eq, inArray } from "drizzle-orm";
import { resolveAudienceMembers } from "../../audience-service";
import type { ApiActor } from "../../context";
import type {
  MarketingCampaignDelivery,
  MarketingCampaignDetail,
  MarketingCampaignReview,
  MarketingCampaignSummary,
  MarketingChannels,
  MarketingUnreachableReason,
} from "../../contracts/marketing";
import { loadChannelAvailability } from "../concierge/availability";
import { ensureConciergeThread } from "../concierge/handoff";
import {
  cancelConciergeSend,
  confirmConciergeSend,
  draftConciergeSend,
  loadConciergeDeliveries,
  loadConciergeProposal,
  type ConciergeProposalOutput,
} from "../concierge/proposals";
import { ConciergeError, type ConciergeChannel } from "../concierge/types";

/** One review per person: a campaign reaches this many people at a time. */
export const MAX_CAMPAIGN_PEOPLE = 250;
export const CAMPAIGN_SOURCE = "marketing.campaign";

export class MarketingCampaignError extends Error {
  constructor(
    readonly code:
      | "NOT_FOUND"
      | "FORBIDDEN"
      | "CONFLICT"
      | "PRECONDITION_FAILED"
      | "BAD_REQUEST",
    message: string,
  ) {
    super(message);
    this.name = "MarketingCampaignError";
  }
}

type Outcome =
  | "sent"
  | "changed-since-review"
  | "marketing-opt-out"
  | MarketingUnreachableReason;

interface CampaignSegment {
  readonly kind: "campaign-review";
  readonly audienceId: string;
  readonly audienceName: string;
  readonly audienceRevision?: number;
  readonly partial: boolean;
  readonly reviewHash: string;
  readonly expiresAt: string;
  /** Each person's Concierge review, as reviewed. */
  readonly sends: readonly {
    readonly personId: string;
    readonly proposalId: string;
    readonly contentHash: string;
    readonly reachable: boolean;
  }[];
  /** Reviews withdrawn because the person said no to club marketing. */
  readonly optedOut: readonly {
    readonly personId: string;
    readonly proposalId: string;
  }[];
  readonly outcomes?: readonly {
    readonly personId: string;
    readonly proposalId: string;
    readonly outcome: Outcome;
  }[];
}

type CampaignRow = typeof marketingCampaigns.$inferSelect;

function segmentOf(row: CampaignRow): CampaignSegment | undefined {
  const segment = row.segment as Partial<CampaignSegment> | null;
  return segment?.kind === "campaign-review"
    ? (segment as CampaignSegment)
    : undefined;
}

function hasScope(actor: ApiActor, scope: string) {
  return actor.scopes.includes("*") || actor.scopes.includes(scope);
}

/** The marketing consent a channel needs: email, phone (SMS-like) or app. */
export function marketingScopeFor(
  channel: ConciergeChannel,
): "marketing-email" | "marketing-sms" | "marketing-push" {
  if (channel === "email") return "marketing-email";
  if (channel === "whatsapp" || channel === "imessage") return "marketing-sms";
  return "marketing-push";
}

type MarketingScope = ReturnType<typeof marketingScopeFor>;

/** Each person's latest answer per marketing scope, where they gave one. */
async function marketingAnswers(
  personIds: readonly string[],
): Promise<ReadonlyMap<string, ReadonlyMap<string, boolean>>> {
  const answers = new Map<string, Map<string, boolean>>();
  if (personIds.length === 0) return answers;
  const rows = await getDatabase()
    .select({
      personId: consents.personId,
      scope: consents.scope,
      granted: consents.granted,
    })
    .from(consents)
    .where(
      and(
        inArray(consents.personId, [...new Set(personIds)]),
        inArray(consents.scope, [
          "marketing-email",
          "marketing-sms",
          "marketing-push",
        ]),
      ),
    )
    .orderBy(desc(consents.occurredAt));
  for (const row of rows) {
    const scopes = answers.get(row.personId) ?? new Map<string, boolean>();
    // Newest first: only the latest answer counts.
    if (!scopes.has(row.scope)) scopes.set(row.scope, row.granted);
    answers.set(row.personId, scopes);
  }
  return answers;
}

/**
 * Marketing by email or to a phone number needs a recorded yes (Marketing
 * Consent Terms, section 7.2). Inside Duna, a person can turn it off.
 */
function mayMarket(scope: MarketingScope, answer: boolean | undefined) {
  return scope === "marketing-push" ? answer !== false : answer === true;
}

interface ReviewedRecipient {
  readonly recipientId: string;
  readonly person: { readonly personId: string; readonly displayName: string };
  readonly guardianOf?: { readonly displayName: string };
  readonly channel?: ConciergeChannel;
  readonly unreachableReason?: Exclude<
    MarketingUnreachableReason,
    "marketing-opt-out"
  >;
}

/** A Concierge review's people, each with a channel or a reason. */
function recipientsOf(
  proposal: ConciergeProposalOutput,
): readonly ReviewedRecipient[] {
  return proposal.recipients as readonly ReviewedRecipient[];
}

function withoutConsent(
  proposal: ConciergeProposalOutput,
  answers: ReadonlyMap<string, ReadonlyMap<string, boolean>>,
): boolean {
  return recipientsOf(proposal).some((recipient) => {
    if (recipient.channel === undefined) return false;
    const scope = marketingScopeFor(recipient.channel);
    return !mayMarket(
      scope,
      answers.get(recipient.person.personId)?.get(scope),
    );
  });
}

export function campaignReviewHash(input: {
  readonly body: string;
  readonly sends: CampaignSegment["sends"];
  readonly optedOut: CampaignSegment["optedOut"];
}): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        body: input.body,
        sends: [...input.sends]
          .map((send) => `${send.proposalId}:${send.contentHash}`)
          .sort(),
        optedOut: input.optedOut.map((entry) => entry.personId).sort(),
      }),
    )
    .digest("hex");
}

async function everyoneAtTheClub(organizationId: string) {
  const rows = await getDatabase()
    .selectDistinct({ personId: organizationParticipants.personId })
    .from(organizationParticipants)
    .where(
      and(
        eq(organizationParticipants.organizationId, organizationId),
        eq(organizationParticipants.status, "active"),
      ),
    );
  return rows.map((row) => row.personId);
}

async function resolveAudience(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly audienceId: string;
}) {
  if (input.audienceId === "everyone") {
    return {
      audience: { id: "everyone", name: "Everyone at the club" },
      personIds: await everyoneAtTheClub(input.organizationId),
      partial: false,
    };
  }
  const resolved = await resolveAudienceMembers(input.actor, input.audienceId);
  return {
    audience: {
      id: resolved.audience.id,
      name: resolved.audience.name,
      revision: resolved.audience.revision,
      versionId: resolved.audience.versionId,
    },
    personIds: resolved.personIds,
    partial: resolved.projectionStatus === "partial",
  };
}

function reviewFrom(input: {
  readonly campaignId: string;
  readonly name: string;
  readonly body: string;
  readonly segment: CampaignSegment;
  readonly proposals: readonly ConciergeProposalOutput[];
}): MarketingCampaignReview {
  const optedOut = new Set(
    input.segment.optedOut.map((entry) => entry.proposalId),
  );
  const recipients: MarketingCampaignReview["recipients"][number][] = [];
  const unreachable: MarketingCampaignReview["unreachable"][number][] = [];
  let guardianNote: string | undefined;
  for (const proposal of input.proposals) {
    guardianNote ??= proposal.guardianNote;
    for (const recipient of recipientsOf(proposal)) {
      const base = {
        personId: recipient.person.personId,
        displayName: recipient.person.displayName,
        ...(recipient.guardianOf
          ? { guardianOf: recipient.guardianOf.displayName }
          : {}),
      };
      if (optedOut.has(proposal.proposalId))
        unreachable.push({ ...base, reason: "marketing-opt-out" });
      else if (recipient.channel)
        recipients.push({ ...base, channel: recipient.channel });
      else
        unreachable.push({
          ...base,
          reason: recipient.unreachableReason ?? "no-channel",
        });
    }
  }
  const byName = (
    left: { displayName: string },
    right: { displayName: string },
  ) => left.displayName.localeCompare(right.displayName);
  return {
    campaignId: input.campaignId,
    name: input.name,
    body: input.body,
    audience: {
      id: input.segment.audienceId,
      name: input.segment.audienceName,
      ...(input.segment.audienceRevision !== undefined
        ? { revision: input.segment.audienceRevision }
        : {}),
      partial: input.segment.partial,
    },
    reviewHash: input.segment.reviewHash,
    expiresAt: input.segment.expiresAt,
    recipients: recipients.sort(byName),
    unreachable: unreachable.sort(byName),
    recipientCount: recipients.length,
    unreachableCount: unreachable.length,
    ...(guardianNote ? { guardianNote } : {}),
  };
}

async function withdraw(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly proposalIds: readonly string[];
  readonly requestId: string;
  readonly now: Date;
}) {
  for (const proposalId of input.proposalIds) {
    try {
      await cancelConciergeSend({ ...input, proposalId });
    } catch (error) {
      // Already confirmed, cancelled or expired: nothing left to withdraw.
      if (!(error instanceof ConciergeError)) throw error;
    }
  }
}

async function loadRow(organizationId: string, campaignId: string) {
  const [row] = await getDatabase()
    .select()
    .from(marketingCampaigns)
    .where(
      and(
        eq(marketingCampaigns.id, campaignId),
        eq(marketingCampaigns.organizationId, organizationId),
      ),
    )
    .limit(1);
  if (!row)
    throw new MarketingCampaignError("NOT_FOUND", "Campaign not found.");
  return row;
}

/**
 * Prepare (or prepare again) a campaign's review: every person's channel or
 * the reason they can't be reached. Sends nothing.
 */
export async function reviewCampaign(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly campaignId?: string;
  readonly name: string;
  readonly audienceId: string;
  readonly body: string;
  readonly requestId: string;
  readonly now: Date;
}): Promise<MarketingCampaignReview> {
  if (!hasScope(input.actor, "audiences:read"))
    throw new MarketingCampaignError(
      "FORBIDDEN",
      "Choosing an audience needs access to audiences.",
    );
  const previous = input.campaignId
    ? await loadRow(input.organizationId, input.campaignId)
    : undefined;
  if (previous && previous.status !== "draft")
    throw new MarketingCampaignError(
      "CONFLICT",
      "This campaign was already sent or cancelled.",
    );
  const resolved = await resolveAudience(input);
  const personIds = [...new Set(resolved.personIds)].filter(
    (personId) => personId !== input.actor.personId,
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
  const oldSegment = previous ? segmentOf(previous) : undefined;
  if (oldSegment)
    await withdraw({
      ...input,
      proposalIds: [
        ...oldSegment.sends.map((send) => send.proposalId),
        ...oldSegment.optedOut.map((entry) => entry.proposalId),
      ],
    });

  const availability = await loadChannelAvailability({
    organizationId: input.organizationId,
  });
  const proposals: ConciergeProposalOutput[] = [];
  const owners = new Map<string, string>();
  for (const personId of personIds) {
    const conversationId = await ensureConciergeThread({
      actor: input.actor,
      organizationId: input.organizationId,
      contextType: "direct",
      contextId: personId,
      requestId: input.requestId,
      now: input.now,
    });
    const proposal = await draftConciergeSend({
      actor: input.actor,
      organizationId: input.organizationId,
      conversationId,
      body: input.body,
      draftedBy: "person",
      kind: "conversation",
      source: CAMPAIGN_SOURCE,
      requestId: input.requestId,
      now: input.now,
      availability,
    });
    proposals.push(proposal);
    owners.set(proposal.proposalId, personId);
  }
  const answers = await marketingAnswers(
    proposals.flatMap((proposal) =>
      proposal.recipients.map((recipient) => recipient.person.personId),
    ),
  );
  const optedOut = proposals
    .filter((proposal) => withoutConsent(proposal, answers))
    .map((proposal) => ({
      personId: owners.get(proposal.proposalId)!,
      proposalId: proposal.proposalId,
    }));
  await withdraw({
    ...input,
    proposalIds: optedOut.map((entry) => entry.proposalId),
  });
  const optedOutIds = new Set(optedOut.map((entry) => entry.proposalId));
  const sends = proposals
    .filter((proposal) => !optedOutIds.has(proposal.proposalId))
    .map((proposal) => ({
      personId: owners.get(proposal.proposalId)!,
      proposalId: proposal.proposalId,
      contentHash: proposal.contentHash,
      reachable: recipientsOf(proposal).some((recipient) => recipient.channel),
    }));
  const expiresAt = proposals
    .map((proposal) => proposal.expiresAt)
    .filter((value): value is string => Boolean(value))
    .sort()[0];
  const segment: CampaignSegment = {
    kind: "campaign-review",
    audienceId: resolved.audience.id,
    audienceName: resolved.audience.name,
    ...("revision" in resolved.audience &&
    resolved.audience.revision !== undefined
      ? { audienceRevision: resolved.audience.revision }
      : {}),
    partial: resolved.partial,
    reviewHash: campaignReviewHash({ body: input.body, sends, optedOut }),
    expiresAt:
      expiresAt ?? new Date(input.now.getTime() + 15 * 60_000).toISOString(),
    sends,
    optedOut,
  };
  const versionId =
    "versionId" in resolved.audience ? resolved.audience.versionId : undefined;
  const database = getDatabase();
  let campaignId = previous?.id;
  if (previous) {
    await database
      .update(marketingCampaigns)
      .set({
        name: input.name.trim(),
        body: input.body,
        audienceVersionId: versionId ?? null,
        segment: segment as unknown as Record<string, unknown>,
        updatedAt: input.now,
      })
      .where(eq(marketingCampaigns.id, previous.id));
  } else {
    const [created] = await database
      .insert(marketingCampaigns)
      .values({
        organizationId: input.organizationId,
        name: input.name.trim(),
        audienceVersionId: versionId ?? null,
        segment: segment as unknown as Record<string, unknown>,
        // Concierge chooses each person's channel; the row is not one channel.
        channel: "in-app",
        body: input.body,
        status: "draft",
        createdByPersonId: input.actor.personId,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .returning({ id: marketingCampaigns.id });
    campaignId = created!.id;
  }
  await database.insert(auditLog).values({
    organizationId: input.organizationId,
    actorPersonId: input.actor.personId,
    actorType: "person",
    action: "marketing.campaign_reviewed",
    entityType: "marketing_campaign",
    entityId: campaignId!,
    reason: `Campaign review prepared for ${sends.length} people (${optedOut.length} said no to club marketing).`,
    createdAt: input.now,
  });
  const review = reviewFrom({
    campaignId: campaignId!,
    name: input.name.trim(),
    body: input.body,
    segment,
    proposals,
  });
  log.info("marketing.campaign.reviewed", {
    organizationId: input.organizationId,
    campaignId,
    people: personIds.length,
    recipients: review.recipientCount,
    unreachable: review.unreachableCount,
    optedOut: optedOut.length,
  });
  return review;
}

/**
 * A person confirmed the review they saw: send each person's message
 * through Concierge. Refused if the review changed or expired.
 */
export async function confirmCampaign(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly campaignId: string;
  readonly reviewHash: string;
  readonly requestId: string;
  readonly now: Date;
}): Promise<MarketingCampaignDetail> {
  const row = await loadRow(input.organizationId, input.campaignId);
  const segment = segmentOf(row);
  if (row.status === "sent" || row.status === "sending") {
    if (segment?.reviewHash === input.reviewHash)
      return loadCampaign({ ...input });
    throw new MarketingCampaignError(
      "CONFLICT",
      "This campaign was already sent.",
    );
  }
  if (row.status !== "draft" || !segment)
    throw new MarketingCampaignError(
      "CONFLICT",
      "This campaign has no open review. Review it again.",
    );
  if (segment.reviewHash !== input.reviewHash)
    throw new MarketingCampaignError(
      "CONFLICT",
      "The campaign changed since you reviewed it. Review it again.",
    );
  if (new Date(segment.expiresAt) <= input.now)
    throw new MarketingCampaignError(
      "CONFLICT",
      "This review expired. Review it again.",
    );
  if (!segment.sends.some((send) => send.reachable))
    throw new MarketingCampaignError(
      "PRECONDITION_FAILED",
      "Nobody in this audience can be reached right now.",
    );
  const database = getDatabase();
  const [claimed] = await database
    .update(marketingCampaigns)
    .set({ status: "sending", updatedAt: input.now })
    .where(
      and(
        eq(marketingCampaigns.id, row.id),
        eq(marketingCampaigns.status, "draft"),
      ),
    )
    .returning({ id: marketingCampaigns.id });
  if (!claimed)
    throw new MarketingCampaignError(
      "CONFLICT",
      "This campaign is already being sent.",
    );

  const outcomes: { personId: string; proposalId: string; outcome: Outcome }[] =
    segment.optedOut.map((entry) => ({
      ...entry,
      outcome: "marketing-opt-out",
    }));
  // An opt-out recorded since the review wins over the review.
  const proposals = new Map<string, ConciergeProposalOutput>();
  for (const send of segment.sends) {
    proposals.set(
      send.proposalId,
      await loadConciergeProposal({
        organizationId: input.organizationId,
        proposalId: send.proposalId,
        now: input.now,
      }),
    );
  }
  const answers = await marketingAnswers(
    [...proposals.values()].flatMap((proposal) =>
      proposal.recipients.map((recipient) => recipient.person.personId),
    ),
  );
  for (const send of segment.sends) {
    const proposal = proposals.get(send.proposalId)!;
    if (withoutConsent(proposal, answers)) {
      await withdraw({ ...input, proposalIds: [send.proposalId] });
      outcomes.push({ ...send, outcome: "marketing-opt-out" });
      continue;
    }
    if (!send.reachable) {
      await withdraw({ ...input, proposalIds: [send.proposalId] });
      outcomes.push({
        ...send,
        outcome:
          recipientsOf(proposal).find(
            (recipient) => recipient.unreachableReason,
          )?.unreachableReason ?? "no-channel",
      });
      continue;
    }
    try {
      await confirmConciergeSend({
        actor: input.actor,
        organizationId: input.organizationId,
        proposalId: send.proposalId,
        contentHash: send.contentHash,
        requestId: input.requestId,
        now: input.now,
      });
      outcomes.push({ ...send, outcome: "sent" });
    } catch (error) {
      if (!(error instanceof ConciergeError)) throw error;
      await withdraw({ ...input, proposalIds: [send.proposalId] });
      outcomes.push({
        ...send,
        outcome:
          error.code === "PRECONDITION_FAILED"
            ? "no-channel"
            : "changed-since-review",
      });
    }
  }
  const sent = outcomes.filter((entry) => entry.outcome === "sent").length;
  await database
    .update(marketingCampaigns)
    .set({
      status: "sent",
      sentAt: input.now,
      updatedAt: input.now,
      segment: { ...segment, outcomes } as unknown as Record<string, unknown>,
    })
    .where(eq(marketingCampaigns.id, row.id));
  await database.insert(auditLog).values({
    organizationId: input.organizationId,
    actorPersonId: input.actor.personId,
    actorType: "person",
    action: "marketing.campaign_sent",
    entityType: "marketing_campaign",
    entityId: row.id,
    reason: `A person confirmed the campaign: sent to ${sent} of ${outcomes.length} people.`,
    createdAt: input.now,
  });
  log.info("marketing.campaign.sent", {
    organizationId: input.organizationId,
    campaignId: row.id,
    sent,
    notSent: outcomes.length - sent,
  });
  return loadCampaign({ ...input });
}

export async function cancelCampaign(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly campaignId: string;
  readonly requestId: string;
  readonly now: Date;
}): Promise<MarketingCampaignDetail> {
  const row = await loadRow(input.organizationId, input.campaignId);
  if (row.status !== "draft")
    throw new MarketingCampaignError(
      "CONFLICT",
      "Only a campaign that hasn't been sent can be cancelled.",
    );
  const segment = segmentOf(row);
  if (segment)
    await withdraw({
      ...input,
      proposalIds: segment.sends.map((send) => send.proposalId),
    });
  await getDatabase()
    .update(marketingCampaigns)
    .set({ status: "cancelled", updatedAt: input.now })
    .where(eq(marketingCampaigns.id, row.id));
  log.info("marketing.campaign.cancelled", {
    organizationId: input.organizationId,
    campaignId: row.id,
  });
  return loadCampaign(input);
}

function summaryOf(row: CampaignRow): MarketingCampaignSummary {
  const segment = segmentOf(row);
  const legacySegment = row.segment as { kind?: unknown } | null;
  const status: MarketingCampaignSummary["status"] =
    row.status === "sent"
      ? "sent"
      : row.status === "sending"
        ? "sending"
        : row.status === "cancelled"
          ? "cancelled"
          : segment
            ? "ready"
            : "draft";
  const sent = segment?.outcomes?.filter(
    (entry) => entry.outcome === "sent",
  ).length;
  return {
    campaignId: row.id,
    name: row.name,
    status,
    ...(segment
      ? { audienceName: segment.audienceName }
      : typeof legacySegment?.kind === "string"
        ? { audienceName: legacySegment.kind.replaceAll("-", " ") }
        : {}),
    ...(segment
      ? { recipientCount: segment.sends.filter((s) => s.reachable).length }
      : {}),
    ...(sent !== undefined ? { sentCount: sent } : {}),
    createdAt: row.createdAt.toISOString(),
    ...(row.sentAt ? { sentAt: row.sentAt.toISOString() } : {}),
  };
}

export async function listCampaigns(
  organizationId: string,
): Promise<readonly MarketingCampaignSummary[]> {
  const rows = await getDatabase()
    .select()
    .from(marketingCampaigns)
    .where(eq(marketingCampaigns.organizationId, organizationId))
    .orderBy(desc(marketingCampaigns.createdAt))
    .limit(100);
  return rows.map(summaryOf);
}

export async function loadCampaign(input: {
  readonly organizationId: string;
  readonly campaignId: string;
  readonly now: Date;
}): Promise<MarketingCampaignDetail> {
  const row = await loadRow(input.organizationId, input.campaignId);
  const segment = segmentOf(row);
  const summary = summaryOf(row);
  const base = {
    ...summary,
    body: row.body,
    ...(segment ? { audienceId: segment.audienceId } : {}),
  };
  if (!segment) return { ...base, deliveries: [] };
  if (row.status === "draft") {
    if (new Date(segment.expiresAt) <= input.now)
      return { ...base, status: "draft", deliveries: [] };
    const proposals = await Promise.all(
      [...segment.sends, ...segment.optedOut].map((send) =>
        loadConciergeProposal({
          organizationId: input.organizationId,
          proposalId: send.proposalId,
          now: input.now,
        }),
      ),
    );
    return {
      ...base,
      review: reviewFrom({
        campaignId: row.id,
        name: row.name,
        body: row.body,
        segment,
        proposals,
      }),
      deliveries: [],
    };
  }
  const deliveries: MarketingCampaignDelivery[] = [];
  for (const entry of segment.outcomes ?? []) {
    const proposal = await loadConciergeProposal({
      organizationId: input.organizationId,
      proposalId: entry.proposalId,
      now: input.now,
    });
    const guardianOf = new Map(
      proposal.recipients.flatMap((recipient) =>
        recipient.guardianOf
          ? [[recipient.recipientId, recipient.guardianOf.displayName] as const]
          : [],
      ),
    );
    if (entry.outcome === "sent") {
      const loaded = await loadConciergeDeliveries({
        organizationId: input.organizationId,
        proposalId: entry.proposalId,
      });
      for (const delivery of loaded.deliveries) {
        const at = delivery.readAt ?? delivery.deliveredAt ?? delivery.sentAt;
        deliveries.push({
          personId: delivery.person.personId,
          displayName: delivery.person.displayName,
          ...(guardianOf.has(delivery.recipientId)
            ? { guardianOf: guardianOf.get(delivery.recipientId) }
            : {}),
          channel: delivery.channel,
          status: delivery.status,
          ...(at ? { at } : {}),
        });
      }
      continue;
    }
    for (const recipient of recipientsOf(proposal)) {
      deliveries.push({
        personId: recipient.person.personId,
        displayName: recipient.person.displayName,
        ...(recipient.guardianOf
          ? { guardianOf: recipient.guardianOf.displayName }
          : {}),
        status: "not-sent",
        reason:
          entry.outcome === "marketing-opt-out" ||
          entry.outcome === "changed-since-review"
            ? entry.outcome
            : (recipient.unreachableReason ?? entry.outcome),
      });
    }
  }
  deliveries.sort((left, right) =>
    left.displayName.localeCompare(right.displayName),
  );
  return { ...base, deliveries };
}

export async function loadMarketingChannels(
  organizationId: string,
): Promise<MarketingChannels> {
  const availability = await loadChannelAvailability({ organizationId });
  return {
    channels: (["duna", "email", "imessage", "whatsapp"] as const).map(
      (channel) => ({ channel, availability: availability[channel] }),
    ),
  };
}
