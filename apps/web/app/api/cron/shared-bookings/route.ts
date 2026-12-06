import { runSharedBookingJobs } from "@duna/api";
import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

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

// Shared bookings (docs/product/shared-bookings.md): settles shared court
// bookings whose share deadline has passed, moves open-match court holds,
// expires join requests and sends due reminders. Every part is keyed and
// conditional, so overlapping or repeated runs act once. Counts only.
export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await runSharedBookingJobs({ now: new Date() });
  return NextResponse.json({ status: "ok", ...result });
}
