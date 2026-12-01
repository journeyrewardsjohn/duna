/**
 * Keep score of an event match (M-LIVE-2). "Keep score" on a match claims
 * it (`player.live.scoring.claim`); the sheet is the one Pro's staff use
 * (`ScoreSheet`, `@duna/ui/native`): a large target per team, Undo, End set,
 * End match with who advances, and Stop. Points without signal wait on the
 * phone and are sent in order; a turn the club ends is said in words and
 * unsent points can only be put aside.
 */
import { report } from "@duna/observability";
import {
  isScoringPreview,
  ScoreSheet,
  useScorekeeper,
  type ScoringPreview,
} from "@duna/ui/native";
import * as Crypto from "expo-crypto";
import { StatusBar } from "expo-status-bar";
import { useContext, useEffect, useMemo, useState } from "react";
import { usePlayerRuntime } from "../../../runtime";
import {
  RouteChromeContext,
  RouteEntryContext,
  useShell,
} from "../../app/ShellContext";
import { usePaneEdges } from "../../app/ui";
import { BackControl } from "../../shared/BackControl";
import { useKeepScreenOn } from "../score/keep-awake";
import { scoringDeviceId } from "../score/live-store";
import { findEventMatch } from "./match-model";
import { previewLiveDay } from "./preview-event-day";
import {
  previewScoring,
  scoreEngine,
  scoringApi,
  scoringStorage,
} from "./scoring";

const ASKS: Partial<
  Record<ScoringPreview, "final" | "end-set" | "end-match" | "release">
> = {
  final: "final",
  "end-set": "end-set",
  "end-match": "end-match",
  release: "release",
};

export function EventScoreScreen() {
  const entry = useContext(RouteEntryContext);
  const chrome = useContext(RouteChromeContext);
  const runtime = usePlayerRuntime();
  const shell = useShell();
  const edges = usePaneEdges();
  const matchId = entry?.subject;
  const preview = runtime.mode === "preview";
  const scenario: ScoringPreview = isScoringPreview(entry?.prompt)
    ? entry.prompt
    : "claim";
  const [deviceId, setDeviceId] = useState<string>();
  useEffect(() => {
    let active = true;
    void scoringDeviceId().then((id) => {
      if (active) setDeviceId(id);
    });
    return () => {
      active = false;
    };
  }, []);

  const client = runtime.mode === "live" ? runtime.client : undefined;
  const source = useMemo(() => {
    if (!preview)
      return {
        api: client ? scoringApi(client) : null,
        storage: scoringStorage,
      };
    const { snapshot, day } = previewLiveDay("bracket", Date.now());
    const match =
      findEventMatch(snapshot, matchId) ?? findEventMatch(snapshot, "pv-s1")!;
    const mine = day.entries.some(
      (item) =>
        item.team &&
        (match.sideA.team?.id === item.team.id ||
          match.sideB.team?.id === item.team.id),
    );
    const final = findEventMatch(snapshot, "pv-f");
    return previewScoring(
      scenario,
      match,
      mine ? "entrant" : "member",
      final && match.sideA.team
        ? [
            {
              match: final,
              change: "teams-set",
              after: { teamA: { name: match.sideA.team.name } },
            },
          ]
        : undefined,
    );
  }, [client, matchId, preview, scenario]);

  const sheet = useScorekeeper({
    api: source.api,
    matchId,
    deviceId,
    surface: "player",
    engine: scoreEngine,
    storage: source.storage,
    newId: Crypto.randomUUID,
    report: (error, event) => report(error, { event: `player.${event}` }),
  });
  // The phone stays awake while this person is the scorekeeper.
  useKeepScreenOn(sheet.phase === "keeping", "duna-event-score");

  const back = chrome.onBack ?? (() => shell.back());
  const ask = preview ? ASKS[scenario] : undefined;
  return (
    <>
      {chrome.ownsStatusBar ? <StatusBar style="light" /> : null}
      <ScoreSheet
        doneLabel={`Back to ${chrome.backLabel}`}
        insets={edges}
        onDone={back}
        sheet={sheet}
        signedOutText="Sign in to Duna to keep score of this match."
        top={
          <BackControl
            onPress={back}
            testID="score-back"
            to={chrome.backLabel}
            tone="surface"
          />
        }
        {...(preview
          ? { note: "Preview: example match, nothing is sent." }
          : {})}
        {...(ask ? { openOn: ask } : {})}
      />
    </>
  );
}
