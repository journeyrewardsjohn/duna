/**
 * One person keeping score of one event match (M-LIVE-2), on
 * `player.live.scoring.*` (docs/product/duna-live.md). The Player and Pro
 * score sheets both run on this hook, so a claim, a point, a lost signal and
 * a club takeover behave the same in both.
 *
 * - `state` first: may I, who holds it. `claim` makes this person the
 *   scorekeeper; a heartbeat goes out every 30 seconds while the sheet is
 *   open.
 * - A point or an undo is shown at once, stored on the phone, then sent in
 *   order (`scorekeeper-core.ts`). Without signal entries wait and are sent
 *   when it returns; nothing is dropped silently.
 * - A turn that ended (the club took over, a lock, a stale replacement) is
 *   said in words; entries not sent can only be put aside.
 *
 * The API, the storage and the scoring engine are passed in, so this file
 * depends on no app and is run in tests against an in-memory server.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import { useLivePoll } from "./live-poll";
import {
  acknowledgeBatch,
  classifyScoringFailure,
  endedWords,
  enqueueEntry,
  nextScoreBatch,
  parseStoredQueue,
  pointOutcome,
  putEntriesAside,
  queueFromLog,
  rebaseQueue,
  refusalWords,
  scorekeeperAsideKey,
  scorekeeperQueueKey,
  scoreText,
  scoringErrorMessage,
  sheetScore,
  sheetTimeouts,
  shownEvents,
  type EndMatchHow,
  type EndMatchPreview,
  type FoldedScore,
  type LogEvent,
  type RefusalWords,
  type ScoreEngine,
  type ScoreSide,
  type ScorekeeperApi,
  type ScorekeeperCapacity,
  type ScorekeeperEndReason,
  type ScorekeeperPerson,
  type ScorekeeperQueue,
  type ScorekeeperServerEntry,
  type ScorekeeperStorage,
  type ScorekeeperSurface,
  type ScoringMatch,
  type ScoringStateChanged,
  type ScoringWrite,
  type SendState,
  type SheetScore,
  type SheetTimeouts,
} from "@duna/tideline-core/scorekeeper";

export interface ScorekeeperOptions<E extends LogEvent, F> {
  /** Null while signed out. */
  readonly api: ScorekeeperApi<E, F> | null;
  readonly matchId: string | undefined;
  readonly deviceId: string | undefined;
  readonly surface: ScorekeeperSurface;
  readonly engine: ScoreEngine<E, F>;
  readonly storage: ScorekeeperStorage;
  readonly newId: () => string;
  /** Reports a failure and returns the reference a person can quote. */
  readonly report: (error: unknown, event: string) => string;
  /** Capacities whose final score stands at once (`LIVE_POLICY`). */
  readonly officialCapacities?: readonly ScorekeeperCapacity[];
  /** Claim as soon as the server allows it (staff opening a court's sheet). */
  readonly claimOnOpen?: boolean;
}

export type ScorekeeperPhase =
  | "loading"
  | "failed"
  /** Not the scorekeeper: the score, who holds it, and "Keep score" if allowed. */
  | "watching"
  | "keeping"
  /** The turn ended with entries still on this phone. */
  | "displaced"
  | "finished";

export type ScorekeeperBusy =
  "claim" | "release" | "end-set" | "end-match" | "preview" | null;

export interface ScorekeeperNotice {
  readonly title: string;
  readonly text: string;
  readonly reference?: string;
}

