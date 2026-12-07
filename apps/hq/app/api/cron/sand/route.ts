import {
  dispatchPlayerFollowNotifications,
  failStaleSandRuns,
  refreshAvpLeagueIfDue,
  refreshAvpTournamentsIfDue,
  refreshBvbInfoProfessionalRoster,
  refreshActiveFivbEvents,
  refreshActiveVolleyballWorldEvents,
  refreshEliteVolleyballWorldHistory,
  refreshFivbEventIndex,
  refreshRankedPlayerHistories,
  refreshWorldRankings,
  researchRankedPlayers,
  researchUpcomingProfessionalEvents,
} from "@duna/api";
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
  const mode = new URL(request.url).searchParams.get("mode") ?? "live";
  const startedAt = Date.now();
  // Runs killed by the 300s limit never close themselves; do it here.
  await failStaleSandRuns().catch(() => undefined);
  try {
    if (mode === "rankings") {
      return NextResponse.json(await refreshWorldRankings({}));
    }
    if (mode === "index") {
      return NextResponse.json(await refreshFivbEventIndex({}));
    }
    if (mode === "live") {
      return NextResponse.json(await refreshActiveFivbEvents({ limit: 4 }));
    }
    if (mode === "vw-live") {
      return NextResponse.json(
        await refreshActiveVolleyballWorldEvents({ limit: 4 }),
      );
    }
    if (mode === "elite-stats") {
      return NextResponse.json(
        await refreshEliteVolleyballWorldHistory({
          eventLimit: 2,
          statisticsPerEvent: 8,
        }),
      );
    }
    if (mode === "avp") {
      return NextResponse.json(await refreshAvpLeagueIfDue({}));
    }
    if (mode === "avp-tournaments") {
      return NextResponse.json(await refreshAvpTournamentsIfDue({}));
    }
    if (mode === "research") {
      return NextResponse.json(
        await researchUpcomingProfessionalEvents({ limit: 2 }),
      );
    }
    if (mode === "players") {
      const histories = await refreshRankedPlayerHistories({ limit: 2 });
      const [research, notifications, bvbinfoRoster] = await Promise.all([
        researchRankedPlayers({ limit: 2 }),
        dispatchPlayerFollowNotifications({ limit: 50 }),
        // Stop starting players with ~60s of the 300s function left.
        refreshBvbInfoProfessionalRoster({
          deadlineMs: startedAt + (maxDuration - 60) * 1_000,
        }),
      ]);
      return NextResponse.json({
        histories,
        research,
        notifications,
        bvbinfoRoster,
      });
    }
    return NextResponse.json({ error: "Unknown mode" }, { status: 400 });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Sand data refresh failed.",
      },
      { status: 503 },
    );
  }
}
