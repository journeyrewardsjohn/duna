import { clearViewAsCookie, redirectTo } from "@/components/demo/view-as-http";
import { safeReturnTo } from "@/lib/safe-return-to";

export const dynamic = "force-dynamic";

/** Exit view-as: clears the cookie and goes back to the person's own Duna. */
export function GET(request: Request) {
  const next = safeReturnTo(new URL(request.url).searchParams.get("next"), "/");
  return redirectTo(request, next, clearViewAsCookie());
}
