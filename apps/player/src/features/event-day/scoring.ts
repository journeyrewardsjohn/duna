/**
 * Keeping score of an event match from the Player (M-LIVE-2): the engine,
 * the API and the phone's storage handed to the shared score sheet
 * (`useScorekeeper`, `@duna/ui/native`), on `player.live.scoring.*` with
 * `surface: "player"`. Preview builds run the same sheet on an in-memory
 * server, so nothing is sent.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  createUndoEvent,
  foldScore,
  standardBeachFormat,
  type MatchFormat,
  type ScoreEvent,
} from "@duna/league-engine/scoring";
import {
  type ScoreEngine,
  type ScorekeeperApi,
  type ScorekeeperCapacity,
  type ScorekeeperStorage,
  type ScoringMatch,
} from "@duna/tideline-core/scorekeeper";
import {
  createPreviewScoring,
  type ScoringPreview,
} from "@duna/tideline-core/scorekeeper-memory";
import type { DunaApiClient } from "../../../mobile-api";

export const scoreEngine: ScoreEngine<ScoreEvent, MatchFormat> = {
  fold: (events, format) => foldScore(events, format),
  point: (winner, id, occurredAt) => ({
    id,
    type: "rally-won",
    winner,
    occurredAt,
  }),
  undo: (events, id, occurredAt) => createUndoEvent(events, { id, occurredAt }),
  timeout: (team, id, occurredAt) => ({
    id,
    type: "timeout",
    team,
    occurredAt,
  }),
  timeoutsPerSet: (format) => format.timeoutsPerTeamPerSet,
};

export const scoringStorage: ScorekeeperStorage = {
  get: (key) => AsyncStorage.getItem(key),
  set: (key, value) => AsyncStorage.setItem(key, value),
  remove: (key) => AsyncStorage.removeItem(key),
};

/** `player.live.scoring`, as the score sheet calls it. */
export function scoringApi(
  client: DunaApiClient,
): ScorekeeperApi<ScoreEvent, MatchFormat> {
  const scoring = client.player.live.scoring;
  return {
    state: (input) => scoring.state.query(input),
    claim: (input) => scoring.claim.mutate(input),
    release: (input) => scoring.release.mutate(input),
    heartbeat: (input) => scoring.heartbeat.mutate(input),
    recordPoint: (input) =>
      scoring.recordPoint.mutate({ ...input, entries: [...input.entries] }),
    endSet: (input) => scoring.endSet.mutate(input),
    endMatchPreview: (input) => scoring.endMatchPreview.query(input),
    endMatch: (input) => scoring.endMatch.mutate(input),
  };
}

const START: ScoreEvent = {
  id: "00000000-0000-4000-8000-000000000000",
  type: "match-started",
  initialServer: "A",
  occurredAt: new Date(0).toISOString(),
};

/** Preview builds: the sheet in one of its states, on example data. */
export function previewScoring(
  scenario: ScoringPreview,
  match: ScoringMatch,
  capacity: ScorekeeperCapacity,
  downstream?: Parameters<
    typeof createPreviewScoring<ScoreEvent, MatchFormat>
  >[1]["downstream"],
) {
  return createPreviewScoring<ScoreEvent, MatchFormat>(scenario, {
    // Who holds the match is the scenario's to say, not the card's.
    match: { ...match, state: "live", scorekeeper: undefined },
    format: standardBeachFormat,
    engine: scoreEngine,
    capacity,
    start: START,
    sets: [
      [21, 18],
      [14, 11],
    ],
    matchPoint: [
      [21, 18],
      [20, 18],
    ],
    finished: [
      [21, 18],
      [21, 18],
    ],
    make: {
      endSet: (score, id, occurredAt) => {
        const set = score.sets[score.setIndex];
        return {
          id,
          type: "set-score-recorded",
          setIndex: score.setIndex,
          a: set?.a ?? 0,
          b: set?.b ?? 0,
          final: true,
          occurredAt,
        };
      },
      retire: (side, id, occurredAt) => ({
        id,
        type: "match-forfeited",
        winner: side === "A" ? "B" : "A",
        occurredAt,
      }),
    },
    ...(downstream ? { downstream } : {}),
  });
}
