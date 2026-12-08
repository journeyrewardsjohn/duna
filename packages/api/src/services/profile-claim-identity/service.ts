/**
 * Profile-claim identity checks: Stripe Identity (a document plus a live
 * selfie) for claims on professional profiles, and for any claim a Super
 * Admin asks to check. Rules in ./rule.ts; product and data handling in
 * docs/product/identity-verification.md.
 *
 * A claim that needs a check is stored as a `sand.profile-claim-review` job
 * in status `identity-required`: it is not in the Super Admin queue and the
 * claimed profile stays open. It moves to `review-required` when Stripe
 * verifies the player (flagged verified, or flagged with the mismatch), or
 * when the player chooses to send it without verifying (flagged unverified).
 *
 * Duna stores only the session status, the session id, and the verified
 * first name, last name and date of birth. `verified_outputs` is read once,
 * expanded, when the session is verified; document images and numbers are
 * never requested or stored.
 */
import {
  auditLog,
  externalPlayerProfiles,
  getDatabase,
  identityVerificationSessions,
  importSources,
  importedMatches,
  messages,
  people,
  professionalEvents,
  ratings,
  workflowJobs,
} from "@duna/db";
import { ageOnDate } from "@duna/core";
import { competitionLevelForEvent, drawRoundOf } from "@duna/rating";
import { and, desc, eq, inArray, isNull, max, sql } from "drizzle-orm";
import type Stripe from "stripe";
import { stableHash } from "../../canonical";
import type { ApiActor } from "../../context";
import { getStripeClient, isStripeConfigured } from "../../payments";
import { canonicalPublicWebUrl } from "../../public-web-url";
import {
  CLAIM_IDENTITY_MISMATCH_LABELS,
  PROFESSIONAL_DUNA_RATING,
  claimNeedsIdentityVerification,
  compareVerifiedIdentity,
  isMinorOn,
  isProfessionalSource,
  isoDateOfBirth,
  playerStatusFor,
  type ClaimIdentityMismatch,
  type ClaimIdentityPlayerStatus,
  type ClaimIdentityReason,
} from "./rule";

export const PROFILE_CLAIM_JOB = "sand.profile-claim-review";
/** A claim waiting for the player's identity check (not yet in review). */
export const CLAIM_IDENTITY_PENDING_STATUS = "identity-required";
export const CLAIM_IDENTITY_PURPOSE = "profile-claim";

export class ProfileClaimIdentityError extends Error {
  constructor(
    readonly code:
      "NOT_CONFIGURED" | "NOT_FOUND" | "FORBIDDEN" | "MINOR" | "CONFLICT",
    message: string,
  ) {
    super(message);
    this.name = "ProfileClaimIdentityError";
  }
}

/**
 * The claim's identity record, the one model every surface reads (the job
 * payload's `identityVerification`): `not-required`, `unverified` (a check
 * is wanted and not yet verified, whether the claim waits for it or was sent
 * without it) or `verified`.
 */
export type ClaimIdentityRecord = "not-required" | "unverified" | "verified";

export function claimIdentityRecord(payload: unknown): ClaimIdentityRecord {
  const value = unknownRecord(payload).identityVerification;
  return value === "unverified" || value === "verified"
    ? value
    : "not-required";
}

/** The record plus the details the job carries in `identityCheck`. */
export interface ClaimIdentityPolicy {
  readonly record: ClaimIdentityRecord;
  readonly required: boolean;
  readonly reasons: readonly ClaimIdentityReason[];
  readonly optedOutAt?: string;
  readonly requestedAt?: string;
  readonly requestedByPersonId?: string;
}

type PersonRow = typeof people.$inferSelect;

function unknownRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** `identityCheck` as stored, without the record. */
function checkDetails(payload: unknown) {
  const policy = claimIdentityPolicy(payload);
  return {
    reasons: policy.reasons,
    ...(policy.optedOutAt ? { optedOutAt: policy.optedOutAt } : {}),
    ...(policy.requestedAt ? { requestedAt: policy.requestedAt } : {}),
    ...(policy.requestedByPersonId
      ? { requestedByPersonId: policy.requestedByPersonId }
      : {}),
  };
}

