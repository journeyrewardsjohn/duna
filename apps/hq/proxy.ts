import {
  previewAddress,
  previewCodeOf,
} from "@duna/api/website-preview-address";
import { isWorkOSAuthKitConfigured } from "@duna/api/workos-environment";
import {
  applyResponseHeaders,
  authkit,
  handleAuthkitProxy,
  partitionAuthkitHeaders,
} from "@workos-inc/authkit-nextjs";
import { REQUEST_ID_HEADER, resolveEdgeRequestId } from "@duna/observability";
import { NextRequest, NextResponse } from "next/server";
import { isHiddenTidelineGalleryRoute } from "./app/(next)/tideline/gallery-guard";
import { isPublicHqRoute, routeMatches } from "./lib/public-routes";
import { SITE_PREVIEW_PATH_HEADER } from "./lib/site-preview";

const siteEditorAddress = async (code: string) =>
  process.env.DATABASE_URL ? previewAddress(code) : undefined;

async function routeProxy(request: NextRequest): Promise<NextResponse> {
  const pathname = request.nextUrl.pathname;
  // `code.preview.duna.page` is a club site's unpublished version, and only
  // ever that: no HQ page answers there, and no preview answers on HQ.
  if (previewCodeOf(request.headers.get("host"))) {
    const headers = new Headers(request.headers);
    headers.set(
      SITE_PREVIEW_PATH_HEADER,
      `${request.nextUrl.pathname}${request.nextUrl.search}`,
    );
    return NextResponse.rewrite(new URL("/api/site-preview", request.url), {
      request: { headers },
    });
  }
  // Only the club's own site may show its editor in a frame. A code that
  // opens nothing shows a plain "ended" page, which any site may.
  if (routeMatches(pathname, "/site-editor")) {
    const address = await siteEditorAddress(pathname.split("/")[2] ?? "");
    const response = NextResponse.next({
      request: { headers: request.headers },
    });
    response.headers.set(
      "content-security-policy",
      `frame-ancestors 'self' ${address ? `https://${address}` : "https:"}`,
    );
    response.headers.set("referrer-policy", "no-referrer");
    response.headers.set("x-robots-tag", "noindex");
    return response;
  }
  // The Tideline gallery is development-only: a true 404 without its flag.
  if (isHiddenTidelineGalleryRoute(pathname)) {
    return new NextResponse("Not Found", {
      status: 404,
      headers: { "x-robots-tag": "noindex" },
    });
  }
  // These routes validate bearer credentials and tenant ownership themselves.
  // Eve also serves same-origin cookie clients through its signed session token.
  if (
    routeMatches(pathname, "/eve/v1") ||
    ((routeMatches(pathname, "/api/ask-duna") ||
      pathname === "/api/website/upload") &&
      request.headers.get("authorization")?.startsWith("Bearer "))
  ) {
    return NextResponse.next({ request: { headers: request.headers } });
  }
  if (!isWorkOSAuthKitConfigured()) {
    if (
      isPublicHqRoute(pathname) ||
      process.env.NEXT_PUBLIC_DEMO_MODE !== "false"
    ) {
      return NextResponse.next({ request: { headers: request.headers } });
    }
    return NextResponse.redirect(new URL("/sign-in", request.url));
  }

  const result = await authkit(request, {
    redirectUri: new URL("/auth/callback", request.url).toString(),
  });
  if (!isPublicHqRoute(pathname) && !result.session.user) {
    if (routeMatches(pathname, "/api")) {
      const { responseHeaders } = partitionAuthkitHeaders(
        request,
        result.headers,
      );
      return applyResponseHeaders(
        new NextResponse(null, { status: 401 }),
        responseHeaders,
      );
    }
    const signIn = new URL("/sign-in", request.url);
    signIn.searchParams.set(
      "returnTo",
      `${request.nextUrl.pathname}${request.nextUrl.search}`,
    );
    return handleAuthkitProxy(request, result.headers, { redirect: signIn });
  }
  if (
    result.session.user &&
    !result.session.organizationId &&
    !routeMatches(pathname, "/setup/start") &&
    // It chooses the club itself, for someone who has just joined one.
    pathname !== "/welcome/open" &&
    !isPublicHqRoute(pathname)
  ) {
    return handleAuthkitProxy(request, result.headers, {
      redirect: new URL("/setup/start", request.url),
    });
  }
  return handleAuthkitProxy(request, result.headers);
}

/**
 * Every request gets one id at the edge (Duna Hosting's own id when present),
 * forwarded to the app in `x-request-id` and returned in the response
 * header, so a person's error reference finds the request in the logs.
 */
export default async function proxy(request: NextRequest) {
  const requestId = resolveEdgeRequestId(request.headers);
  const headers = new Headers(request.headers);
  headers.set(REQUEST_ID_HEADER, requestId);
  const response = await routeProxy(
    new NextRequest(request.url, { method: request.method, headers }),
  );
  response.headers.set(REQUEST_ID_HEADER, requestId);
  return response;
}

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
    // Everything on a preview's address, files included.
    {
      source: "/:path*",
      has: [{ type: "host", value: "[a-z0-9]{20}\\.preview\\..+" }],
    },
  ],
};
