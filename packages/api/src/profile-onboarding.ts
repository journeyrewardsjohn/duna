import { randomBytes } from "node:crypto";
import {
  auditLog,
  getDatabase,
  guardianConsents,
  guardianInvitations,
  guardianships,
  people,
} from "@duna/db";
import { and, desc, eq, inArray } from "drizzle-orm";
import { stableHash } from "./canonical";
import { canonicalPublicWebUrl } from "./public-web-url";
import type { ApiActor } from "./context";
import {
  GUARDIAN_CONSENT_DISCLOSURE,
  GUARDIAN_CONSENT_DISCLOSURE_VERSION,
} from "./identity";

export class ProfileOnboardingError extends Error {
  constructor(
    readonly code:
      | "DATABASE_REQUIRED"
      | "PERSON_NOT_FOUND"
      | "SUBJECT_NOT_ALLOWED"
      | "MINOR_REQUIRED"
      | "ADULT_REQUIRED"
      | "INVITATION_NOT_FOUND"
      | "INVITATION_EXPIRED"
      | "INVITATION_ALREADY_CLAIMED",
    message: string,
  ) {
    super(message);
    this.name = "ProfileOnboardingError";
  }
}

function requireDatabase(): void {
  if (!process.env.DATABASE_URL) {
    throw new ProfileOnboardingError(
      "DATABASE_REQUIRED",
      "Profile onboarding requires the connected Duna database.",
    );
  }
}

export async function assertProfileSubjectAuthority(input: {
  readonly actor: ApiActor;
  readonly subjectPersonId?: string;
}) {
  const database = getDatabase();
  const subjectPersonId = input.subjectPersonId ?? input.actor.personId;
  const subject = await database.query.people.findFirst({
    where: eq(people.id, subjectPersonId),
  });
  if (!subject) {
    throw new ProfileOnboardingError(
      "PERSON_NOT_FOUND",
      "The player profile was not found.",
    );
  }
  if (subject.id === input.actor.personId) return subject;
  const guardian = await database.query.guardianships.findFirst({
    where: and(
      eq(guardianships.guardianId, input.actor.personId),
      eq(guardianships.minorId, subject.id),
      inArray(guardianships.reviewStatus, ["pending", "verified"]),
    ),
  });
  if (!guardian || input.actor.ageBand !== "adult") {
    throw new ProfileOnboardingError(
      "SUBJECT_NOT_ALLOWED",
      "Only the player or their connected parent or guardian can update this profile.",
    );
  }
  return subject;
}

/**
 * The playing details kept in Settings: legal name, height and the story in
 * the player's own words. The Duna Rating answers (level, years, college,
 * tours, Instagram) are saved by Duna Rating onboarding
 * (`services/rating-onboarding`).
 */
