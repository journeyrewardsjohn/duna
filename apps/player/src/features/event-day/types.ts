/**
 * The Duna Live answers the Player reads (docs/product/duna-live.md), named
 * once from the API client so the model, the cache and the screens agree.
 */
import type { LiveMatchCard, LiveOutcome, LivePath } from "@duna/api";
import type { DunaApiClient } from "../../../mobile-api";

export type { LiveMatchCard, LiveOutcome, LivePath };

/** `player.live.eventDay`: my day (or my junior's). */
export type PlayerEventDay = Awaited<
  ReturnType<DunaApiClient["player"]["live"]["eventDay"]["query"]>
>;
type SnapshotAnswer = Awaited<
  ReturnType<DunaApiClient["public"]["live"]["snapshot"]["query"]>
>;
/** `public.live.snapshot` when it carries the event (`changed: true`). */
export type EventSnapshot = Extract<SnapshotAnswer, { changed: true }>;
export type SnapshotDivision = EventSnapshot["divisions"][number];
/** `public.live.eventPlayers`: one search result. */
export type PlayerSearchResult = Awaited<
  ReturnType<DunaApiClient["public"]["live"]["eventPlayers"]["query"]>
>["results"][number];
/** `public.live.eventPlayerDay`: a player's or a team's day. */
export type PublicPlayerDay = Awaited<
  ReturnType<DunaApiClient["public"]["live"]["eventPlayerDay"]["query"]>
>;
export type DayEntry = PlayerEventDay["entries"][number];
export type PlayerStatus = PlayerSearchResult["status"];
