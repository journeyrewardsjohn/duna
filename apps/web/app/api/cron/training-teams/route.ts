import { runScheduledTeamPublishes } from "@duna/api";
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

// Tryouts and teams (docs/plan/tryouts-teams.md): publishes team sets whose
// scheduled time has come, then sends any results notices still queued.
// Each set is claimed under a row lock and notices are claimed by status, so
// overlapping or repeated runs publish once and notify once. Counts only.
export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await runScheduledTeamPublishes({ now: new Date() });
  return NextResponse.json({ status: "ok", ...result });
}
