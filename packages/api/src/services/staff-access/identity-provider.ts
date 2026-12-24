/**
 * HQ opens a club through the identity provider's membership; what a person
 * may do there comes from Duna's own. This keeps the first in step with the
 * second.
 */
import { WorkOS } from "@workos-inc/node";
import { resolveWorkOSCredentials } from "../../workos-environment";

export class OrganizationAccessError extends Error {
  constructor(
    readonly code: "NOT_FOUND" | "CONFIGURATION" | "WORKOS",
    message: string,
  ) {
    super(message);
    this.name = "OrganizationAccessError";
  }
}

/**
 * Duna staff roles are local authorization policy. They must not be inferred
 * as WorkOS role slugs: a WorkOS environment only accepts roles configured in
 * that environment. Omit the provider role by default so WorkOS applies its
 * configured default membership role; callers may opt into an explicit,
 * provider-configured slug when one is available.
 */
export function resolveWorkOSMembershipRoleSlug(
  workosRoleSlug?: string,
): string | undefined {
  return workosRoleSlug?.trim() || undefined;
}

export async function synchronizeWorkOSMembership(input: {
  readonly workosOrganizationId?: string | null;
  readonly workosUserId?: string | null;
  /** An optional, explicitly configured provider role. */
  readonly workosRoleSlug?: string;
}): Promise<"synced" | "not-linked"> {
  if (!input.workosOrganizationId || !input.workosUserId) return "not-linked";
  const credentials = resolveWorkOSCredentials();
  if (!credentials) {
    throw new OrganizationAccessError(
      "CONFIGURATION",
      "WorkOS is not configured. Configure WORKOS_API_KEY and WORKOS_CLIENT_ID before assigning a linked organization user.",
    );
  }
  try {
    const workos = new WorkOS(credentials.apiKey, {
      appInfo: { name: "duna", version: "0.1.0" },
    });
    const organizationId = input.workosOrganizationId;
    const userId = input.workosUserId;
    const current = async () =>
      (
        await workos.userManagement.listOrganizationMemberships({
          organizationId,
          userId,
          statuses: ["active", "inactive"],
          limit: 10,
        })
      ).data.find((candidate) => candidate.userId === userId);
    const membership = await current();
    const roleSlug = resolveWorkOSMembershipRoleSlug(input.workosRoleSlug);
    if (membership && roleSlug) {
      await workos.userManagement.updateOrganizationMembership(membership.id, {
        roleSlug,
      });
    } else if (!membership) {
      try {
        await workos.userManagement.createOrganizationMembership({
          organizationId,
          userId,
          ...(roleSlug ? { roleSlug } : {}),
        });
      } catch (error) {
        // Two pages opening at once both add it; the second is refused.
        if (!(await current())) throw error;
      }
    }
    return "synced";
  } catch (error) {
    throw new OrganizationAccessError(
      "WORKOS",
      error instanceof Error
        ? `WorkOS membership could not be synchronized: ${error.message}`
        : "WorkOS membership could not be synchronized.",
    );
  }
}
