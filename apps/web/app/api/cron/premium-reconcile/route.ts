import { reconcileAppleSubscriptions } from "@duna/api";
import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function isAuthorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization");
  if (!secret || !authorization?.startsWith("Bearer ")) return false;
  const supplied = Buffer.from(authorization.slice("Bearer ".length));
  const expected = Buffer.from(secret);
  return (
    supplied.length === expected.length && timingSafeEqual(supplied, expected)
  );
}

// Duna Premium through the App Store: re-reads from Apple every subscription
// whose stored end has passed or is within a day and that is not known to
// have ended, so a lost renewal notice never switches Premium off for
// someone Apple is still charging; then queues the web cancellation for
// anyone billed by both. Bounded batch, idempotent, overlapping runs are
// safe. The response carries counts only.
export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await reconcileAppleSubscriptions({ now: new Date() });
  return NextResponse.json({ status: "ok", ...result });
}
