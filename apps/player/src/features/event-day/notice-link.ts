/**
 * Where a Duna Live notice opens (M-LIVE-2). Most open the event's day. A
 * corrected result opens the corrected match, with the notice's own words
 * kept for that screen (they say what changed for this person: the next
 * match, the court, the time, the standing); confirmed results open the
 * final results. Pure, so the mapping is tested without a device.
 */

export interface LiveNoticeData {
  readonly deepLink?: unknown;
  readonly trigger?: unknown;
  readonly matchId?: unknown;
}

const DAY_LINK = /^duna:\/\/events\/([^/?#]+)\/(my-day|players)(?:[/?#]|$)/;
const ID = /^[0-9a-z-]{1,64}$/i;

/** A Duna Live notice's link: `duna://events/<slug>/my-day`. */
export function isLiveNoticeLink(link: string): boolean {
  return DAY_LINK.test(link);
}

/** The link a notice opens, or null when it is not a Duna Live notice. */
export function liveNoticeLink(
  data: LiveNoticeData | undefined,
): string | null {
  const link = data?.deepLink;
  if (typeof link !== "string") return null;
  const slug = link.match(DAY_LINK)?.[1];
  if (!slug) return null;
  const matchId =
    typeof data?.matchId === "string" && ID.test(data.matchId)
      ? data.matchId
      : undefined;
  if (
    (data?.trigger === "result-corrected" ||
      data?.trigger === "scorekeeper-displaced") &&
    matchId
  )
    return `duna://events/${slug}/matches/${matchId}`;
  if (data?.trigger === "final-placing") return `duna://events/${slug}/results`;
  return link;
}

export interface MatchNotice {
  readonly title: string;
  readonly body: string;
}

const notices = new Map<string, MatchNotice>();

/** Keeps a notice's words for the match it opens (this session only). */
export function rememberMatchNotice(
  data: LiveNoticeData | undefined,
  content: { readonly title?: string | null; readonly body?: string | null },
): void {
  if (data?.trigger !== "result-corrected") return;
  if (typeof data.matchId !== "string" || !content.body) return;
  notices.set(data.matchId, {
    title: content.title ?? "Result corrected",
    body: content.body,
  });
}

export function matchNotice(matchId: string | undefined): MatchNotice | null {
  return matchId ? (notices.get(matchId) ?? null) : null;
}
