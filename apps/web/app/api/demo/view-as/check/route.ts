import {
  hasViewAsCookie,
  redirectTo,
  viewAsPage,
} from "@/components/demo/view-as-http";
import { safeReturnTo } from "@/lib/safe-return-to";

export const dynamic = "force-dynamic";

/**
 * The cookie arrived: on to the page. It did not: the browser blocks
 * cookies in a frame from another site (Safari on a preview deployment,
 * where HQ and duna.coach are not one site), so the page offers the same
 * grant in a new tab, where the cookie is the site's own.
 */
export function GET(request: Request) {
  const url = new URL(request.url);
  const next = safeReturnTo(url.searchParams.get("next"), "/app");
  if (hasViewAsCookie(request)) return redirectTo(request, next);
  const retry = new URLSearchParams({
    token: url.searchParams.get("token") ?? "",
    next,
  });
  return viewAsPage({
    status: 200,
    title: "Your browser kept the preview out",
    body: "This browser blocks the preview's sign-in inside Duna HQ. Open the demo member in a new tab instead.",
    action: {
      label: "Open in a new tab",
      href: `/api/demo/view-as?${retry.toString()}`,
    },
  });
}
