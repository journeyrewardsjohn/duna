import {
  auditLog,
  getDatabase,
  getTransactionalDatabase,
  organizationMemberships,
  organizationStaffProfiles,
  organizations,
  people,
} from "@duna/db";
import { and, eq, ilike, inArray } from "drizzle-orm";
import type { ApiActor } from "./context";
import {
  createStaffInvitation,
  membershipRoleForOrganizationStaffRole,
  scopesForOrganizationStaffRole,
} from "./operator-service";
import {
  OrganizationAccessError,
  synchronizeWorkOSMembership,
} from "./services/staff-access/identity-provider";

export { OrganizationAccessError };

export type OrganizationAccessRole =
  "director" | "manager" | "coach" | "front-desk" | "accountant";

export async function grantOrganizationAccess(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly email: string;
  readonly displayName?: string;
  readonly role: OrganizationAccessRole;
  readonly workerClassification: "1099-contractor" | "w2-employee";
  readonly deliveryMode: "send" | "link-only";
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
  /** Internal platform-only path; never exposed by the public admin mutation. */
  readonly allowSystemOrganization?: boolean;
  /** Optional mapping to a role slug configured in the WorkOS environment. */
  readonly workosRoleSlug?: string;
}): Promise<{
  readonly id: string;
  readonly entity: "staff-profile" | "staff-invitation";
  readonly status: "granted" | "invite-created";
  readonly privateClaimLink?: string;
  readonly workosSync: "synced" | "not-linked";
}> {
  if (!process.env.DATABASE_URL) {
    throw new OrganizationAccessError(
      "CONFIGURATION",
      "A connected Duna database is required to manage organization access.",
    );
  }
  const database = getDatabase();
  const organization = await database.query.organizations.findFirst({
    where: eq(organizations.id, input.organizationId),
  });
  if (!organization) {
    throw new OrganizationAccessError(
      "NOT_FOUND",
      "Organization was not found.",
    );
  }
  if (organization.systemKey && !input.allowSystemOrganization) {
    throw new OrganizationAccessError(
      "NOT_FOUND",
      "System workspaces cannot receive organization access through this route.",
    );
  }
  const email = input.email.trim().toLowerCase();
  const person = await database.query.people.findFirst({
    where: ilike(people.email, email),
  });
  if (!person) {
    if (!input.displayName?.trim()) {
      throw new OrganizationAccessError(
        "CONFIGURATION",
        "Enter a name to create an invitation for a new Duna user.",
      );
    }
    const invitation = await createStaffInvitation({
      actor: { ...input.actor, organizationId: input.organizationId },
      invitedName: input.displayName.trim(),
      invitedEmail: email,
      role: input.role,
      workerClassification: input.workerClassification,
      preferredChannel: "email",
      deliveryMode: input.deliveryMode,
      allowDirector: true,
      confirmed: true,
      requestId: input.requestId,
      ipAddress: input.ipAddress,
      now: input.now,
    });
    return {
      id: invitation.id,
      entity: "staff-invitation",
      status: "invite-created",
      privateClaimLink: invitation.privateClaimLink,
      workosSync: "not-linked",
    };
  }

  const activeOwnerMembership =
    await database.query.organizationMemberships.findFirst({
      where: and(
        eq(organizationMemberships.organizationId, organization.id),
        eq(organizationMemberships.personId, person.id),
        eq(organizationMemberships.role, "owner"),
        eq(organizationMemberships.active, true),
      ),
      columns: { id: true },
    });
  if (activeOwnerMembership && input.role !== "director") {
    throw new OrganizationAccessError(
      "CONFIGURATION",
      "The organization Owner can only change role after transferring ownership to another Director.",
    );
  }
  const membershipRole = activeOwnerMembership
    ? "owner"
    : membershipRoleForOrganizationStaffRole(input.role);
  const workosSync = await synchronizeWorkOSMembership({
    workosOrganizationId: organization.workosOrganizationId,
    workosUserId: person.workosUserId,
    workosRoleSlug: input.workosRoleSlug,
  });
  await getTransactionalDatabase().transaction(async (transaction) => {
    await transaction
      .update(organizationMemberships)
      .set({ active: false, updatedAt: input.now })
      .where(
        and(
          eq(organizationMemberships.organizationId, organization.id),
          eq(organizationMemberships.personId, person.id),
          inArray(organizationMemberships.role, [
            "manager",
            "coach",
            "front-desk",
            "accountant",
            "scorekeeper",
          ]),
        ),
      );
    await transaction
      .insert(organizationMemberships)
      .values({
        organizationId: organization.id,
        personId: person.id,
        role: membershipRole,
        scopes: scopesForOrganizationStaffRole(input.role),
        active: true,
        updatedAt: input.now,
      })
      .onConflictDoUpdate({
        target: [
          organizationMemberships.organizationId,
          organizationMemberships.personId,
          organizationMemberships.role,
        ],
        set: {
          scopes: scopesForOrganizationStaffRole(input.role),
          active: true,
          updatedAt: input.now,
        },
      });
    await transaction
      .insert(organizationStaffProfiles)
      .values({
        organizationId: organization.id,
        personId: person.id,
        staffRole: input.role,
        workerClassification: input.workerClassification,
        active: true,
        updatedAt: input.now,
      })
      .onConflictDoUpdate({
        target: [
          organizationStaffProfiles.organizationId,
          organizationStaffProfiles.personId,
        ],
        set: {
          staffRole: input.role,
          workerClassification: input.workerClassification,
          active: true,
          updatedAt: input.now,
        },
      });
    await transaction.insert(auditLog).values({
      organizationId: organization.id,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "admin.organization-access.granted",
      entityType: "organization-membership",
      entityId: person.id,
      reason: `Super Admin assigned ${person.displayName} the ${input.role} role. WorkOS sync: ${workosSync}.`,
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    });
  });
  return {
    id: person.id,
    entity: "staff-profile",
    status: "granted",
    workosSync,
  };
}
