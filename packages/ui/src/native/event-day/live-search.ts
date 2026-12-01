/**
 * Search built for typing ("Where is Mara?"): debounced, a newer query
 * abandons the older request, and the previous results stay on screen while
 * the next ones load. `createSearchRunner` is plain logic with its timers
 * injected (unit-tested); `useLiveSearch` holds one for a screen.
 */
import { useEffect, useMemo, useRef, useState } from "react";

export const SEARCH_DEBOUNCE_MS = 200;
export const SEARCH_MIN_LENGTH = 2;

export interface SearchView<T> {
  /** What the person has typed. */
  readonly query: string;
  /** The results on screen: the last good answer until a new one lands. */
  readonly results: readonly T[];
  /** The query those results answer. */
  readonly answered: string | null;
  /**
   * `short`: fewer than two letters. `loading`: asked, the earlier results
   * stay. `failed`: could not ask; the earlier results stay.
   */
  readonly status: "short" | "loading" | "ready" | "failed";
  readonly error?: unknown;
}

export interface SearchRunnerOptions<T> {
  readonly search: (
    query: string,
    signal: AbortSignal,
  ) => Promise<readonly T[]>;
  readonly onChange: (view: SearchView<T>) => void;
  readonly debounceMs?: number;
  readonly minLength?: number;
  readonly setTimer?: (fn: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
}

export interface SearchRunner {
  readonly set: (query: string) => void;
  /** Asks again for the current query (Try again). */
  readonly retry: () => void;
  readonly dispose: () => void;
}

export function createSearchRunner<T>({
  search,
  onChange,
  debounceMs = SEARCH_DEBOUNCE_MS,
  minLength = SEARCH_MIN_LENGTH,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (handle) =>
    clearTimeout(handle as ReturnType<typeof setTimeout>),
}: SearchRunnerOptions<T>): SearchRunner {
  let view: SearchView<T> = {
    query: "",
    results: [],
    answered: null,
    status: "short",
  };
  let timer: unknown;
  let controller: AbortController | undefined;
  let disposed = false;
  let turn = 0;

  const emit = (next: SearchView<T>) => {
    view = next;
    if (!disposed) onChange(next);
  };
  const cancel = () => {
    if (timer !== undefined) clearTimer(timer);
    timer = undefined;
    controller?.abort();
    controller = undefined;
    turn += 1;
  };
  const ask = (query: string) => {
    const mine = turn;
    const current = new AbortController();
    controller = current;
    search(query, current.signal).then(
      (results) => {
        if (mine !== turn || disposed) return;
        emit({ query: view.query, results, answered: query, status: "ready" });
      },
      (error: unknown) => {
        if (mine !== turn || disposed || current.signal.aborted) return;
        emit({ ...view, status: "failed", error });
      },
    );
  };
  const schedule = (query: string, wait: number) => {
    cancel();
    const trimmed = query.trim();
    if (trimmed.length < minLength) {
      emit({ query, results: [], answered: null, status: "short" });
      return;
    }
    emit({
      query,
      results: view.results,
      answered: view.answered,
      status: "loading",
    });
    timer = setTimer(() => {
      timer = undefined;
      ask(trimmed);
    }, wait);
  };

  return {
    set: (query) => {
      if (query === view.query) return;
      schedule(query, debounceMs);
    },
    retry: () => schedule(view.query, 0),
    dispose: () => {
      cancel();
      disposed = true;
    },
  };
}

/** One search for a screen. `search` may change between renders. */
export function useLiveSearch<T>(
  search: (query: string, signal: AbortSignal) => Promise<readonly T[]>,
): SearchView<T> & {
  readonly setQuery: (query: string) => void;
  readonly retry: () => void;
} {
  const [view, setView] = useState<SearchView<T>>({
    query: "",
    results: [],
    answered: null,
    status: "short",
  });
  const [typed, setTyped] = useState("");
  const latest = useRef(search);
  latest.current = search;
  const runner = useRef<SearchRunner | null>(null);
  useEffect(() => {
    const created = createSearchRunner<T>({
      search: (query, signal) => latest.current(query, signal),
      onChange: setView,
    });
    runner.current = created;
    return () => {
      created.dispose();
      runner.current = null;
    };
  }, []);
  return useMemo(
    () => ({
      ...view,
      query: typed,
      setQuery: (query: string) => {
        setTyped(query);
        runner.current?.set(query);
      },
      retry: () => runner.current?.retry(),
    }),
    [view, typed],
  );
}