export async function updatePlayingProfile(input: {
  readonly actor: ApiActor;
  readonly subjectPersonId?: string;
  readonly legalGivenName: string;
  readonly legalMiddleName?: string | null;
  readonly legalFamilyName: string;
  readonly heightMillimeters?: number | null;
  readonly experienceSummary?: string | null;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}) {
  requireDatabase();
  const database = getDatabase();
  const subject = await assertProfileSubjectAuthority(input);
  const before = {
    legalGivenName: subject.legalGivenName,
    legalMiddleName: subject.legalMiddleName,
    legalFamilyName: subject.legalFamilyName,
    heightMillimeters: subject.heightMillimeters,
    experienceSummary: subject.experienceSummary,
  };
  const after = {
    legalGivenName: input.legalGivenName.trim(),
    legalMiddleName: input.legalMiddleName?.trim() || null,
    legalFamilyName: input.legalFamilyName.trim(),
    heightMillimeters: input.heightMillimeters ?? null,
    experienceSummary: input.experienceSummary?.trim() || null,
  };
  await database.batch([
    database
      .update(people)
      .set({ ...after, updatedAt: input.now })
      .where(eq(people.id, subject.id)),
    database.insert(auditLog).values({
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "profile.playing-details.updated",
      entityType: "person",
      entityId: subject.id,
      beforeHash: stableHash(before),
      afterHash: stableHash(after),
      reason:
        subject.id === input.actor.personId
          ? "Player updated their playing details."
          : "Connected parent or guardian updated a dependent's playing details.",
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  return { personId: subject.id };
}

function invitationTokenHash(token: string): string {
  return stableHash({ purpose: "guardian-invitation", token });
}

export async function createGuardianInvitation(input: {
  readonly actor: ApiActor;
  readonly subjectPersonId?: string;
  readonly relationship: string;
  readonly applicationOrigin: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}) {
  requireDatabase();
  const subject = await assertProfileSubjectAuthority(input);
  if (!subject.isMinor) {
    throw new ProfileOnboardingError(
      "MINOR_REQUIRED",
      "Guardian links are only created for a child or teen account.",
    );
  }
  return issueGuardianInvitation({
    minorId: subject.id,
    createdByPersonId: input.actor.personId,
    relationship: input.relationship,
    applicationOrigin: input.applicationOrigin,
    requestId: input.requestId,
    ipAddress: input.ipAddress,
    now: input.now,
  });
}

/**
 * Issues a guardian invitation link for a minor (the `/join/guardian/[token]`
 * flow): cancels any pending link, stores only the token hash, marks the
 * minor as needing a guardian and audits. Sends nothing. Callers check their
 * own authority first (the minor or their guardian above; club staff in
 * services/people).
 */
export async function issueGuardianInvitation(input: {
  readonly minorId: string;
  readonly createdByPersonId: string;
  readonly relationship: string;
  readonly applicationOrigin: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}) {
  requireDatabase();
  const database = getDatabase();
  const subject = { id: input.minorId };
  const token = randomBytes(32).toString("base64url");
  const tokenHash = invitationTokenHash(token);
  const expiresAt = new Date(input.now.getTime() + 14 * 24 * 60 * 60 * 1_000);
  await database
    .update(guardianInvitations)
    .set({
      status: "cancelled",
      cancelledAt: input.now,
      updatedAt: input.now,
    })
    .where(
      and(
        eq(guardianInvitations.minorId, subject.id),
        eq(guardianInvitations.status, "pending"),
      ),
    );
  const [invitation] = await database
    .insert(guardianInvitations)
    .values({
      minorId: subject.id,
      createdByPersonId: input.createdByPersonId,
      tokenHash,
      relationship: input.relationship,
      expiresAt,
      createdAt: input.now,
      updatedAt: input.now,
    })
    .returning({ id: guardianInvitations.id });
  if (!invitation) throw new Error("Guardian invitation could not be created");
  await database.batch([
    database
      .update(people)
      .set({
        profileOnboardingStatus: "guardian-required",
        updatedAt: input.now,
      })
      .where(eq(people.id, subject.id)),
    database.insert(auditLog).values({
      actorPersonId: input.createdByPersonId,
      actorType: "person",
      action: "guardianship.invitation.created",
      entityType: "guardian-invitation",
      entityId: invitation.id,
      afterHash: stableHash({
        minorId: subject.id,
        expiresAt,
        relationship: input.relationship,
      }),
      reason: "A protected guardian invitation link was created.",
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  return {
    invitationId: invitation.id,
    minorId: subject.id,
    inviteUrl: canonicalPublicWebUrl(
      `/join/guardian/${token}`,
      input.applicationOrigin,
    ),
    expiresAt: expiresAt.toISOString(),
  };
}

export async function loadGuardianInvitation(token: string, now: Date) {
  requireDatabase();
  const database = getDatabase();
  const invitation = await database.query.guardianInvitations.findFirst({
    where: eq(guardianInvitations.tokenHash, invitationTokenHash(token)),
  });
  if (!invitation) return undefined;
  const minor = await database.query.people.findFirst({
    where: eq(people.id, invitation.minorId),
  });
  if (!minor) return undefined;
  const storedStatus: "pending" | "claimed" | "expired" | "cancelled" = [
    "pending",
    "claimed",
    "expired",
    "cancelled",
  ].includes(invitation.status)
    ? (invitation.status as "pending" | "claimed" | "expired" | "cancelled")
    : "expired";
  const status: "pending" | "claimed" | "expired" | "cancelled" =
    storedStatus === "pending" && invitation.expiresAt <= now
      ? "expired"
      : storedStatus;
  return {
    invitationId: invitation.id,
    childDisplayName: minor.displayName,
    relationship: invitation.relationship,
    status,
    expiresAt: invitation.expiresAt.toISOString(),
  };
}

export async function claimGuardianInvitation(input: {
  readonly actor: ApiActor;
  readonly token: string;
  readonly consentConfirmed: true;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly userAgent?: string;
  readonly now: Date;
}) {
  requireDatabase();
  const database = getDatabase();
  const guardian = await database.query.people.findFirst({
    where: eq(people.id, input.actor.personId),
  });
  if (!guardian || guardian.isMinor || guardian.ageBand !== "adult") {
    throw new ProfileOnboardingError(
      "ADULT_REQUIRED",
      "A parent or legal guardian must complete adult age setup before accepting.",
    );
  }
  const invitation = await database.query.guardianInvitations.findFirst({
    where: eq(guardianInvitations.tokenHash, invitationTokenHash(input.token)),
  });
  if (!invitation) {
    throw new ProfileOnboardingError(
      "INVITATION_NOT_FOUND",
      "This guardian invitation was not found.",
    );
  }
  if (invitation.expiresAt <= input.now) {
    throw new ProfileOnboardingError(
      "INVITATION_EXPIRED",
      "This guardian invitation has expired. Ask the child to create a new link.",
    );
  }
  if (invitation.status === "claimed") {
    if (invitation.claimedByPersonId === guardian.id) {
      return {
        guardianId: guardian.id,
        minorId: invitation.minorId,
        status: "pending-review" as const,
      };
    }
    throw new ProfileOnboardingError(
      "INVITATION_ALREADY_CLAIMED",
      "This guardian invitation has already been accepted.",
    );
  }
  if (invitation.status !== "pending") {
    throw new ProfileOnboardingError(
      "INVITATION_NOT_FOUND",
      "This guardian invitation is no longer active.",
    );
  }
  const minor = await database.query.people.findFirst({
    where: eq(people.id, invitation.minorId),
  });
  if (!minor?.isMinor || minor.id === guardian.id) {
    throw new ProfileOnboardingError(
      "MINOR_REQUIRED",
      "This invitation is not connected to an active child profile.",
    );
  }
  const disclosureHash = stableHash(GUARDIAN_CONSENT_DISCLOSURE);
  await database.batch([
    database
      .insert(guardianships)
      .values({
        guardianId: guardian.id,
        minorId: minor.id,
        relationship: invitation.relationship,
        verified: false,
        emergencyContact: true,
        canApproveSpending: true,
        reviewStatus: "pending",
        createdAt: input.now,
      })
      .onConflictDoUpdate({
        target: [guardianships.guardianId, guardianships.minorId],
        set: {
          relationship: invitation.relationship,
          verified: false,
          reviewStatus: "pending",
          reviewReason: null,
          reviewedByPersonId: null,
          reviewedAt: null,
          verifiedAt: null,
        },
      }),
    database.insert(guardianConsents).values({
      guardianId: guardian.id,
      minorId: minor.id,
      disclosureVersion: GUARDIAN_CONSENT_DISCLOSURE_VERSION,
      disclosureText: GUARDIAN_CONSENT_DISCLOSURE,
      disclosureTextHash: disclosureHash,
      granted: input.consentConfirmed,
      method: "signed-attestation",
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      occurredAt: input.now,
    }),
    database
      .update(guardianInvitations)
      .set({
        status: "claimed",
        claimedByPersonId: guardian.id,
        claimedAt: input.now,
        updatedAt: input.now,
      })
      .where(eq(guardianInvitations.id, invitation.id)),
    database
      .update(people)
      .set({
        parentalConsentAt: input.now,
        profileOnboardingStatus:
          minor.playingExperience === "not-set" ? "in-progress" : "complete",
        profileOnboardingCompletedAt:
          minor.playingExperience === "not-set" ? null : input.now,
        updatedAt: input.now,
      })
      .where(eq(people.id, minor.id)),
    database.insert(auditLog).values({
      actorPersonId: guardian.id,
      actorType: "person",
      action: "guardianship.invitation.claimed",
      entityType: "guardianship",
      entityId: `${guardian.id}:${minor.id}`,
      afterHash: stableHash({
        guardianId: guardian.id,
        minorId: minor.id,
        disclosureHash,
        reviewStatus: "pending",
      }),
      reason:
        "Adult accepted the guardian invitation and recorded parental or legal-guardian consent; relationship review remains pending.",
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  return {
    guardianId: guardian.id,
    minorId: minor.id,
    status: "pending-review" as const,
  };
}

export async function latestGuardianInvitationForMinor(minorId: string) {
  requireDatabase();
  const invitation = await getDatabase().query.guardianInvitations.findFirst({
    where: eq(guardianInvitations.minorId, minorId),
    orderBy: desc(guardianInvitations.createdAt),
  });
  return invitation
    ? {
        status: invitation.status,
        expiresAt: invitation.expiresAt.toISOString(),
      }
    : undefined;
}