export function claimIdentityPolicy(payload: unknown): ClaimIdentityPolicy {
  const record = claimIdentityRecord(payload);
  const check = unknownRecord(unknownRecord(payload).identityCheck);
  const reasons = Array.isArray(check.reasons)
    ? check.reasons.filter(
        (reason): reason is ClaimIdentityReason =>
          reason === "pro-history" || reason === "duna-rating",
      )
    : [];
  return {
    record,
    required: record !== "not-required",
    reasons,
    ...(typeof check.optedOutAt === "string"
      ? { optedOutAt: check.optedOutAt }
      : {}),
    ...(typeof check.requestedAt === "string"
      ? { requestedAt: check.requestedAt }
      : {}),
    ...(typeof check.requestedByPersonId === "string"
      ? { requestedByPersonId: check.requestedByPersonId }
      : {}),
  };
}

function subjectIsMinor(subject: PersonRow, now: Date): boolean {
  return subject.isMinor || isMinorOn(subject.birthDate, now);
}

/**
 * The facts the needs-verification rule reads, for one claimed profile. The
 * main-draw scan (imported results by participant) runs only when the
 * cheaper signals have not already decided it.
 */
async function claimIdentitySignals(targetPersonId: string) {
  const database = getDatabase();
  const [target, sources, rating] = await Promise.all([
    database.query.people.findFirst({ where: eq(people.id, targetPersonId) }),
    database
      .select({
        slug: importSources.slug,
        isProfessional: externalPlayerProfiles.isProfessional,
      })
      .from(externalPlayerProfiles)
      .innerJoin(
        importSources,
        eq(externalPlayerProfiles.sourceId, importSources.id),
      )
      .where(eq(externalPlayerProfiles.personId, targetPersonId)),
    database
      .select({ display: max(ratings.display) })
      .from(ratings)
      .where(eq(ratings.personId, targetPersonId)),
  ]);
  const isProfessional = target?.isProfessional === true;
  const proSourceLinked = sources.some(
    (source) => source.isProfessional || isProfessionalSource(source.slug),
  );
  const dunaRating = rating[0]?.display ?? null;
  const decided =
    isProfessional ||
    proSourceLinked ||
    (dunaRating !== null && dunaRating >= PROFESSIONAL_DUNA_RATING);
  const draws = decided
    ? []
    : await database
        .select({
          source: importSources.slug,
          title: importedMatches.title,
          roundLabel: importedMatches.roundLabel,
          category: professionalEvents.category,
        })
        .from(importedMatches)
        .innerJoin(
          importSources,
          eq(importSources.id, importedMatches.sourceId),
        )
        .leftJoin(
          professionalEvents,
          and(
            eq(professionalEvents.sourceId, importedMatches.sourceId),
            eq(
              professionalEvents.externalEventId,
              importedMatches.externalEventId,
            ),
          ),
        )
        .where(
          sql`${importedMatches.participants} @> ${JSON.stringify([
            { personId: targetPersonId },
          ])}::jsonb`,
        )
        .limit(200);
  const mainDrawResults = draws.filter((row) => {
    if (drawRoundOf(row.roundLabel) !== "main") return false;
    const level = competitionLevelForEvent(row);
    return level === "elite" || level === "pro";
  }).length;
  return {
    isProfessional,
    proSourceLinked,
    mainDrawResults,
    dunaRating,
  };
}

/**
 * The identity gate `requestProfileClaim` applies before it stores a claim:
 * whether the claim waits for a check, its record (`unverified` while it
 * does), and the reasons it carries in `identityCheck`. Every profile in the
 * claim counts; `professionalEvidence` is the claim's own pro evidence (a
 * pro flag, pro source or world ranking).
 */
export async function profileClaimIdentityGate(input: {
  readonly subject: PersonRow;
  readonly targetPersonIds: readonly string[];
  readonly professionalEvidence: boolean;
  readonly now: Date;
}): Promise<{
  readonly pending: boolean;
  readonly record: ClaimIdentityRecord;
  readonly check: { readonly reasons: readonly ClaimIdentityReason[] };
}> {
  const minor = subjectIsMinor(input.subject, input.now);
  const reasons = new Set<ClaimIdentityReason>(
    input.professionalEvidence && !minor ? ["pro-history"] : [],
  );
  if (!minor) {
    for (const targetPersonId of input.targetPersonIds) {
      const signals = await claimIdentitySignals(targetPersonId);
      for (const reason of claimNeedsIdentityVerification({
        ...signals,
        subjectIsMinor: false,
      }).reasons) {
        reasons.add(reason);
      }
    }
  }
  const pending = reasons.size > 0;
  return {
    pending,
    record: pending ? "unverified" : "not-required",
    check: { reasons: [...reasons] },
  };
}

