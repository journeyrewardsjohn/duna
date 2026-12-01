import { pollFailure, pollJson } from "@/components/live/poll-response";
import { getServerCaller } from "@/lib/api";

export const dynamic = "force-dynamic";

/**
 * The event's live poll (`public.live.snapshot`). Send the version you hold:
 * unchanged answers `{ changed: false }` from one query.
 */
export async function GET(
  request: Request,
  { params }: { readonly params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const version =
    new URL(request.url).searchParams.get("version")?.slice(0, 120) ||
    undefined;
  try {
    const caller = await getServerCaller();
    const answer = await caller.public.live.snapshot({
      slug,
      ...(version ? { version } : {}),
    });
    if (!answer.changed) return pollJson(answer);
    const { changed, version: next, ...data } = answer;
    return pollJson({ changed, version: next, data });
  } catch (error) {
    return pollFailure(error, "web.live.snapshot_poll");
  }
}
