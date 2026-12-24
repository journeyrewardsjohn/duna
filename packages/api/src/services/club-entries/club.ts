/**
 * The entering club gets its Duna organization (docs/product/club-entries.md).
 * A director may pay first; the club is set up right after, on the free plan,
 * with the terms accepted by the person who will own it.
 */
import { legalDocument } from "@duna/core/legal-documents";
import {
  clubEntries,
  getDatabase,
  getTransactionalDatabase,
  organizations,
} from "@duna/db";
import { and, eq, isNull } from "drizzle-orm";
import type { z } from "zod";
import { getWorkOSClient } from "../../context";
import type { clubEntryCreateClubInputSchema } from "../../contracts/club-entries";
import { provisionWorkOSOrganization } from "../../organization-onboarding";
import { canonicalPublicWebUrl } from "../../public-web-url";
import {
  assertRunsClub,
  audit,
  ClubError,
  type PersonContext,
} from "../club-teams/access";

async function entryWithoutClub(context: PersonContext, entryId: string) {
  const entry = await getDatabase().query.clubEntries.findFirst({
    where: and(
      eq(clubEntries.id, entryId),
      eq(clubEntries.submittedByPersonId, context.actor.personId),
    ),
  });
  if (!entry) throw new ClubError("NOT_FOUND", "This entry was not found.");
  if (entry.organizationId) {
    throw new ClubError("CONFLICT", "This entry already belongs to a club.");
  }
  return entry;
}

export async function linkEntryToClub(
  context: PersonContext,
  input: { readonly entryId: string; readonly organizationId: string },
): Promise<void> {
  await entryWithoutClub(context, input.entryId);
  const club = { ...context, organizationId: input.organizationId };
  await assertRunsClub(club);
  await getTransactionalDatabase().transaction(async (transaction) => {
    const linked = await transaction
      .update(clubEntries)
      .set({ organizationId: input.organizationId, updatedAt: context.now })
      .where(
        and(
          eq(clubEntries.id, input.entryId),
          isNull(clubEntries.organizationId),
        ),
      )
      .returning({ id: clubEntries.id });
    if (linked.length === 0) {
      throw new ClubError("CONFLICT", "This entry already belongs to a club.");
    }
    await audit(transaction, club, {
      action: "club-entry.club-linked",
      entityType: "club-entry",
      entityId: input.entryId,
      reason: "Linked a tournament entry to the club.",
    });
  });
}

export async function createClubForEntry(
  context: PersonContext,
  input: z.output<typeof clubEntryCreateClubInputSchema>,
): Promise<{ readonly organizationId: string }> {
  await entryWithoutClub(context, input.entryId);
  const person = await getDatabase().query.people.findFirst({
    where: (row, { eq: is }) => is(row.id, context.actor.personId),
  });
  if (!person?.workosUserId) {
    throw new ClubError(
      "PRECONDITION_FAILED",
      "Sign in to Duna to set up your club.",
    );
  }
  let identity: ReturnType<typeof getWorkOSClient>;
  try {
    identity = getWorkOSClient();
  } catch {
    throw new ClubError(
      "PRECONDITION_FAILED",
      "New clubs can't be set up here yet: sign-in is not configured.",
    );
  }
  // Pressed twice, or a step after it failed: the same club, not a second.
  const externalId = input.entryId;
  const workspace =
    (await identity.organizations
      .getOrganizationByExternalId(externalId)
      .catch(() => undefined)) ??
    (await identity.organizations.createOrganization({
      name: input.name,
      externalId,
    }));
  const user = await identity.userManagement.getUser(person.workosUserId);
  const created = await getDatabase().query.organizations.findFirst({
    where: eq(organizations.workosOrganizationId, workspace.id),
  });
  const club =
    created ??
    (await provisionWorkOSOrganization({
      user,
      workosOrganizationId: workspace.id,
      organizationName: input.name,
      plan: "coach",
      volleyballTypes: input.volleyballTypes,
      termsAccepted: input.acceptTerms,
      termsUrl: canonicalPublicWebUrl(legalDocument("hq-terms").path),
      privacyUrl: canonicalPublicWebUrl(legalDocument("privacy").path),
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      now: context.now,
    }));
  const memberships = await identity.userManagement.listOrganizationMemberships(
    {
      userId: user.id,
      organizationId: workspace.id,
    },
  );
  if (memberships.data.length === 0) {
    await identity.userManagement.createOrganizationMembership({
      organizationId: workspace.id,
      userId: user.id,
      roleSlug: "admin",
    });
  }
  if (input.website) {
    await getDatabase()
      .update(clubEntries)
      .set({ clubWebsite: input.website, updatedAt: context.now })
      .where(eq(clubEntries.id, input.entryId));
  }
  await linkEntryToClub(context, {
    entryId: input.entryId,
    organizationId: club.id,
  });
  return { organizationId: club.id };
}
