import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Where Stripe's hosted ID check returns (`return_url`). Public, because the
 * player app's in-app browser has no Duna session: `via=app` hands back to
 * the app (`duna://identity-check`, which closes the browser); the web goes
 * on to the signed-in status page. Nothing is read or written here: the
 * webhook (and the status read) decide the result.
 */
export function GET(request: Request) {
  const url = new URL(request.url);
  const claim = url.searchParams.get("claim") ?? "";
  const claimId = /^[0-9a-f-]{36}$/i.test(claim) ? claim : "";
  const query = claimId ? `?claim=${encodeURIComponent(claimId)}` : "";
  if (url.searchParams.get("via") === "app") {
    return NextResponse.redirect(`duna://identity-check${query}`, 302);
  }
  return NextResponse.redirect(
    new URL(`/app/identity-check${query}`, url),
    302,
  );
}
