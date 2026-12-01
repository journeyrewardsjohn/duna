/**
 * The Duna Live answers Pro reads (docs/product/duna-live.md), named once
 * from the API client so the model, the hooks and the screens agree.
 */
import type { LiveDesk, LiveMatchCard } from "@duna/api";
import type { DunaApiClient } from "../../../mobile-api";

export type { LiveDesk, LiveMatchCard };

type Operator = DunaApiClient["operator"];
export type DeskCourt = LiveDesk["courts"][number];
export type QueueEntry = LiveDesk["queue"][number];
export type DeskCan = LiveDesk["can"];
export type ResultPreview = Awaited<
  ReturnType<Operator["live"]["recordMatchResultPreview"]["query"]>
>;
export type StaffPlayer = Awaited<
  ReturnType<Operator["live"]["eventPlayers"]["query"]>
>["results"][number];
export type CallAnswer = Awaited<
  ReturnType<Operator["live"]["callTeamsToCourt"]["mutate"]>
>;
export type Competition = Awaited<
  ReturnType<Operator["tournamentCompetition"]["query"]>
>;
export type CompetitionMatch =
  Competition["divisions"][number]["matches"][number];
export type DivisionDetail = Awaited<
  ReturnType<Operator["divisionDetail"]["query"]>
>;
export type ScoringState = Awaited<
  ReturnType<Operator["matchScoringState"]["query"]>
>;
