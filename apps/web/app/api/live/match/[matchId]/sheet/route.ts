import { UUID_PATTERN } from "@/components/live/live-model";
import { pollFailure, pollJson } from "@/components/live/poll-response";
import { getServerCaller } from "@/lib/api";

export const dynamic = "force-dynamic";

/**
 * The score sheet's poll (`player.live.scoring.state`) for the signed-in
 * person: the point log, who keeps score and whether their turn ended. Send
 * the version you hold: unchanged answers `{ changed: false }` from one
 * query. Anyone not signed in is refused.
 */
export async function GET(
  request: Request,
  { params }: { readonly params: Promise<{ matchId: string }> },
) {
  const { matchId } = await params;
  if (!UUID_PATTERN.test(matchId)) {
    return pollJson({ error: "bad-request" }, 400);
  }
  const version =
    new URL(request.url).searchParams.get("version")?.slice(0, 160) ||
    undefined;
  try {
    const caller = await getServerCaller();
    const answer = await caller.player.live.scoring.state({
      matchId,
      ...(version ? { version } : {}),
    });
    if (!answer.changed) return pollJson(answer);
    const { changed, version: next, ...data } = answer;
    return pollJson({ changed, version: next, data });
  } catch (error) {
    return pollFailure(error, "web.live.sheet_poll");
  }
}