async function loadClaimJob(claimId: string) {
  const job = await getDatabase().query.workflowJobs.findFirst({
    where: and(
      eq(workflowJobs.id, claimId),
      eq(workflowJobs.kind, PROFILE_CLAIM_JOB),
    ),
  });
  if (!job) {
    throw new ProfileClaimIdentityError(
      "NOT_FOUND",
      "That profile claim was not found.",
    );
  }
  const payload = unknownRecord(job.payload);
  const subjectPersonId =
    typeof payload.subjectPersonId === "string" ? payload.subjectPersonId : "";
  const targetPersonId =
    typeof payload.targetPersonId === "string" ? payload.targetPersonId : "";
  const requestedByPersonId =
    typeof payload.requestedByPersonId === "string"
      ? payload.requestedByPersonId
      : subjectPersonId;
  return { job, payload, subjectPersonId, targetPersonId, requestedByPersonId };
}

/** The claimant themselves (never a guardian: minors are never verified). */
function assertClaimant(
  actor: ApiActor,
  claim: Awaited<ReturnType<typeof loadClaimJob>>,
) {
  if (
    actor.personId !== claim.subjectPersonId &&
    actor.personId !== claim.requestedByPersonId
  ) {
    throw new ProfileClaimIdentityError(
      "FORBIDDEN",
      "Only the player who made this claim can do this.",
    );
  }
}

async function latestClaimSession(claimId: string) {
  return getDatabase().query.identityVerificationSessions.findFirst({
    where: and(
      eq(identityVerificationSessions.claimJobId, claimId),
      eq(identityVerificationSessions.purpose, CLAIM_IDENTITY_PURPOSE),
    ),
    orderBy: desc(identityVerificationSessions.createdAt),
  });
}

function storedStatus(
  status: string,
  eventType?: string,
): "requires-input" | "processing" | "verified" | "canceled" | "redacted" {
  if (eventType === "identity.verification_session.redacted") return "redacted";
  if (status === "verified") return "verified";
  if (status === "processing") return "processing";
  if (status === "canceled") return "canceled";
  return "requires-input";
}

export interface ProfileClaimIdentityView {
  readonly claimId: string;
  /** Where the claim is: waiting for the check, in review, or decided. */
  readonly claimStatus: "identity-required" | "review-required" | "decided";
  readonly configured: boolean;
  readonly required: boolean;
  readonly requested: boolean;
  readonly reasons: ClaimIdentityReason[];
  readonly status: ClaimIdentityPlayerStatus;
  readonly sentWithoutVerifying: boolean;
}

function viewFor(
  claim: Awaited<ReturnType<typeof loadClaimJob>>,
  session: Awaited<ReturnType<typeof latestClaimSession>>,
): ProfileClaimIdentityView {
  const policy = claimIdentityPolicy(claim.payload);
  return {
    claimId: claim.job.id,
    claimStatus:
      claim.job.status === CLAIM_IDENTITY_PENDING_STATUS
        ? "identity-required"
        : claim.job.status === "review-required"
          ? "review-required"
          : "decided",
    configured: isStripeConfigured(),
    required: policy.required,
    requested: Boolean(policy.requestedAt),
    reasons: [...policy.reasons],
    status: playerStatusFor(session?.status, session?.lastErrorCode),
    sentWithoutVerifying: Boolean(policy.optedOutAt),
  };
}

/**
 * The player's view of one claim's identity check. When a session is still
 * open it is read from Stripe too (status only), so the app can show the
 * result as soon as the hosted flow closes even if the webhook is late.
 */
