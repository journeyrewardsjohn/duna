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

// --- LIVE-API-2 (M-LIVE-2) -------------------------------------------------
type Answer<T extends { query: (...args: never[]) => unknown }> = Awaited<
  ReturnType<T["query"]>
>;
type PublicLive = DunaApiClient["public"]["live"];
type PlayerLive = DunaApiClient["player"]["live"];

/** `public.live.matchScoring`, when it carries the match. */
export type MatchPoints = Extract<
  Answer<PublicLive["matchScoring"]>,
  { changed: true }
>;
/** `player.live.scoring.state`, when it carries the sheet. */
export type ScoringStanding = Extract<
  Answer<PlayerLive["scoring"]["state"]>,
  { changed: true }
>;
/** `public.live.finalResults`, when it carries the placings. */
export type FinalResults = Extract<
  Answer<PublicLive["finalResults"]>,
  { changed: true }
>;
export type FinalDivision = FinalResults["divisions"][number];
/** `public.live.prizes`. */
export type EventPrizes = Answer<PublicLive["prizes"]>;
export type DivisionPrize = EventPrizes["divisions"][number];
/** `public.live.entryAccess` and `player.live.entryAccess`. */
export type EntryRules = Answer<PublicLive["entryAccess"]>;
export type MyEntryAccess = Answer<PlayerLive["entryAccess"]>;
export type EventPhase = NonNullable<EventSnapshot["event"]["phase"]>;
