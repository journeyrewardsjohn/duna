import { log } from "@duna/observability";
import { type NextRequest, NextResponse } from "next/server";
import { selectPlayerOrganization } from "@/components/app-shell/organization-context";
import { getServerCaller, getServerContext } from "@/lib/api";

/**
 * The club member link (CONNECT, docs/product/connect.md): one link a club
 * puts on its own website, `/clubs/<slug>/member?to=wallet|plans|messages|join|book`,
 * that takes a member through Duna sign-in into THAT club's space.
 *
 * - signed out: to sign in, coming back here (the sign-in page shows the
 *   club, themed, because it reads the club from this address);
 * - signed in and an active member: the club becomes the active one (the
 *   same check and cookie as the club switcher) and the page opens;
 * - signed in, not a member: the club's join section;
 * - unknown club: the club page's own not-found.
 *
 * Nothing here takes a destination from the request: `to` picks one of five
 * fixed Duna pages.
 */
const destinations = ["wallet", "plans", "messages", "join", "book"] as const;
type Destination = (typeof destinations)[number];

function destinationOf(value: string | null): Destination {
  return destinations.find((candidate) => candidate === value) ?? "wallet";
}

function codeOf(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
}

function to(request: NextRequest, path: string): NextResponse {
  const response = NextResponse.redirect(new URL(path, request.url), 303);
  response.headers.set("cache-control", "no-store");
  return response;
}

export async function GET(
  request: NextRequest,
  { params }: { readonly params: Promise<{ readonly slug: string }> },
) {
  const { slug } = await params;
  const destination = destinationOf(request.nextUrl.searchParams.get("to"));
  const clubPath = `/clubs/${encodeURIComponent(slug)}`;
  if (!/^[A-Za-z0-9-]{1,64}$/.test(slug)) return to(request, clubPath);

  const caller = await getServerCaller();
  const organization = await caller.public
    .organizationBySlug({ slug })
    .catch((error: unknown) => {
      if (codeOf(error) === "NOT_FOUND") return undefined;
      throw error;
    });
  // The club page renders the site's normal not-found for an unknown slug.
  if (!organization) return to(request, clubPath);

  if (destination === "join") return to(request, `${clubPath}#join`);

  const context = await getServerContext();
  if (!context.actor) {
    const self = `${clubPath}/member?to=${destination}`;
    const search = new URLSearchParams({
      returnTo: self,
      organization: organization.name,
    });
    return to(request, `/sign-in?${search.toString()}`);
  }

  try {
    await selectPlayerOrganization(organization.id);
  } catch (error) {
    const code = codeOf(error);
    if (
      code === "FORBIDDEN" ||
      code === "NOT_FOUND" ||
      code === "PRECONDITION_FAILED" ||
      code === "INTERNAL_SERVER_ERROR"
    ) {
      log.info("web.club_member_link.not_member", {
        organizationId: organization.id,
        code,
      });
      return to(request, `${clubPath}#join`);
    }
    throw error;
  }
  log.info("web.club_member_link.opened", {
    organizationId: organization.id,
    destination,
  });
  switch (destination) {
    case "plans":
      return to(request, "/app/play");
    case "messages":
      return to(request, `/app/messages?club=${encodeURIComponent(slug)}`);
    case "book":
      return to(request, `${clubPath}#train`);
    default:
      return to(
        request,
        `/app/wallet?card=${encodeURIComponent(organization.id)}`,
      );
  }
}
