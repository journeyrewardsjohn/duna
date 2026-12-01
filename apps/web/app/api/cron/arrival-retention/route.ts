import { runArrivalRetention } from "@duna/api";
import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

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

// Arrival retention (docs/product/arrival.md): deletes the "on the way"
// values of commitments that have ended and nearby areas not refreshed for
// 30 days. Reads delete expired values too; this run is the backstop.
// Idempotent. The response carries counts only and nothing is logged here.
export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await runArrivalRetention({ now: new Date() });
  return NextResponse.json({ status: "ok", ...result });
}
