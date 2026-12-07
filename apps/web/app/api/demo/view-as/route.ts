import { resolveViewAsGrant } from "@duna/api/demo-view-as";
import { viewAsCookieHeader } from "@duna/api/demo-view-as-cookie";
import { report } from "@duna/observability";
import {
  clearViewAsCookie,
  redirectTo,
  viewAsPage,
} from "@/components/demo/view-as-http";
import { safeReturnTo } from "@/lib/safe-return-to";

export const dynamic = "force-dynamic";

/**
 * View as a demo member: HQ opens this address (a new tab, or its phone
 * preview) with a grant it just started. A grant that holds becomes the
 * view-as cookie and the person lands on the player home; the cookie check
 * that follows catches a browser that refused the cookie inside an iframe.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token") ?? "";
  const next = safeReturnTo(url.searchParams.get("next"), "/app");
  const now = new Date();
  const grant = token
    ? await resolveViewAsGrant(token, now).catch((error: unknown) => {
        report(error, { event: "web.demo.view_as_resolve_failed" });
        return undefined;
      })
    : undefined;
  if (!grant) {
    return viewAsPage({
      status: 410,
      title: "This demo link has ended",
      body: "Open the demo member again from Duna HQ.",
      cookie: clearViewAsCookie(),
    });
  }
  const seconds = (grant.expiresAt.getTime() - now.getTime()) / 1_000;
  const check = new URLSearchParams({ next, token });
  return redirectTo(
    request,
    `/api/demo/view-as/check?${check.toString()}`,
    viewAsCookieHeader(token, seconds),
  );
}
