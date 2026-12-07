"use server";

import { DUNA_ORGANIZATION_CONTEXT_COOKIE } from "@duna/api";
import { switchToOrganization, withAuth } from "@workos-inc/authkit-nextjs";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { canAccessWorkspace } from "@/lib/workspace-options";

function localReturnTo(value: FormDataEntryValue | null): string {
  const candidate = typeof value === "string" ? value : "/";
  return candidate.startsWith("/") && !candidate.startsWith("//")
    ? candidate
    : "/";
}

export async function switchWorkspaceAction(formData: FormData) {
  const { user } = await withAuth();
  if (!user) redirect("/sign-in?returnTo=/");

  const organizationId = String(formData.get("organizationId") ?? "");
  if (!organizationId || !(await canAccessWorkspace(organizationId))) {
    redirect("/setup/start?error=workspace");
  }

  // A club chosen by cookie (the demo club) would keep winning over the
  // identity provider's organization: a real club clears it.
  (await cookies()).delete(DUNA_ORGANIZATION_CONTEXT_COOKIE);
  await switchToOrganization(organizationId, {
    returnTo: localReturnTo(formData.get("returnTo")),
  });
}
