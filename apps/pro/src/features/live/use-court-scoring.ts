/**
 * Courtside scoring for the score sheet, on the existing procedures
 * (`startMatchScoring`, `matchScoringState`, `appendMatchEvents`) and the
 * existing on-device queue (`duna-pro-score-<match>`, the key `ScorerScreen`
 * writes), so a match begun on either screen continues on the other. The
 * score events themselves are unchanged.
 *
 * Entries made without signal wait on the phone ("Waiting to send") and are
 * sent in order when it returns. A disagreement with the server's log is
 * never resolved silently: `conflict` holds both scores for a person to
 * choose (`score-queue.ts` has the rule).
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  createUndoEvent,
  standardBeachFormat,
  type MatchFormat,
  type ScoreEvent,
} from "@duna/league-engine";
import { pollDelay } from "@duna/ui/native";
import * as Crypto from "expo-crypto";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import { useProRuntime } from "../../../runtime";
import { loadDeviceId } from "../courtside/device-id";
import { peekDevParam } from "../dev/dev-params";
import { classifyFailure, errorCode, type Failure } from "../session/failure";
import { isNetworkFailure } from "../today/use-day";
import {
  acknowledge,
  enqueue,
  keepMine,
  nextBatch,
  queueFromServer,
  reconcile,
  summarize,
  type Reconciliation,
  type ScoreQueue,
  type ScoreSummary,
  type ServerLog,
} from "./score-queue";
import { seedEvents } from "./seed-events";
import type { ScoringState } from "./types";

export type SendState = "sent" | "sending" | "waiting";
type Conflict = Extract<Reconciliation, { kind: "conflict" }>;

export interface CourtScoring {
  readonly phase: "opening" | "ready" | "failed";
  readonly failure?: Failure;
  readonly teamA: string;
  readonly teamB: string;
  readonly venue?: string;
  readonly format: MatchFormat;
  readonly summary: ScoreSummary;
  readonly events: readonly ScoreEvent[];
  readonly send: SendState;
  /** Entries on this phone that the server does not have yet. */
  readonly waiting: number;
  readonly conflict?: {
    readonly reason: Conflict["reason"];
    readonly canKeepMine: boolean;
    readonly mine: ScoreSummary;
    readonly theirs: ScoreSummary;
    readonly waiting: number;
    readonly otherName?: string;
  };
  readonly canUndo: boolean;
  readonly point: (side: "A" | "B") => void;
  readonly undo: () => void;
  readonly sendNow: () => void;
  readonly resolve: (keep: "mine" | "theirs") => void;
  readonly retry: () => void;
}

const storageKey = (matchId: string) => `duna-pro-score-${matchId}`;

function serverLog(scoring: ScoringState): ServerLog {
  return {
    deviceId: scoring.deviceId,
    events: scoring.events,
    nextSequence: scoring.nextSequence,
    nextMonotonicCounter: scoring.nextMonotonicCounter,
  };
}

const EMPTY: ScoreQueue = {
  events: [],
  pending: [],
  nextSequence: 1,
  nextCounter: 1,
};

