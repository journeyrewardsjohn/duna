import {
  autoAcceptReportedResults,
  reconcileScheduledDivisionSelections,
  withdrawIncompleteTeamEntries,
} from "@duna/api";
import { report } from "@duna/observability";
import { NextResponse } from "next/server";

export const maxDuration = 300;

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.VERCEL_ENV !== "production";
  return request.headers.get("authorization") === `Bearer ${secret}`;
}

export async function GET(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const now = new Date();
    // A reported score nobody disputed stands after a set time (F4). Its
    // own failure must not stop qualification reconciliation.
    const reportedResults = await autoAcceptReportedResults({
      now,
      limit: 200,
    }).catch((error: unknown) => {
      report(error, {
        event: "cron.event_operations.auto_accept_failed",
      });
      return { accepted: 0, failedMatchIds: [] as string[] };
    });
    // A team still incomplete when registration closes is withdrawn and
    // refunded before seeding, so it never takes a place in the draw.
    const teamDeadlines = await withdrawIncompleteTeamEntries({
      now,
      limit: 200,
    }).catch((error: unknown) => {
      report(error, {
        event: "cron.event_operations.team_deadline_failed",
      });
      return {
        withdrawn: 0,
        clubRefundTeamEntryIds: [] as string[],
        failedTeamEntryIds: [] as string[],
      };
    });
    return NextResponse.json({
      ...(await reconcileScheduledDivisionSelections({ now, limit: 200 })),
      reportedResults,
      teamDeadlines,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Event qualification reconciliation failed.",
      },
      { status: 503 },
    );
  }
}
