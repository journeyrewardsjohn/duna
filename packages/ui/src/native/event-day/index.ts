/**
 * `@duna/ui/native/event-day`: the Tideline 5 live parts for React Native
 * (docs/design/tideline-5.md). The logic is shared with the web
 * (`tideline/event-day/event-day-core`), so both say and sort the same.
 * Skeleton timing (250 ms wait, 400 ms hold) is `LoadingState` with
 * `skeleton`, from `@duna/ui/native/states`.
 */
export {
  NumberRoll,
  PathBranch,
  StatusChip,
  SyncStatus,
  TimelineRow,
  UpdatingLine,
  type NumberRollProps,
  type PathBranchProps,
  type StatusChipProps,
  type TimelineRowProps,
} from "./Parts";
export {
  BracketMatch,
  BracketRoundList,
  CourtMap,
  PoolTable,
  ScoreStepper,
  type CourtMapProps,
  type ScoreStepperProps,
} from "./Boards";
export {
  createPoller,
  LIVE_POLL_MAX_MS,
  LIVE_POLL_MS,
  pollDelay,
  useLivePoll,
  type Poller,
  type PollerOptions,
} from "./live-poll";
export {
  createSearchRunner,
  SEARCH_DEBOUNCE_MS,
  SEARCH_MIN_LENGTH,
  useLiveSearch,
  type SearchRunner,
  type SearchView,
} from "./live-search";
// Keeping score of an event match (M-LIVE-2): one sheet for both apps. The
// queue, the words and the in-memory server are `@duna/tideline-core`.
export { ScoreSheet, type ScoreSheetProps } from "./ScoreSheet";
export { useScorekeeper } from "./use-scorekeeper";
export type {
  Scorekeeper,
  ScorekeeperOptions,
  ScorekeeperPhase,
} from "./use-scorekeeper";
export * from "@duna/tideline-core/scorekeeper";
export * from "@duna/tideline-core/scorekeeper-memory";
export {
  bracketLayout,
  bracketMatchLabel,
  courtMapSummary,
  defaultBracketRound,
  floatingLabelCollapsed,
  numberRollText,
  poolStandings,
  syncNote,
  type BracketMatchData,
  type BracketRoundData,
  type PoolRow,
  type StatusTone,
  type SyncState,
} from "../../tideline/event-day/event-day-core";