export interface Scorekeeper {
  readonly phase: ScorekeeperPhase;
  readonly failure?: {
    readonly kind: "offline" | "signed-out" | "error";
    readonly reference?: string;
    readonly message?: string;
  };
  readonly match?: ScoringMatch;
  readonly teams: { readonly a: string; readonly b: string };
  readonly score: SheetScore;
  /** "21-18, 14-11". */
  readonly scoreLine: string;
  /** In what capacity this person keeps (or would keep) score. */
  readonly capacity?: ScorekeeperCapacity;
  /** Who keeps score now, when it is someone else. */
  readonly keeper?: ScorekeeperPerson;
  readonly canClaim: boolean;
  readonly refusal: RefusalWords | null;
  readonly send: SendState;
  /** Minutes without signal after which another person may take the turn. */
  readonly staleAfterMinutes?: number;
  /** A write is on its way: the sheet stays readable and says so. */
  readonly busy: ScorekeeperBusy;
  /** The last write that failed, in words, with its reference. */
  readonly notice?: ScorekeeperNotice;
  /** The turn that ended (phase `displaced`, or a turn ended while watching). */
  readonly ended?: ReturnType<typeof endedWords>;
  readonly unsent: number;
  /** After the final score: whether it stands or waits to be confirmed. */
  readonly standsAtOnce: boolean;
  readonly canUndo: boolean;
  readonly outcomeOf: (side: ScoreSide) => "point" | "set" | "match";
  readonly point: (side: ScoreSide) => void;
  /**
   * Timeouts in the set in play; null when the format has none, so the
   * sheet shows no Timeout control.
   */
  readonly timeouts: SheetTimeouts | null;
  /** A team's timeout: queued like a point, taken back by Undo. */
  readonly timeout: (side: ScoreSide) => void;
  readonly undo: () => void;
  readonly claim: () => void;
  readonly release: () => void;
  readonly endSet: () => void;
  readonly previewEnd: (how: EndMatchHow) => Promise<EndMatchPreview | null>;
  readonly endMatch: (
    how:
      | { readonly kind: "set" }
      | { readonly kind: "retirement"; readonly side: ScoreSide },
  ) => void;
  readonly putAside: () => void;
  readonly sendNow: () => void;
  readonly retry: () => void;
  readonly dismissNotice: () => void;
}

const OFFICIAL: readonly ScorekeeperCapacity[] = ["staff", "officiating_team"];
const BACKOFF_MS = [2_000, 5_000, 10_000, 30_000];
const EMPTY_SCORE: FoldedScore = {
  status: "not-started",
  sets: [{ a: 0, b: 0 }],
  setIndex: 0,
  setsWon: { A: 0, B: 0 },
  serving: "A",
};

function sideName(side: ScoringMatch["sideA"], fallback: string): string {
  return side.team?.name ?? side.awaiting ?? fallback;
}

interface Held<E extends LogEvent, F> {
  readonly phase: ScorekeeperPhase;
  readonly state?: ScoringStateChanged<E, F>;
  readonly failure?: Scorekeeper["failure"];
  readonly ended?: {
    readonly reason: ScorekeeperEndReason;
    readonly message?: string;
  };
}

