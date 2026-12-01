import { pollFailure, pollJson } from "@/components/live/poll-response";
import { getServerCaller } from "@/lib/api";

export const dynamic = "force-dynamic";

/**
 * "Where is Mara?" (`public.live.eventPlayers`). The answer is passed on
 * untouched: a junior and a hidden player are whatever the server says.
 */
export async function GET(
  request: Request,
  { params }: { readonly params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const query = (new URL(request.url).searchParams.get("q") ?? "")
    .trim()
    .slice(0, 60);
  if (query.length < 2) return pollJson({ results: [] });
  try {
    const caller = await getServerCaller();
    return pollJson(await caller.public.live.eventPlayers({ slug, query }));
  } catch (error) {
    return pollFailure(error, "web.live.player_search");
  }
}
