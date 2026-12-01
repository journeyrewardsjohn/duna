import "server-only";

import {
  isConnectAvailable,
  liveSiteOrigins,
  resolveConnectClient,
} from "@duna/api/connect";
import { log } from "@duna/observability";
import {
  hostedClubView,
  type HostedClubView,
} from "@/components/club/hosted-theme";
import { getServerCaller } from "@/lib/api";
import {
  backLinkFor,
  type HostedBackLink,
  hostedClubRoute,
} from "./hosted-model";

export interface HostedClub {
  readonly slug: string;
  readonly view: HostedClubView;
  readonly back?: HostedBackLink;
}

/** The club's name and theme, from the same public read as `/clubs/[slug]`. */
export async function loadHostedClub(
  slug: string,
  back?: HostedBackLink,
): Promise<HostedClub | undefined> {
  const caller = await getServerCaller();
  const storefront = await caller.public
    .organizationStorefront({ slug })
    .catch(() => undefined);
  if (storefront) {
    return {
      slug,
      view: hostedClubView(storefront.theme, storefront.name),
      ...(back ? { back } : {}),
    };
  }
  const organization = await caller.public
    .organizationBySlug({ slug })
    .catch(() => undefined);
  return organization
    ? {
        slug,
        view: hostedClubView(undefined, organization.name),
        ...(back ? { back } : {}),
      }
    : undefined;
}

/**
 * The club a sign-in page is themed for, when its `returnTo` is the member
 * link or a VALID Connect authorize request. Anything else (or any failure)
 * is the plain Duna page.
 */
export async function hostedClubForReturnTo(
  returnTo: string,
): Promise<HostedClub | undefined> {
  const route = hostedClubRoute(returnTo);
  if (!route) return undefined;
  try {
    if (route.kind === "member") {
      const club = await loadHostedClub(route.slug);
      if (!club || !isConnectAvailable()) return club;
      // The member link's "Back to" is the club's first listed website.
      const organization = await (
        await getServerCaller()
      ).public
        .organizationBySlug({ slug: route.slug })
        .catch(() => undefined);
      const listed = organization ? await liveSiteOrigins(organization.id) : [];
      const back = backLinkFor(listed[0], listed);
      return back ? { ...club, back } : club;
    }
    if (!isConnectAvailable()) return undefined;
    const resolved = await resolveConnectClient({
      organizationSlug: route.slug,
      redirectUri: route.redirectUri,
    });
    if (!resolved.ok) return undefined;
    const origin = resolved.client.origin.origin;
    return loadHostedClub(route.slug, backLinkFor(origin, [origin]));
  } catch (error) {
    log.warn("web.connect.hosted_club_failed", { error });
    return undefined;
  }
}
