import { expireAbandonedCheckouts } from "@duna/api";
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

// Ends unpaid checkouts whose hold ran out (hosted pages nobody finished,
// native sheets nobody came back to) so an old pending order never blocks a
// new attempt. Each order is checked with the payment processor first and is
// cancelled only once its payment can no longer be paid; one that was paid
// is recorded as paid instead. Overlapping runs are safe.
export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await expireAbandonedCheckouts({
    now: new Date(),
    limit: 50,
  });
  return NextResponse.json({ status: "ok", ...result });
}
