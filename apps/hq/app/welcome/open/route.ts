import { DUNA_ORGANIZATION_CONTEXT_COOKIE } from "@duna/api";
import { openStaffClubs } from "@duna/api/staff-access";
import { isWorkOSAuthKitConfigured } from "@duna/api/workos-environment";
import { report } from "@duna/observability";
import { switchToOrganization, withAuth } from "@workos-inc/authkit-nextjs";
import { cookies } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import type { NextRequest } from "next/server";

/**
 * Opens HQ on one club: where a person lands after accepting an invitation
 * on duna.coach (`/welcome/open?organization=<id>`). Only a club whose active
 * staff they are on, by Duna's own roster. Someone signed out signs in first
 * and comes back here (`proxy.ts`).
 */
export async function GET(request: NextRequest) {
  if (!isWorkOSAuthKitConfigured()) redirect("/");
  const { user } = await withAuth();
  if (!user) {
    redirect(
      `/sign-in?returnTo=${encodeURIComponent(`${request.nextUrl.pathname}${request.nextUrl.search}`)}`,
    );
  }
  const wanted = request.nextUrl.searchParams.get("organization");
  try {
    const club = (await openStaffClubs({ workosUserId: user.id })).find(
      ({ organizationId, workosOrganizationId }) =>
        wanted === organizationId || wanted === workosOrganizationId,
    );
    if (club) {
      // A club chosen by cookie (the demo club) would keep winning over it.
      (await cookies()).delete(DUNA_ORGANIZATION_CONTEXT_COOKIE);
      await switchToOrganization(club.workosOrganizationId, { returnTo: "/" });
    }
  } catch (error) {
    unstable_rethrow(error);
    report(error, { event: "hq.welcome.open_failed" });
  }
  redirect("/setup/start?error=workspace");
}
