import "server-only";

import { DUNA_ORGANIZATION_CONTEXT_COOKIE } from "@duna/api";
import { cookies } from "next/headers";
import { getServerCaller } from "@/lib/api";

/**
 * Makes one of the person's clubs the active one: the server checks the
 * person is an active member (`player.validateOrganizationSelection`), then
 * the club is remembered in the `duna-organization-context` cookie. The club
 * switcher (./actions.ts) and the club member link (`/clubs/[slug]/member`)
 * both come through here, so there is one check and one cookie.
 */
export async function selectPlayerOrganization(
  organizationId: string,
): Promise<{ readonly organizationId: string }> {
  const caller = await getServerCaller();
  const selection = await caller.player.validateOrganizationSelection({
    organizationId,
  });
  const cookieStore = await cookies();
  cookieStore.set(DUNA_ORGANIZATION_CONTEXT_COOKIE, selection.organizationId, {
    httpOnly: true,
    maxAge: 60 * 60 * 24 * 90,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
  return selection;
}