export async function loadProfileClaimIdentity(input: {
  readonly actor: ApiActor;
  readonly claimId: string;
  readonly now: Date;
}): Promise<ProfileClaimIdentityView> {
  const claim = await loadClaimJob(input.claimId);
  assertClaimant(input.actor, claim);
  let session = await latestClaimSession(claim.job.id);
  if (
    session &&
    isStripeConfigured() &&
    (session.status === "requires-input" || session.status === "processing")
  ) {
    const object =
      await getStripeClient().identity.verificationSessions.retrieve(
        session.providerSessionId,
      );
    if (storedStatus(object.status) !== session.status) {
      await synchronizeProfileClaimIdentity({
        verificationId: session.id,
        object: JSON.parse(JSON.stringify(object)) as Record<string, unknown>,
        eventType: `identity.verification_session.${object.status}`,
        occurredAt: input.now,
        traceId: `poll:${session.id}`,
      });
      session = await latestClaimSession(claim.job.id);
    }
  }
  return viewFor(claim, session);
}

/**
 * Opens (or reopens) the Stripe-hosted check for a claim and returns its
 * URL. The web returns to duna.coach; the player app returns through the
 * `duna://identity-check` link.
 */
export async function startProfileClaimIdentityCheck(input: {
  readonly actor: ApiActor;
  readonly claimId: string;
  readonly platform: "web" | "app";
  readonly idempotencyKey: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<{
  readonly verificationId: string;
  readonly status: ClaimIdentityPlayerStatus;
  readonly url?: string;
}> {
  if (!isStripeConfigured()) {
    throw new ProfileClaimIdentityError(
      "NOT_CONFIGURED",
      "ID checks aren’t set up yet. You can send your claim without one.",
    );
  }
  const database = getDatabase();
  const claim = await loadClaimJob(input.claimId);
  assertClaimant(input.actor, claim);
  if (
    claim.job.status !== CLAIM_IDENTITY_PENDING_STATUS &&
    claim.job.status !== "review-required"
  ) {
    throw new ProfileClaimIdentityError(
      "CONFLICT",
      "This claim has already been decided.",
    );
  }
  const subject = await database.query.people.findFirst({
    where: eq(people.id, claim.subjectPersonId),
  });
  if (!subject || input.actor.personId !== subject.id) {
    throw new ProfileClaimIdentityError(
      "FORBIDDEN",
      "Only the player on the claim can verify their ID.",
    );
  }
  if (subjectIsMinor(subject, input.now)) {
    throw new ProfileClaimIdentityError(
      "MINOR",
      "Duna never checks a junior’s ID. A parent or guardian confirms a junior’s claim.",
    );
  }
  const current = await latestClaimSession(claim.job.id);
  if (current?.status === "verified") {
    return { verificationId: current.id, status: "verified" };
  }
  if (
    current?.status === "requires-input" ||
    current?.status === "processing"
  ) {
    const open = await getStripeClient().identity.verificationSessions.retrieve(
      current.providerSessionId,
    );
    if (open.status === "processing") {
      return { verificationId: current.id, status: "in-progress" };
    }
    if (open.status === "requires_input" && open.url) {
      return {
        verificationId: current.id,
        status: playerStatusFor("requires-input", open.last_error?.code),
        url: open.url,
      };
    }
  }
  const returnUrl = canonicalPublicWebUrl(
    `/identity-check/return?claim=${encodeURIComponent(claim.job.id)}&via=${input.platform}`,
  );
  const session = await getStripeClient().identity.verificationSessions.create(
    {
      type: "document",
      options: { document: { require_matching_selfie: true } },
      metadata: {
        dunaPersonId: subject.id,
        dunaClaimId: claim.job.id,
        purpose: CLAIM_IDENTITY_PURPOSE,
      },
      return_url: returnUrl,
    },
    {
      idempotencyKey: `duna-claim-identity-${claim.job.id}-${input.idempotencyKey}`,
    },
  );
  const verificationId = crypto.randomUUID();
  await database.batch([
    database.insert(identityVerificationSessions).values({
      id: verificationId,
      personId: subject.id,
      requestedByPersonId: input.actor.personId,
      provider: "stripe",
      providerSessionId: session.id,
      purpose: CLAIM_IDENTITY_PURPOSE,
      status: storedStatus(session.status),
      livemode: session.livemode,
      lastErrorCode: session.last_error?.code,
      claimJobId: claim.job.id,
      claimTargetPersonId: claim.targetPersonId || null,
      createdAt: input.now,
      updatedAt: input.now,
    }),
    database.insert(auditLog).values({
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "profile-claim.identity-check.started",
      entityType: "workflow-job",
      entityId: claim.job.id,
      afterHash: stableHash({
        providerSessionId: session.id,
        purpose: CLAIM_IDENTITY_PURPOSE,
        livemode: session.livemode,
      }),
      reason:
        "The player opened a Stripe-hosted ID check (document and selfie) for a profile claim.",
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  return {
    verificationId,
    status: "in-progress",
    ...(session.url ? { url: session.url } : {}),
  };
}

/** Moves a waiting claim into review and holds the claimed profile. */
function releaseToReview(input: {
  readonly claimId: string;
  readonly payload: Record<string, unknown>;
  readonly now: Date;
}) {
  const database = getDatabase();
  const job = database
    .update(workflowJobs)
    .set({
      status: "review-required",
      payload: input.payload,
      updatedAt: input.now,
    })
    .where(
      and(
        eq(workflowJobs.id, input.claimId),
        eq(workflowJobs.status, CLAIM_IDENTITY_PENDING_STATUS),
      ),
    );
  const targetPersonIds = claimTargetPersonIds(input.payload);
  if (targetPersonIds.length === 0) return [job];
  return [
    job,
    database
      .update(people)
      .set({ profileClaimStatus: "claim-pending", updatedAt: input.now })
      .where(
        and(
          inArray(people.id, targetPersonIds),
          eq(people.profileClaimStatus, "unclaimed"),
        ),
      ),
  ];
}

/** Every profile a claim covers (one claim can carry several imports). */
function claimTargetPersonIds(payload: Record<string, unknown>): string[] {
  const additional = Array.isArray(payload.additionalTargets)
    ? payload.additionalTargets.flatMap((value) => {
        const personId = unknownRecord(value).personId;
        return typeof personId === "string" ? [personId] : [];
      })
    : [];
  return [
    ...(typeof payload.targetPersonId === "string"
      ? [payload.targetPersonId]
      : []),
    ...additional,
  ];
}

/**
 * The player chooses to send the claim without an ID check. It goes to
 * review marked unverified; a Super Admin can still request a check.
 */
export async function sendProfileClaimWithoutIdentity(input: {
  readonly actor: ApiActor;
  readonly claimId: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<ProfileClaimIdentityView> {
  const database = getDatabase();
  const claim = await loadClaimJob(input.claimId);
  assertClaimant(input.actor, claim);
  if (claim.job.status === CLAIM_IDENTITY_PENDING_STATUS) {
    await database.batch([
      database.insert(auditLog).values({
        actorPersonId: input.actor.personId,
        actorType: "person",
        action: "profile-claim.identity-check.skipped",
        entityType: "workflow-job",
        entityId: claim.job.id,
        reason:
          "The player sent a professional profile claim without an ID check; it is marked unverified for review.",
        traceId: input.requestId,
        ipAddress: input.ipAddress,
        createdAt: input.now,
      }),
      ...releaseToReview({
        claimId: claim.job.id,
        payload: {
          ...claim.payload,
          identityVerification: "unverified",
          identityCheck: {
            ...checkDetails(claim.payload),
            optedOutAt: input.now.toISOString(),
          },
        },
        now: input.now,
      }),
    ]);
  }
  return loadProfileClaimIdentity({
    actor: input.actor,
    claimId: claim.job.id,
    now: input.now,
  });
}

/**
 * A Super Admin asks for an ID check on any claim in review. The player is
 * told in Duna (in-app and push). Asking twice does not message twice.
 */
export async function requestProfileClaimIdentityCheck(input: {
  readonly actor: ApiActor;
  readonly claimId: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<{ readonly claimId: string; readonly notified: boolean }> {
  if (!input.actor.roles.includes("super-admin")) {
    throw new ProfileClaimIdentityError(
      "FORBIDDEN",
      "Only a super administrator can request an ID check.",
    );
  }
  const database = getDatabase();
  const claim = await loadClaimJob(input.claimId);
  if (
    claim.job.status !== "review-required" &&
    claim.job.status !== CLAIM_IDENTITY_PENDING_STATUS
  ) {
    throw new ProfileClaimIdentityError(
      "CONFLICT",
      "That claim is no longer waiting for review.",
    );
  }
  const subject = await database.query.people.findFirst({
    where: eq(people.id, claim.subjectPersonId),
  });
  if (!subject) {
    throw new ProfileClaimIdentityError(
      "NOT_FOUND",
      "The player on this claim was not found.",
    );
  }
  if (subjectIsMinor(subject, input.now)) {
    throw new ProfileClaimIdentityError(
      "MINOR",
      "Duna never checks a junior’s ID. Review a junior’s claim with their guardian.",
    );
  }
  const policy = claimIdentityPolicy(claim.payload);
  if (policy.requestedAt) {
    return { claimId: claim.job.id, notified: false };
  }
  const updated = await database
    .update(workflowJobs)
    .set({
      payload: {
        ...claim.payload,
        // A requested check makes any claim's record "unverified" until
        // the player verifies.
        identityVerification:
          policy.record === "verified" ? "verified" : "unverified",
        identityCheck: {
          ...checkDetails(claim.payload),
          requestedAt: input.now.toISOString(),
          requestedByPersonId: input.actor.personId,
        },
      },
      updatedAt: input.now,
    })
    .where(
      and(
        eq(workflowJobs.id, claim.job.id),
        sql`${workflowJobs.payload} -> 'identityCheck' ->> 'requestedAt' IS NULL`,
      ),
    )
    .returning({ id: workflowJobs.id });
  if (updated.length === 0) return { claimId: claim.job.id, notified: false };
  const link = canonicalPublicWebUrl(
    `/app/identity-check?claim=${encodeURIComponent(claim.job.id)}`,
  );
  await database.batch([
    database.insert(messages).values(
      (["in-app", "push"] as const).map((channel) => ({
        recipientPersonId: subject.id,
        channel,
        kind: "profile-claim-id-check",
        subject: "Duna needs a quick ID check",
        body: `To finish your profile claim, verify your ID. Stripe checks your ID and a selfie; Duna only receives your verified name and date of birth. ${link}`,
        status: "queued",
        scheduledAt: input.now,
        createdAt: input.now,
        updatedAt: input.now,
      })),
    ),
    database.insert(auditLog).values({
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "profile-claim.identity-check.requested",
      entityType: "workflow-job",
      entityId: claim.job.id,
      reason: "A super administrator requested an ID check on a profile claim.",
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  return { claimId: claim.job.id, notified: true };
}

/**
 * Applies one Stripe Identity status for a profile-claim session (from the
 * webhook, or from a status read). Idempotent: a verified session reads
 * `verified_outputs` exactly once (guarded by `match_status IS NULL`), and a
 * verified session is never moved back.
 */
export async function synchronizeProfileClaimIdentity(input: {
  readonly verificationId: string;
  readonly object: Readonly<Record<string, unknown>>;
  readonly eventType: string;
  readonly occurredAt: Date;
  readonly traceId: string;
}): Promise<void> {
  const database = getDatabase();
  const row = await database.query.identityVerificationSessions.findFirst({
    where: eq(identityVerificationSessions.id, input.verificationId),
  });
  if (!row) return;
  const status = storedStatus(
    typeof input.object.status === "string" ? input.object.status : "",
    input.eventType,
  );
  const lastError = unknownRecord(input.object.last_error);
  const lastErrorCode =
    typeof lastError.code === "string" ? lastError.code : null;
  if (row.status === "verified" && status !== "redacted") {
    if (row.matchStatus) return;
  } else if (status !== "verified") {
    if (row.status === status && row.lastErrorCode === lastErrorCode) return;
    await database.batch([
      database
        .update(identityVerificationSessions)
        .set({
          status,
          lastErrorCode,
          ...(status === "processing" ? { submittedAt: input.occurredAt } : {}),
          ...(status === "redacted"
            ? {
                redactedAt: input.occurredAt,
                verifiedGivenName: null,
                verifiedFamilyName: null,
                verifiedBirthDate: null,
              }
            : {}),
          updatedAt: input.occurredAt,
        })
        .where(eq(identityVerificationSessions.id, row.id)),
      database.insert(auditLog).values({
        actorType: "system",
        action: `profile-claim.identity-check.${status}`,
        entityType: "identity-verification",
        entityId: row.id,
        afterHash: stableHash({ status, lastErrorCode }),
        reason: "Stripe Identity status changed for a profile claim.",
        traceId: input.traceId,
        createdAt: input.occurredAt,
      }),
    ]);
    return;
  }

  // Verified: read the verified outputs once, compare, store only the name
  // and date of birth.
  const session =
    await getStripeClient().identity.verificationSessions.retrieve(
      row.providerSessionId,
      { expand: ["verified_outputs"] },
    );
  const outputs: Stripe.Identity.VerificationSession.VerifiedOutputs | null =
    session.verified_outputs ?? null;
  const verified = {
    givenName: outputs?.first_name ?? null,
    familyName: outputs?.last_name ?? null,
    birthDate: isoDateOfBirth(outputs?.dob),
  };
  const subject = await database.query.people.findFirst({
    where: eq(people.id, row.personId),
  });
  const targetBirthDates = row.claimTargetPersonId
    ? await claimedRecordBirthDates(row.claimTargetPersonId)
    : [];
  const comparison = compareVerifiedIdentity({
    verified,
    profile: {
      legalGivenName: subject?.legalGivenName ?? null,
      legalFamilyName: subject?.legalFamilyName ?? null,
      birthDate: subject?.birthDate ?? null,
    },
    claimedRecordBirthDates: targetBirthDates,
  });
  const claimed = await database
    .update(identityVerificationSessions)
    .set({
      status: "verified",
      lastErrorCode: null,
      verifiedAt: input.occurredAt,
      submittedAt: row.submittedAt ?? input.occurredAt,
      verifiedGivenName: verified.givenName,
      verifiedFamilyName: verified.familyName,
      verifiedBirthDate: verified.birthDate,
      matchStatus: comparison.matched ? "matched" : "mismatched",
      mismatchReasons: [...comparison.reasons],
      updatedAt: input.occurredAt,
    })
    .where(
      and(
        eq(identityVerificationSessions.id, row.id),
        isNull(identityVerificationSessions.matchStatus),
      ),
    )
    .returning({ id: identityVerificationSessions.id });
  if (claimed.length === 0) return;

  const claim = row.claimJobId
    ? await database.query.workflowJobs.findFirst({
        where: eq(workflowJobs.id, row.claimJobId),
      })
    : undefined;
  const fill = comparison.fill;
  await database.batch([
    database.insert(auditLog).values({
      actorType: "system",
      action: comparison.matched
        ? "profile-claim.identity-check.verified"
        : "profile-claim.identity-check.mismatched",
      entityType: "identity-verification",
      entityId: row.id,
      // Never the verified values themselves: only the outcome.
      afterHash: stableHash({
        matched: comparison.matched,
        reasons: comparison.reasons,
        filled: Object.keys(fill),
      }),
      reason: comparison.matched
        ? "Stripe verified the player's ID and selfie; the verified name and date of birth match the profile."
        : `Stripe verified the player's ID and selfie; flagged for review: ${comparison.reasons.join(", ")}.`,
      traceId: input.traceId,
      createdAt: input.occurredAt,
    }),
    // Fill empty profile fields from the verified values; never overwrite
    // (the SQL guards hold even if the profile changed since it was read).
    ...(subject && (fill.legalGivenName || fill.legalFamilyName)
      ? [
          database
            .update(people)
            .set({
              legalGivenName: sql`coalesce(${people.legalGivenName}, ${fill.legalGivenName ?? null})`,
              legalFamilyName: sql`coalesce(${people.legalFamilyName}, ${fill.legalFamilyName ?? null})`,
              updatedAt: input.occurredAt,
            })
            .where(eq(people.id, subject.id)),
        ]
      : []),
    ...(subject && fill.birthDate
      ? [
          database
            .update(people)
            .set({
              ...birthDateFill(fill.birthDate, input.occurredAt),
              updatedAt: input.occurredAt,
            })
            .where(and(eq(people.id, subject.id), isNull(people.birthDate))),
        ]
      : []),
    // The claim's record becomes "verified" (the match result is shown with
    // it); a waiting claim moves into review.
    ...(claim && claim.status === CLAIM_IDENTITY_PENDING_STATUS
      ? releaseToReview({
          claimId: claim.id,
          payload: {
            ...unknownRecord(claim.payload),
            identityVerification: "verified",
          },
          now: input.occurredAt,
        })
      : []),
    ...(claim && claim.status === "review-required"
      ? [
          database
            .update(workflowJobs)
            .set({
              payload: {
                ...unknownRecord(claim.payload),
                identityVerification: "verified",
              },
              updatedAt: input.occurredAt,
            })
            .where(
              and(
                eq(workflowJobs.id, claim.id),
                eq(workflowJobs.status, "review-required"),
              ),
            ),
        ]
      : []),
  ]);
}

/** A birth date filled from Stripe sets the age band with it. */
function birthDateFill(birthDate: string, now: Date) {
  const age = ageOnDate(birthDate, now.toISOString());
  if (age === null) return {};
  const ageBand = age < 13 ? "under-13" : age < 18 ? "teen" : "adult";
  return {
    birthDate,
    ageBand,
    isMinor: ageBand !== "adult",
    ageVerifiedAt: now,
  } as const;
}

async function claimedRecordBirthDates(targetPersonId: string) {
  const database = getDatabase();
  const [target, sources] = await Promise.all([
    database.query.people.findFirst({ where: eq(people.id, targetPersonId) }),
    database
      .select({ birthDate: externalPlayerProfiles.birthDate })
      .from(externalPlayerProfiles)
      .where(eq(externalPlayerProfiles.personId, targetPersonId)),
  ]);
  return [
    ...new Set(
      [target?.birthDate, ...sources.map((source) => source.birthDate)].filter(
        (value): value is string => Boolean(value),
      ),
    ),
  ];
}

/** What a Super Admin sees about a claim's ID check. */
export interface ClaimIdentityReview {
  /** The claim's record (`identityVerification`). */
  readonly record: ClaimIdentityRecord;
  readonly required: boolean;
  readonly reasons: readonly ClaimIdentityReason[];
  readonly requested: boolean;
  readonly sentWithoutVerifying: boolean;
  readonly status: ClaimIdentityPlayerStatus;
  readonly match: "matched" | "mismatched" | null;
  readonly mismatchReasons: readonly ClaimIdentityMismatch[];
  /** The same, in plain words for review screens and agents. */
  readonly mismatchLabels: readonly string[];
  readonly verifiedAt?: string;
  readonly livemode?: boolean;
}

/** The ID-check summary for each claim job, for review screens and the MCP. */
export async function loadClaimIdentityReviews(
  claims: readonly { readonly id: string; readonly payload: unknown }[],
): Promise<Map<string, ClaimIdentityReview>> {
  const ids = claims.map((claim) => claim.id);
  const sessions =
    ids.length > 0
      ? await getDatabase()
          .select()
          .from(identityVerificationSessions)
          .where(
            and(
              inArray(identityVerificationSessions.claimJobId, ids),
              eq(identityVerificationSessions.purpose, CLAIM_IDENTITY_PURPOSE),
            ),
          )
          .orderBy(desc(identityVerificationSessions.createdAt))
      : [];
  const latest = new Map<string, (typeof sessions)[number]>();
  for (const session of sessions) {
    if (session.claimJobId && !latest.has(session.claimJobId)) {
      latest.set(session.claimJobId, session);
    }
  }
  return new Map(
    claims.map((claim) => {
      const policy = claimIdentityPolicy(claim.payload);
      const session = latest.get(claim.id);
      const mismatchReasons = (session?.mismatchReasons ?? []).filter(
        (reason): reason is ClaimIdentityMismatch =>
          reason in CLAIM_IDENTITY_MISMATCH_LABELS,
      );
      return [
        claim.id,
        {
          record: policy.record,
          required: policy.required,
          reasons: policy.reasons,
          requested: Boolean(policy.requestedAt),
          sentWithoutVerifying: Boolean(policy.optedOutAt),
          status: playerStatusFor(session?.status, session?.lastErrorCode),
          match:
            session?.matchStatus === "matched" ||
            session?.matchStatus === "mismatched"
              ? session.matchStatus
              : null,
          mismatchReasons,
          mismatchLabels: mismatchReasons.map(
            (reason) => CLAIM_IDENTITY_MISMATCH_LABELS[reason],
          ),
          ...(session?.verifiedAt
            ? { verifiedAt: session.verifiedAt.toISOString() }
            : {}),
          ...(session ? { livemode: session.livemode } : {}),
        },
      ];
    }),
  );
}
