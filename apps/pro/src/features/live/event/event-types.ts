/**
 * The answers the club's event controls read (docs/product/duna-live.md,
 * LIVE-API-2), named once from the API client so the models, the example
 * data and the sheets agree.
 */
import type { LiveResultInput } from "@duna/api";
import type { DunaApiClient } from "../../../../mobile-api";
import type { LiveMatchCard } from "../types";

type Live = DunaApiClient["operator"]["live"];
type Answer<K extends keyof Live> = Live[K] extends {
  query: (...input: never[]) => Promise<infer R>;
}
  ? R
  : Live[K] extends { mutate: (...input: never[]) => Promise<infer R> }
    ? R
    : never;

export type { LiveMatchCard, LiveResultInput };
export type CorrectionPreview = Answer<"correctMatchResultPreview">;
export type CorrectionAnswer = Answer<"correctMatchResult">;
export type CorrectionLog = Answer<"corrections">;
export type FinishPreview = Answer<"finishEventPreview">;
export type FinishAnswer = Answer<"finishEvent">;
export type ConfirmPreview = Answer<"confirmResultsPreview">;
export type ConfirmAnswer = Answer<"confirmResults">;
export type ReopenAnswer = Answer<"reopenResults">;
export type PublishPreview = Answer<"publishSchedulePreview">;
export type PublishAnswer = Answer<"publishSchedule">;
export type SpectatorCourtsAnswer = Answer<"setSpectatorCourts">;
export type UnpublishAnswer = Answer<"unpublishEvent">;
export type PrizesAnswer = Answer<"prizes">;
export type PrizeAward = NonNullable<PrizesAnswer["awards"]>[number];
export type EntryAccess = Answer<"entryAccess">;
export type EntryRule = EntryAccess["event"];

export type CorrectionChoice = {
  readonly matchId: string;
  readonly choice: "replay" | "stand";
};
export type EventPhase = "upcoming" | "live" | "finished" | "confirmed";

/** A division of the public snapshot: only what the picker reads. */
export interface SnapshotDivision {
  readonly id: string;
  readonly name: string;
  readonly matches: readonly LiveMatchCard[];
}
