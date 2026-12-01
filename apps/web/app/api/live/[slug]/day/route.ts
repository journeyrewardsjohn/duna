import { getAppSession } from "@/components/app-shell/session";
import { pollFailure, pollJson } from "@/components/live/poll-response";
import { subjectOfId } from "@/components/live/live-model";
import { getServerCaller } from "@/lib/api";

export const dynamic = "force-dynamic";

/**
 * The poll behind a day: a player's or a team's public day (`subject`), or,
 * with `mine`, the signed-in person's own day (`player.live.eventDay`, which
 * refuses anyone else). The event's version is checked first, so an
 * unchanged day costs one query; a changed one carries the day and the
 * event's snapshot (courts in play, the pool table).
 */
export async function GET(
  request: Request,
  { params }: { readonly params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const search = new URL(request.url).searchParams;
  const version = search.get("version")?.slice(0, 120) || undefined;
  const mine = search.get("mine") === "1";
  const subject = mine ? undefined : subjectOfId(search.get("subject") ?? "");
  if (!mine && !subject) return pollJson({ error: "bad-request" }, 400);
  try {
    const caller = await getServerCaller();
    const answer = await caller.public.live.snapshot({
      slug,
      ...(version ? { version } : {}),
    });
    if (!answer.changed) return pollJson(answer);
    const { changed, version: next, ...snapshot } = answer;
    // A guardian acting for a junior sees the junior's day; the API checks
    // the guardianship again on every read.
    const actingFor = subject
      ? undefined
      : (await getAppSession().catch(() => undefined))?.actingFor?.personId;
    const day = subject
      ? await caller.public.live.eventPlayerDay({ slug, subject })
      : await caller.player.live.eventDay({
          sessionId: snapshot.event.id,
          ...(actingFor ? { personId: actingFor } : {}),
        });
    return pollJson({ changed, version: next, data: { day, snapshot } });
  } catch (error) {
    return pollFailure(error, "web.live.day_poll");
  }
}
