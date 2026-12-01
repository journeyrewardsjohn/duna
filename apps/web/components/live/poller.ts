/**
 * The live poll (SITE-LIVE), without React or the DOM so its rules can be
 * tested: one request at a time, none while the tab is hidden, a longer wait
 * after each failure, and the page keeps what it has when a request fails.
 */

export type PollAnswer<T> =
  | { readonly changed: false; readonly version: string }
  | { readonly changed: true; readonly version: string; readonly data: T };

export type PollStatus = "ready" | "updating" | "offline" | "failed";

export interface PollState {
  readonly status: PollStatus;
  /** When the data on screen was last confirmed current (epoch ms). */
  readonly asOf: number;
  /** Failures in a row. */
  readonly failures: number;
  /** A reference support can look up, when the server sent one. */
  readonly reference?: string;
}

/** A failure the server answered, as opposed to no answer at all. */
export class PollHttpError extends Error {
  constructor(
    readonly status: number,
    readonly reference?: string,
  ) {
    super(`Poll failed with ${status}`);
    this.name = "PollHttpError";
  }
}

export interface PollEnvironment {
  readonly isVisible: () => boolean;
  readonly isOnline: () => boolean;
  /** Calls back when the tab is shown or hidden, or the network returns. */
  readonly subscribe: (wake: () => void) => () => void;
  readonly setTimer: (run: () => void, ms: number) => unknown;
  readonly clearTimer: (handle: unknown) => void;
  readonly now: () => number;
}

export interface PollerOptions<T> {
  readonly version: string;
  readonly load: (
    version: string,
    signal: AbortSignal,
  ) => Promise<PollAnswer<T>>;
  readonly onData: (data: T, version: string) => void;
  readonly onState: (state: PollState) => void;
  readonly intervalMs?: number;
  readonly maxIntervalMs?: number;
  readonly environment: PollEnvironment;
}

export const POLL_INTERVAL_MS = 5_000;
export const POLL_MAX_INTERVAL_MS = 60_000;

/** The wait before the next request: doubled for each failure in a row. */
export function pollDelay(
  failures: number,
  intervalMs = POLL_INTERVAL_MS,
  maxIntervalMs = POLL_MAX_INTERVAL_MS,
): number {
  return Math.min(intervalMs * 2 ** Math.max(0, failures), maxIntervalMs);
}

export interface Poller {
  readonly start: () => void;
  readonly stop: () => void;
  /** Ask now ("Try again"). Ignored while a request is in flight. */
  readonly refresh: () => void;
  readonly getState: () => PollState;
}

export function createPoller<T>(options: PollerOptions<T>): Poller {
  const {
    environment: env,
    intervalMs = POLL_INTERVAL_MS,
    maxIntervalMs = POLL_MAX_INTERVAL_MS,
  } = options;
  let version = options.version;
  let state: PollState = { status: "ready", asOf: env.now(), failures: 0 };
  let timer: unknown;
  let inFlight: AbortController | undefined;
  let running = false;
  let unsubscribe: (() => void) | undefined;

  const set = (next: PollState) => {
    state = next;
    options.onState(state);
  };
  const clear = () => {
    if (timer !== undefined) env.clearTimer(timer);
    timer = undefined;
  };
  const schedule = () => {
    clear();
    if (!running || !env.isVisible()) return;
    timer = env.setTimer(
      () => void ask(false),
      pollDelay(state.failures, intervalMs, maxIntervalMs),
    );
  };

  async function ask(loud: boolean): Promise<void> {
    if (!running || inFlight || !env.isVisible()) return;
    clear();
    if (!env.isOnline()) {
      set({ ...state, status: "offline", failures: state.failures + 1 });
      schedule();
      return;
    }
    const controller = new AbortController();
    inFlight = controller;
    // A routine poll is silent; one that follows trouble, or a person
    // asking, says it is updating.
    if (loud || state.status !== "ready") set({ ...state, status: "updating" });
    try {
      const answer = await options.load(version, controller.signal);
      if (controller.signal.aborted) return;
      version = answer.version;
      if (answer.changed) options.onData(answer.data, answer.version);
      set({ status: "ready", asOf: env.now(), failures: 0 });
    } catch (error) {
      if (controller.signal.aborted) return;
      const failures = state.failures + 1;
      if (error instanceof PollHttpError) {
        set({
          status: "failed",
          asOf: state.asOf,
          failures,
          ...(error.reference ? { reference: error.reference } : {}),
        });
      } else {
        set({ status: "offline", asOf: state.asOf, failures });
      }
    } finally {
      if (inFlight === controller) inFlight = undefined;
      schedule();
    }
  }

  return {
    start() {
      if (running) return;
      running = true;
      unsubscribe = env.subscribe(() => {
        if (!env.isVisible()) {
          // Hidden: no timer, and the request in flight is dropped.
          clear();
          inFlight?.abort();
          inFlight = undefined;
          return;
        }
        void ask(true);
      });
      schedule();
    },
    stop() {
      running = false;
      clear();
      inFlight?.abort();
      inFlight = undefined;
      unsubscribe?.();
      unsubscribe = undefined;
    },
    refresh() {
      void ask(true);
    },
    getState: () => state,
  };
}

/** The browser as the poller's environment. */
export function browserPollEnvironment(): PollEnvironment {
  return {
    isVisible: () => document.visibilityState === "visible",
    isOnline: () => navigator.onLine !== false,
    subscribe(wake) {
      document.addEventListener("visibilitychange", wake);
      window.addEventListener("online", wake);
      return () => {
        document.removeEventListener("visibilitychange", wake);
        window.removeEventListener("online", wake);
      };
    },
    setTimer: (run, ms) => window.setTimeout(run, ms),
    clearTimer: (handle) => window.clearTimeout(handle as number),
    now: () => Date.now(),
  };
}

/** GET a poll address: the answer, or a `PollHttpError` with the reference. */
export async function fetchPoll<T>(
  url: string,
  signal: AbortSignal,
): Promise<PollAnswer<T>> {
  const response = await fetch(url, {
    signal,
    headers: { accept: "application/json" },
    cache: "no-store",
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => undefined)) as
      { reference?: string } | undefined;
    throw new PollHttpError(response.status, body?.reference);
  }
  return (await response.json()) as PollAnswer<T>;
}
