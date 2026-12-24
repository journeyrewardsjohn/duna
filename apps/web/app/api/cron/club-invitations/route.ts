import { clearAbandonedRosterDrafts, runClubInvitationQueue } from "@duna/api";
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

// Clubs entering tournaments (docs/product/club-entries.md): sends the
// invitations a director already approved that a large send left queued, and
// clears roster reviews nobody came back to. Counts only.
export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const now = new Date();
  const invitations = await runClubInvitationQueue({ now });
  const drafts = await clearAbandonedRosterDrafts(now);
  return NextResponse.json({ status: "ok", invitations, drafts });
}
