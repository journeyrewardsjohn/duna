/**
 * Whether someone else is keeping the live score of the match being filmed
 * (an official scorer, a referee, another phone). The Watch's score overlay
 * stays off then, so two scores are never drawn over one film. Pure.
 */
export function hasOtherLiveScorer(
  events:
    readonly { readonly id: string; readonly occurredAt: string }[] | undefined,
  ownEventIds: ReadonlySet<string>,
  now: number,
  windowMs = 10 * 60_000,
): boolean {
  if (!events) return false;
  return events.some((event) => {
    if (ownEventIds.has(event.id.toLowerCase())) return false;
    const at = Date.parse(event.occurredAt);
    return Number.isFinite(at) && now - at <= windowMs && at - now <= windowMs;
  });
}
