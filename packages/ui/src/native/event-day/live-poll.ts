/**
 * Polling a live answer by version (docs/product/duna-live.md: "the snapshot
 * is built for polling"). One poller per screen: it asks again a few seconds
 * after each answer, stops while the app is in the background, asks at once
 * when it returns, and waits longer after each failure in a row.
 *
 * `createPoller` is plain logic with its timers injected (unit-tested);
 * `useLivePoll` ties one to the screen and to the app's state.
 */
import { useEffect, useMemo, useRef } from "react";
import { AppState } from "react-native";

export const LIVE_POLL_MS = 5_000;
export const LIVE_POLL_MAX_MS = 60_000;

/** The wait before the next poll: doubles per failure in a row, capped. */
export function pollDelay(
  failures: number,
  baseMs: number = LIVE_POLL_MS,
  maxMs: number = LIVE_POLL_MAX_MS,
): number {
  const steps = Math.max(0, Math.min(failures, 10));
  return Math.min(maxMs, baseMs * 2 ** steps);
}

export interface PollerOptions {
  /** One poll. Rejecting counts as a failure; an aborted poll does not. */
  readonly run: (signal: AbortSignal) => Promise<void>;
  readonly baseMs?: number;
  readonly maxMs?: number;
  readonly setTimer?: (fn: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
}

export interface Poller {
  /** Polls now and keeps polling. */
  readonly start: () => void;
  /** Background: stops the timer and abandons a poll in flight. */
  readonly pause: () => void;
  /** Foreground: polls at once. */
  readonly resume: () => void;
  /** Polls at once (pull to refresh, "Try again"), without waiting. */
  readonly now: () => void;
  readonly stop: () => void;
  readonly failures: () => number;
}

export function createPoller({
  run,
  baseMs = LIVE_POLL_MS,
  maxMs = LIVE_POLL_MAX_MS,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (handle) =>
    clearTimeout(handle as ReturnType<typeof setTimeout>),
}: PollerOptions): Poller {
  let active = false;
  let paused = false;
  let failures = 0;
  let timer: unknown;
  let controller: AbortController | undefined;
  /** Each poll has a turn; an abandoned poll's ending schedules nothing. */
  let turn = 0;

  const clear = () => {
    if (timer !== undefined) clearTimer(timer);
    timer = undefined;
    controller?.abort();
    controller = undefined;
  };

  const tick = () => {
    if (!active || paused) return;
    clear();
    turn += 1;
    const mine = turn;
    const current = new AbortController();
    controller = current;
    void run(current.signal)
      .then(
        () => {
          if (mine === turn) failures = 0;
        },
        () => {
          if (mine === turn && !current.signal.aborted) failures += 1;
        },
      )
      .then(() => {
        if (mine !== turn || !active || paused) return;
        controller = undefined;
        timer = setTimer(tick, pollDelay(failures, baseMs, maxMs));
      });
  };

  return {
    start: () => {
      active = true;
      paused = false;
      tick();
    },
    pause: () => {
      paused = true;
      turn += 1;
      clear();
    },
    resume: () => {
      if (!active) return;
      paused = false;
      tick();
    },
    now: () => {
      if (!active || paused) return;
      tick();
    },
    stop: () => {
      active = false;
      turn += 1;
      clear();
    },
    failures: () => failures,
  };
}

/**
 * Polls while the screen is mounted, `enabled` and the app is in front.
 * `run` may change between renders; the poller always calls the latest.
 * Changing `resetKey` (another event) starts over.
 */
export function useLivePoll(
  run: (signal: AbortSignal) => Promise<void>,
  options: {
    readonly enabled?: boolean;
    readonly baseMs?: number;
    readonly resetKey?: string;
  } = {},
): { readonly refresh: () => void } {
  const { enabled = true, baseMs, resetKey } = options;
  const latest = useRef(run);
  latest.current = run;
  const poller = useRef<Poller | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const created = createPoller({
      run: (signal) => latest.current(signal),
      ...(baseMs ? { baseMs } : {}),
    });
    poller.current = created;
    created.start();
    if (AppState.currentState !== "active") created.pause();
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") created.resume();
      else created.pause();
    });
    return () => {
      subscription.remove();
      created.stop();
      poller.current = null;
    };
  }, [enabled, baseMs, resetKey]);
  return useMemo(() => ({ refresh: () => poller.current?.now() }), []);
}