export function useScorekeeper<E extends LogEvent, F>(
  options: ScorekeeperOptions<E, F>,
): Scorekeeper {
  const { api, matchId, deviceId, surface, engine, storage, newId, report } =
    options;
  const official = options.officialCapacities ?? OFFICIAL;
  const [held, setHeldState] = useState<Held<E, F>>({ phase: "loading" });
  const [queue, setQueueState] = useState<ScorekeeperQueue<E> | null>(null);
  const [send, setSend] = useState<SendState>({ kind: "sent" });
  const [busy, setBusy] = useState<ScorekeeperBusy>(null);
  const [notice, setNotice] = useState<ScorekeeperNotice>();
  const [stands, setStands] = useState<boolean>();
  const [attempt, setAttempt] = useState(0);
  const heldRef = useRef(held);
  const queueRef = useRef<ScorekeeperQueue<E> | null>(null);
  const sending = useRef(false);
  const failures = useRef(0);
  const conflicts = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const alive = useRef(true);
  const latest = useRef({ api, deviceId, storage, newId, report, engine });
  latest.current = { api, deviceId, storage, newId, report, engine };

  const setHeld = useCallback((next: Held<E, F>) => {
    heldRef.current = next;
    setHeldState(next);
  }, []);

  const setQueue = useCallback(
    (next: ScorekeeperQueue<E> | null, persist = true) => {
      queueRef.current = next;
      setQueueState(next);
      if (!persist || !matchId) return;
      const store = latest.current.storage;
      // Only what is not sent needs to survive a restart.
      if (next && next.pending.length)
        void store
          .set(scorekeeperQueueKey(matchId), JSON.stringify(next))
          .catch(() => undefined);
      else
        void store.remove(scorekeeperQueueKey(matchId)).catch(() => undefined);
    },
    [matchId],
  );

  /** Takes the server's state: whose turn it is, and the log. */
  const adopt = useCallback(
    (state: ScoringStateChanged<E, F>, stored?: ScorekeeperQueue<E> | null) => {
      const mine = state.you.scorekeeper && state.you.thisDevice !== false;
      const before = heldRef.current;
      const current = stored ?? queueRef.current;
      const over =
        state.score.status === "complete" || state.score.status === "forfeit";
      if (mine) {
        const next = current
          ? rebaseQueue(current, state.events, state)
          : queueFromLog(state.match.id, state.events, state);
        setQueue(next);
        setHeld({ phase: over ? "finished" : "keeping", state });
        return;
      }
      const unsent = current?.pending.length ?? 0;
      const wasKeeping =
        before.phase === "keeping" || before.phase === "displaced";
      if (unsent > 0 || (wasKeeping && state.you.ended)) {
        // The turn ended: what this phone holds stays as it is, unsent.
        if (current && current !== queueRef.current) setQueue(current, false);
        setHeld({
          phase: unsent > 0 ? "displaced" : over ? "finished" : "watching",
          state,
          ended: {
            reason: state.you.ended?.reason ?? "taken_over",
            ...(before.ended?.message ? { message: before.ended.message } : {}),
          },
        });
        return;
      }
      setQueue(queueFromLog(state.match.id, state.events, state), false);
      setHeld({
        phase: over ? "finished" : "watching",
        state,
        ...(before.ended && before.state?.match.id === state.match.id
          ? { ended: before.ended }
          : {}),
      });
    },
    [setHeld, setQueue],
  );

  const displaced = useCallback(
    (reason: ScorekeeperEndReason, message?: string) => {
      const current = heldRef.current;
      const unsent = queueRef.current?.pending.length ?? 0;
      setSend({ kind: "sent" });
      setHeld({
        phase: unsent > 0 ? "displaced" : "watching",
        ...(current.state ? { state: current.state } : {}),
        ended: { reason, ...(message ? { message } : {}) },
      });
    },
    [setHeld],
  );

  /** Sends what is waiting, oldest first, one batch at a time. */
  const flush = useCallback(async () => {
    const { api: client, deviceId: device } = latest.current;
    if (sending.current || !client || !device || !matchId) return;
    if (heldRef.current.phase !== "keeping") return;
    if (!queueRef.current?.pending.length) return;
    sending.current = true;
    if (timer.current) clearTimeout(timer.current);
    let again = false;
    try {
      for (;;) {
        const current = queueRef.current;
        const batch = current
          ? nextScoreBatch(current, latest.current.newId)
          : null;
        if (!batch) break;
        setQueue(batch.queue);
        setSend({ kind: "sending", waiting: batch.queue.pending.length });
        const answer = await client.recordPoint({
          matchId,
          deviceId: device,
          surface,
          entries: batch.entries,
          idempotencyKey: batch.key,
        });
        if (!alive.current) return;
        failures.current = 0;
        conflicts.current = 0;
        const acknowledged = acknowledgeBatch(
          queueRef.current ?? batch.queue,
          batch.entries.map((entry) => entry.event.id),
          answer,
        );
        setQueue(acknowledged);
        if (answer.ended) {
          const state = heldRef.current.state;
          setHeld({ phase: "finished", ...(state ? { state } : {}) });
          break;
        }
      }
      setSend({ kind: "sent" });
    } catch (error) {
      if (!alive.current) return;
      const waiting = queueRef.current?.pending.length ?? 0;
      const kind = classifyScoringFailure(error);
      const later = () => {
        setSend({ kind: "offline", waiting });
        const wait =
          BACKOFF_MS[Math.min(failures.current, BACKOFF_MS.length - 1)]!;
        failures.current += 1;
        timer.current = setTimeout(() => void flushRef.current(), wait);
      };
      if (kind === "network") later();
      else if (kind === "refused") {
        try {
          const state = await client.state({ matchId, deviceId: device });
          if (!alive.current) return;
          if (!state.changed) later();
          else if (!(state.you.scorekeeper && state.you.thisDevice !== false)) {
            heldRef.current = { ...heldRef.current, state };
            displaced(
              state.you.ended?.reason ?? "taken_over",
              scoringErrorMessage(error),
            );
          } else if (conflicts.current < 2) {
            // Still this person's turn: the log moved (the club set the
            // score). Line up with it and send what is left.
            conflicts.current += 1;
            adopt(state);
            again = true;
          } else {
            setSend({
              kind: "failed",
              waiting,
              reference: latest.current.report(error, "live.scoring.send"),
              ...(scoringErrorMessage(error)
                ? { message: scoringErrorMessage(error) }
                : {}),
            });
          }
        } catch {
          later();
        }
      } else {
        setSend({
          kind: "failed",
          waiting,
          reference: latest.current.report(error, "live.scoring.send"),
          ...(kind === "signed-out"
            ? { message: "Sign in again to send these points." }
            : {}),
        });
      }
    } finally {
      sending.current = false;
      if (again) void flushRef.current();
    }
  }, [adopt, displaced, matchId, setHeld, setQueue, surface]);
  const flushRef = useRef(flush);
  flushRef.current = flush;

  // Open the match: the server's state, against what this phone saved.
  useEffect(() => {
    alive.current = true;
    if (!matchId) {
      setHeld({ phase: "failed", failure: { kind: "error" } });
      return;
    }
    if (!api) {
      setHeld({ phase: "failed", failure: { kind: "signed-out" } });
      return;
    }
    if (!deviceId) return;
    let active = true;
    setHeld({ phase: "loading" });
    setQueue(null, false);
    setSend({ kind: "sent" });
    setNotice(undefined);
    void (async () => {
      try {
        const [state, raw] = await Promise.all([
          api.state({ matchId, deviceId }),
          storage.get(scorekeeperQueueKey(matchId)).catch(() => null),
        ]);
        if (!active || !state.changed) return;
        let stored: ScorekeeperQueue<E> | null = null;
        try {
          stored = raw ? parseStoredQueue<E>(JSON.parse(raw), matchId) : null;
        } catch {
          stored = null;
        }
        adopt(state, stored);
        if (heldRef.current.phase === "keeping") void flushRef.current();
      } catch (error) {
        if (!active) return;
        const kind = classifyScoringFailure(error);
        setHeld({
          phase: "failed",
          failure:
            kind === "network"
              ? { kind: "offline" }
              : kind === "signed-out"
                ? { kind: "signed-out" }
                : {
                    kind: "error",
                    reference: report(error, "live.scoring.open"),
                    ...(scoringErrorMessage(error)
                      ? { message: scoringErrorMessage(error) }
                      : {}),
                  },
        });
      }
    })();
    return () => {
      active = false;
    };
    // The API object is rebuilt by the app each render; its identity is not
    // a reason to open the match again.
  }, [matchId, deviceId, Boolean(api), attempt]);

  useEffect(
    () => () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // The score as it is called, and the log when the club changes it.
  const phase = held.phase;
  const polls =
    Boolean(api && matchId && deviceId) &&
    (phase === "watching" || phase === "keeping" || phase === "finished");
  useLivePoll(
    async (signal) => {
      const { api: client, deviceId: device } = latest.current;
      const current = heldRef.current;
      if (!client || !matchId || !current.state) return;
      // While entries are waiting, the answer to them carries the truth.
      if (sending.current || queueRef.current?.pending.length) return;
      const answer = await client.state({
        matchId,
        ...(device ? { deviceId: device } : {}),
        version: current.state.version,
      });
      if (signal.aborted || !answer.changed) return;
      if (sending.current || queueRef.current?.pending.length) return;
      adopt(answer);
    },
    { enabled: polls, resetKey: matchId ?? "" },
  );

  // The heartbeat, while this person keeps score.
  const heartbeatSeconds = held.state?.heartbeatSeconds ?? 30;
  useEffect(() => {
    if (phase !== "keeping" || !matchId) return;
    const beat = async () => {
      const { api: client, deviceId: device } = latest.current;
      if (!client || !device || AppState.currentState !== "active") return;
      try {
        const answer = await client.heartbeat({ matchId, deviceId: device });
        if (!alive.current || heldRef.current.phase !== "keeping") return;
        if (!answer.scorekeeper)
          displaced(answer.ended?.reason ?? "taken_over");
      } catch {
        // A missed heartbeat is not an error to show: the next one tries.
      }
    };
    const interval = setInterval(() => void beat(), heartbeatSeconds * 1_000);
    const subscription = AppState.addEventListener("change", (next) => {
      if (next !== "active") return;
      failures.current = 0;
      void beat();
      void flushRef.current();
    });
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [displaced, heartbeatSeconds, matchId, phase]);

  const failWrite = useCallback(
    (error: unknown, title: string, event: string) => {
      const kind = classifyScoringFailure(error);
      if (kind === "network") {
        setNotice({
          title,
          text: "No connection. This needs signal; try again when it returns.",
        });
        return;
      }
      const message = scoringErrorMessage(error);
      setNotice({
        title,
        text: message ?? "It could not be saved.",
        ...(kind === "refused"
          ? {}
          : { reference: latest.current.report(error, event) }),
      });
    },
    [],
  );

  const reload = useCallback(async () => {
    const { api: client, deviceId: device } = latest.current;
    if (!client || !matchId) return;
    const state = await client.state({
      matchId,
      ...(device ? { deviceId: device } : {}),
    });
    if (alive.current && state.changed) adopt(state);
  }, [adopt, matchId]);

  const claim = useCallback(() => {
    const { api: client, deviceId: device } = latest.current;
    if (!client || !device || !matchId || busy) return;
    setBusy("claim");
    setNotice(undefined);
    void (async () => {
      try {
        await client.claim({
          matchId,
          deviceId: device,
          surface,
          idempotencyKey: latest.current.newId(),
        });
        heldRef.current = { ...heldRef.current, ended: undefined };
        await reload();
      } catch (error) {
        if (!alive.current) return;
        failWrite(error, "Could not start keeping score", "live.scoring.claim");
        // The refusal's own words are in the state: read it again.
        if (classifyScoringFailure(error) === "refused")
          await reload().catch(() => undefined);
      } finally {
        if (alive.current) setBusy(null);
      }
    })();
  }, [busy, failWrite, matchId, reload, surface]);

  // Staff opening a court's sheet keep score at once, when allowed.
  const claimOnOpen = options.claimOnOpen === true;
  const autoClaimed = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!claimOnOpen || phase !== "watching" || !held.state) return;
    if (!held.state.claim.allowed || held.ended) return;
    if (autoClaimed.current === held.state.match.id) return;
    autoClaimed.current = held.state.match.id;
    claim();
  }, [claim, claimOnOpen, held.ended, held.state, phase]);

  /** A server entry needs everything before it sent first. */
  const settled = useCallback(async (): Promise<boolean> => {
    await flushRef.current();
    return !queueRef.current?.pending.length && !sending.current;
  }, []);

  const serverEntry = useCallback(
    (
      kind: "end-set" | "end-match",
      run: (
        client: ScorekeeperApi<E, F>,
        entry: ScorekeeperServerEntry,
      ) => Promise<ScoringWrite>,
    ) => {
      const { api: client, deviceId: device } = latest.current;
      if (!client || !device || !matchId || busy) return;
      setBusy(kind);
      setNotice(undefined);
      const title =
        kind === "end-set"
          ? "The set was not ended"
          : "The match was not ended";
      void (async () => {
        try {
          if (!(await settled())) {
            setNotice({
              title,
              text: "Points from this phone are still waiting to send. Try again once they are sent.",
            });
            return;
          }
          const answer = await run(client, {
            matchId,
            deviceId: device,
            surface,
            eventId: latest.current.newId(),
            occurredAt: new Date().toISOString(),
            idempotencyKey: latest.current.newId(),
          });
          if (!alive.current) return;
          await reload().catch(() => undefined);
          if (answer.ended) {
            const state = heldRef.current.state;
            setHeld({ phase: "finished", ...(state ? { state } : {}) });
          }
        } catch (error) {
          if (!alive.current) return;
          failWrite(error, title, `live.scoring.${kind}`);
          if (classifyScoringFailure(error) === "refused")
            await reload().catch(() => undefined);
        } finally {
          if (alive.current) setBusy(null);
        }
      })();
    },
    [busy, failWrite, matchId, reload, setHeld, settled, surface],
  );

  const state = held.state;
  const events = useMemo(() => (queue ? shownEvents(queue) : []), [queue]);
  const folded = useMemo(
    // What this phone shows includes what it has not sent yet.
    () =>
      state
        ? queue
          ? engine.fold(events, state.format)
          : state.score
        : EMPTY_SCORE,
    // The engine is a constant of the app.
    [events, queue, state],
  );
  const unsent = queue?.pending.length ?? 0;
  const keeping = phase === "keeping";
  const capacity = state?.you.capacity;

  return useMemo<Scorekeeper>(() => {
    const add = (event: E | undefined) => {
      const current = queueRef.current;
      if (!event || !current || heldRef.current.phase !== "keeping") return;
      setQueue(enqueueEntry(current, event));
      setSend((value) =>
        value.kind === "offline" || value.kind === "failed"
          ? { ...value, waiting: value.waiting + 1 }
          : { kind: "sending", waiting: 1 },
      );
      void flushRef.current();
    };
    const ended = held.ended
      ? endedWords(held.ended.reason, unsent, held.ended.message)
      : undefined;
    const timeouts =
      state && engine.timeout
        ? sheetTimeouts(folded, engine.timeoutsPerSet?.(state.format))
        : null;
    return {
      phase,
      ...(held.failure ? { failure: held.failure } : {}),
      ...(state
        ? { match: state.match, staleAfterMinutes: state.staleAfterMinutes }
        : {}),
      teams: {
        a: state ? sideName(state.match.sideA, "Team A") : "Team A",
        b: state ? sideName(state.match.sideB, "Team B") : "Team B",
      },
      score: sheetScore(folded),
      scoreLine: scoreText(folded),
      ...(capacity ? { capacity } : {}),
      ...(!keeping && (state?.claim.heldBy ?? state?.match.scorekeeper)
        ? { keeper: state.claim.heldBy ?? state.match.scorekeeper }
        : {}),
      canClaim: phase === "watching" && Boolean(state?.claim.allowed),
      refusal: phase === "watching" && state ? refusalWords(state.claim) : null,
      send:
        keeping && unsent === 0 && send.kind !== "sending"
          ? { kind: "sent" }
          : send,
      busy,
      ...(notice ? { notice } : {}),
      ...(ended ? { ended } : {}),
      unsent,
      standsAtOnce: stands ?? Boolean(capacity && official.includes(capacity)),
      canUndo:
        keeping &&
        Boolean(state) &&
        Boolean(
          engine.undo(events, "00000000-0000-4000-8000-000000000000", ""),
        ),
      outcomeOf: (side) =>
        state ? pointOutcome(engine, events, state.format, side) : "point",
      point: (side) => {
        if (folded.status === "complete" || folded.status === "forfeit") return;
        add(engine.point(side, newId(), new Date().toISOString()));
      },
      timeouts,
      timeout: (side) => {
        if (folded.status === "complete" || folded.status === "forfeit") return;
        // The engine ignores a timeout past the allowance: never queue one.
        if (!engine.timeout || !timeouts) return;
        if (timeouts.left[side === "A" ? 0 : 1] < 1) return;
        add(engine.timeout(side, newId(), new Date().toISOString()));
      },
      undo: () => add(engine.undo(events, newId(), new Date().toISOString())),
      claim,
      release: () => {
        if (!api || !matchId || busy) return;
        setBusy("release");
        setNotice(undefined);
        void (async () => {
          try {
            if (!(await settled())) {
              setNotice({
                title: "Points are still waiting to send",
                text: "Stop keeping score once they are sent, or keep this sheet open until signal returns.",
              });
              return;
            }
            await api.release({ matchId, idempotencyKey: newId() });
            heldRef.current = {
              ...heldRef.current,
              phase: "watching",
              ended: undefined,
            };
            await reload();
          } catch (error) {
            if (alive.current)
              failWrite(
                error,
                "Could not stop keeping score",
                "live.scoring.release",
              );
          } finally {
            if (alive.current) setBusy(null);
          }
        })();
      },
      endSet: () =>
        serverEntry("end-set", (client, entry) => client.endSet(entry)),
      previewEnd: async (how) => {
        if (!api || !matchId) return null;
        setBusy("preview");
        try {
          const preview = await api.endMatchPreview({ matchId, how });
          if (alive.current) setStands(preview.standsAtOnce);
          return preview;
        } catch {
          // The preview is a courtesy: ending the match does not need it.
          return null;
        } finally {
          if (alive.current) setBusy(null);
        }
      },
      endMatch: (how) =>
        serverEntry("end-match", (client, entry) =>
          client.endMatch({ ...entry, how, confirmed: true }),
        ),
      putAside: () => {
        const current = queueRef.current;
        if (!current || !matchId) return;
        const { queue: emptied, aside } = putEntriesAside(current);
        if (aside.length)
          void storage
            .set(
              scorekeeperAsideKey(matchId),
              JSON.stringify({ at: new Date().toISOString(), entries: aside }),
            )
            .catch(() => undefined);
        setQueue(emptied);
        setSend({ kind: "sent" });
        const now = heldRef.current;
        setHeld({
          phase: "watching",
          ...(now.state ? { state: now.state } : {}),
          ...(now.ended ? { ended: now.ended } : {}),
        });
        void reload().catch(() => undefined);
      },
      sendNow: () => {
        failures.current = 0;
        void flushRef.current();
      },
      retry: () => setAttempt((value) => value + 1),
      dismissNotice: () => setNotice(undefined),
    };
    // `engine`, `storage` and `newId` are constants of the app.
  }, [
    api,
    busy,
    capacity,
    claim,
    events,
    failWrite,
    folded,
    held,
    keeping,
    matchId,
    notice,
    phase,
    reload,
    send,
    serverEntry,
    setHeld,
    setQueue,
    settled,
    stands,
    state,
    unsent,
  ]);
}