export function useCourtScoring(input: {
  readonly matchId: string | undefined;
  /** From the desk: whether play has begun (else scoring is started here). */
  readonly started?: boolean;
  readonly names?: { readonly a: string; readonly b: string };
}): CourtScoring {
  const { matchId, started, names } = input;
  const { client, mode } = useProRuntime();
  const preview = mode === "preview";
  const [phase, setPhase] = useState<CourtScoring["phase"]>("opening");
  const [failure, setFailure] = useState<Failure>();
  const [scoring, setScoring] = useState<ScoringState>();
  const [queue, setQueueState] = useState<ScoreQueue>(EMPTY);
  const [send, setSend] = useState<SendState>("sent");
  const [conflict, setConflict] = useState<Conflict>();
  const [attempt, setAttempt] = useState(0);
  const queueRef = useRef(queue);
  const deviceRef = useRef<string | undefined>(undefined);
  const scoringRef = useRef<ScoringState | undefined>(undefined);
  const sending = useRef(false);
  const failures = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const batchKey = useRef<{ key: string; from: number; to: number } | null>(
    null,
  );
  const holdOffline = preview && peekDevParam("step") === "offline";

  const setQueue = useCallback(
    (next: ScoreQueue) => {
      queueRef.current = next;
      setQueueState(next);
      if (matchId && !preview)
        void AsyncStorage.setItem(
          storageKey(matchId),
          JSON.stringify({
            events: next.events,
            pending: next.pending,
            nextSequence: next.nextSequence,
            nextCounter: next.nextCounter,
          }),
        ).catch(() => undefined);
    },
    [matchId, preview],
  );

  const adopt = useCallback((next: ScoringState) => {
    scoringRef.current = next;
    setScoring(next);
  }, []);

  /** Sends what is waiting, oldest first, one batch at a time. */
  const flush = useCallback(async () => {
    if (sending.current || !matchId) return;
    if (preview) {
      if (holdOffline) {
        setSend(queueRef.current.pending.length ? "waiting" : "sent");
        return;
      }
      // Nothing is sent in a preview: the entries simply count as sent.
      setQueue({ ...queueRef.current, pending: [] });
      setSend("sent");
      return;
    }
    const device = deviceRef.current;
    if (!client || !device || !scoringRef.current) return;
    sending.current = true;
    if (timer.current) clearTimeout(timer.current);
    try {
      while (queueRef.current.pending.length) {
        const batch = nextBatch(queueRef.current);
        const from = batch[0]!.sequence;
        const to = batch.at(-1)!.sequence;
        // The same batch retried carries the same key.
        if (batchKey.current?.from !== from || batchKey.current.to !== to)
          batchKey.current = { key: Crypto.randomUUID(), from, to };
        setSend("sending");
        const result = await client.operator.appendMatchEvents.mutate({
          matchId,
          deviceId: device,
          events: [...batch],
          idempotencyKey: batchKey.current.key,
        });
        batchKey.current = null;
        failures.current = 0;
        adopt(result.scoring);
        setQueue(acknowledge(queueRef.current, serverLog(result.scoring)));
      }
      setSend("sent");
    } catch (error) {
      setSend("waiting");
      if (isNetworkFailure(error) || !errorCode(error)) {
        // No signal: keep the entries and try again, backing off.
        failures.current += 1;
        timer.current = setTimeout(
          () => void flushRef.current(),
          pollDelay(failures.current, 4_000, 60_000),
        );
      } else {
        // The server refused the entries: compare logs and ask a person.
        try {
          const latest = await client.operator.matchScoringState.query({
            matchId,
          });
          adopt(latest);
          const outcome = reconcile(
            queueRef.current,
            serverLog(latest),
            device,
          );
          if (outcome.kind === "conflict") setConflict(outcome);
          else {
            setQueue(outcome.queue);
            setFailure(classifyFailure(error, "pro.live.score.send-failed"));
          }
        } catch {
          failures.current += 1;
          timer.current = setTimeout(
            () => void flushRef.current(),
            pollDelay(failures.current, 4_000, 60_000),
          );
        }
      }
    } finally {
      sending.current = false;
    }
  }, [adopt, client, holdOffline, matchId, preview, setQueue]);
  const flushRef = useRef(flush);
  flushRef.current = flush;

  // Open the match: this phone's saved entries against the server's log.
  useEffect(() => {
    if (!matchId) return;
    let active = true;
    setPhase("opening");
    setFailure(undefined);
    setConflict(undefined);
    if (preview) {
      const base = seedEvents([
        [21, 17],
        [18, 17],
      ]);
      const serverSide: ServerLog = {
        deviceId: "pv-device",
        events: base,
        nextSequence: base.length + 1,
        nextMonotonicCounter: base.length + 1,
      };
      deviceRef.current = "pv-device";
      if (peekDevParam("step") === "conflict") {
        // This phone holds two points the desk never got; the desk scored one.
        let mine = queueFromServer(serverSide);
        for (const winner of ["A", "A"] as const)
          mine = enqueue(mine, {
            id: `pv-mine-${mine.nextSequence}`,
            type: "rally-won",
            winner,
            occurredAt: new Date().toISOString(),
          });
        const theirs: ServerLog = {
          ...serverSide,
          events: [
            ...base,
            {
              id: "pv-theirs",
              type: "rally-won",
              winner: "B",
              occurredAt: new Date().toISOString(),
            },
          ],
          nextSequence: serverSide.nextSequence + 1,
          nextMonotonicCounter: serverSide.nextMonotonicCounter + 1,
        };
        const outcome = reconcile(mine, theirs, "pv-device");
        if (outcome.kind === "conflict") setConflict(outcome);
        setQueue(mine);
      } else {
        let seeded = queueFromServer(serverSide);
        if (holdOffline)
          for (const winner of ["A", "B", "A"] as const)
            seeded = enqueue(seeded, {
              id: `pv-wait-${seeded.nextSequence}`,
              type: "rally-won",
              winner,
              occurredAt: new Date().toISOString(),
            });
        setQueue(seeded);
        setSend(holdOffline ? "waiting" : "sent");
      }
      setPhase("ready");
      return;
    }
    if (!client) return;
    void (async () => {
      try {
        const device = await loadDeviceId();
        deviceRef.current = device;
        const start = () =>
          client.operator.startMatchScoring.mutate({
            matchId,
            deviceId: device,
            initialServer: "A",
            confirmed: true,
            idempotencyKey: Crypto.randomUUID(),
          });
        let server: ScoringState;
        if (started === false) server = await start();
        else {
          try {
            server = await client.operator.matchScoringState.query({ matchId });
          } catch (error) {
            // Not begun yet (opened from a link): begin it here.
            if (started === true || isNetworkFailure(error)) throw error;
            server = await start();
          }
        }
        if (!active) return;
        adopt(server);
        const raw = await AsyncStorage.getItem(storageKey(matchId)).catch(
          () => null,
        );
        let saved: Pick<ScoreQueue, "events" | "pending"> | null = null;
        try {
          const parsed = raw ? (JSON.parse(raw) as Partial<ScoreQueue>) : null;
          if (parsed?.events && parsed.pending)
            saved = { events: parsed.events, pending: parsed.pending };
        } catch {
          saved = null;
        }
        const outcome = reconcile(saved, serverLog(server), device);
        if (outcome.kind === "conflict") {
          setConflict(outcome);
          setQueue(outcome.mine);
        } else {
          setQueue(outcome.queue);
          if (outcome.kind === "resume") setSend("waiting");
        }
        setPhase("ready");
        if (outcome.kind === "resume") void flushRef.current();
      } catch (error) {
        if (!active) return;
        setFailure(classifyFailure(error, "pro.live.score.open-failed"));
        setPhase("failed");
      }
    })();
    return () => {
      active = false;
    };
  }, [
    adopt,
    attempt,
    client,
    holdOffline,
    matchId,
    preview,
    setQueue,
    started,
  ]);

  // Back in front, or signal back: send what is waiting.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") void flushRef.current();
    });
    return () => {
      subscription.remove();
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const format = scoring?.format ?? standardBeachFormat;
  const summary = useMemo(
    () => summarize(queue.events, format),
    [queue.events, format],
  );
  const blocked = Boolean(conflict) || phase !== "ready";

  const add = useCallback(
    (event: ScoreEvent) => {
      setQueue(enqueue(queueRef.current, event));
      setSend(holdOffline ? "waiting" : "sending");
      void flushRef.current();
    },
    [holdOffline, setQueue],
  );

  return {
    phase,
    ...(failure ? { failure } : {}),
    teamA: scoring?.teamA.name ?? names?.a ?? "Team A",
    teamB: scoring?.teamB.name ?? names?.b ?? "Team B",
    ...(scoring?.venueName ? { venue: scoring.venueName } : {}),
    format,
    summary,
    events: queue.events,
    send: queue.pending.length === 0 && send !== "sending" ? "sent" : send,
    waiting: queue.pending.length,
    ...(conflict
      ? {
          conflict: {
            reason: conflict.reason,
            canKeepMine: conflict.canKeepMine,
            mine: summarize(conflict.mine.events, format),
            theirs: summarize(conflict.theirs.events, format),
            waiting: conflict.mine.pending.length,
            ...(scoring?.reporting.lastReporter
              ? { otherName: scoring.reporting.lastReporter.displayName }
              : {}),
          },
        }
      : {}),
    canUndo:
      !blocked &&
      Boolean(createUndoEvent(queue.events, { id: "probe", occurredAt: "" })),
    point: (side) => {
      if (blocked || summary.complete) return;
      add({
        id: Crypto.randomUUID(),
        type: "rally-won",
        winner: side,
        occurredAt: new Date().toISOString(),
      });
    },
    undo: () => {
      if (blocked) return;
      const event = createUndoEvent(queueRef.current.events, {
        id: Crypto.randomUUID(),
        occurredAt: new Date().toISOString(),
      });
      if (event) add(event);
    },
    sendNow: () => {
      failures.current = 0;
      void flushRef.current();
    },
    resolve: (keep) => {
      if (!conflict) return;
      const server: ServerLog = {
        deviceId: deviceRef.current ?? "",
        events: conflict.theirs.events,
        nextSequence: conflict.theirs.nextSequence,
        nextMonotonicCounter: conflict.theirs.nextCounter,
      };
      const next =
        keep === "mine" && conflict.canKeepMine
          ? keepMine(conflict.mine, server, {
              id: () => Crypto.randomUUID(),
              now: () => new Date().toISOString(),
            })
          : conflict.theirs;
      setConflict(undefined);
      setQueue(next);
      setSend(next.pending.length ? "waiting" : "sent");
      void flushRef.current();
    },
    retry: () => setAttempt((value) => value + 1),
  };
}
