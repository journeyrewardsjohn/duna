"use client";

import { useOnline } from "@duna/ui/tideline";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { setTeamFollowAction } from "./follow-actions";
import { pinsSnapshot, subscribePins, toggleDevicePin } from "./follow-store";
import { clock, type LiveSnapshot } from "./live-model";
import {
  browserPollEnvironment,
  createPoller,
  fetchPoll,
  POLL_INTERVAL_MS,
  type PollState,
  type Poller,
} from "./poller";

const NO_PINS: readonly string[] = [];

/** How the page's data stands, in the six states' words. */
export interface LiveSync {
  readonly state: "ready" | "updating" | "offline" | "failed";
  /** "10:32 AM": when what is on screen was last current. */
  readonly asOf: string;
  readonly reference?: string;
  readonly retry: () => void;
}

/**
 * Polls one address by version and hands back what changed. One request at a
 * time, none while the tab is hidden, a longer wait after each failure
 * (`poller.ts`). The page keeps what it has throughout.
 */
export function useLivePoll<T>(input: {
  /** The address without its version. */
  readonly url: string;
  readonly version: string;
  readonly timeZone: string;
  readonly intervalMs?: number;
  readonly onData: (data: T) => void;
}): LiveSync {
  const { url, version, timeZone, intervalMs = POLL_INTERVAL_MS } = input;
  const onData = useRef(input.onData);
  useEffect(() => {
    onData.current = input.onData;
  });
  const first = useRef(version);
  const poller = useRef<Poller | null>(null);
  const [poll, setPoll] = useState<PollState | null>(null);
  const online = useOnline();

  useEffect(() => {
    const instance = createPoller<T>({
      version: first.current,
      intervalMs,
      environment: browserPollEnvironment(),
      load: (held, signal) =>
        fetchPoll<T>(
          `${url}${url.includes("?") ? "&" : "?"}version=${encodeURIComponent(held)}`,
          signal,
        ),
      onData: (data) => onData.current(data),
      onState: setPoll,
    });
    poller.current = instance;
    instance.start();
    return () => {
      instance.stop();
      poller.current = null;
    };
  }, [url, intervalMs]);

  const retry = useCallback(() => poller.current?.refresh(), []);
  const state = !online ? "offline" : (poll?.status ?? "ready");
  return useMemo(
    () => ({
      state,
      asOf: poll ? clock(new Date(poll.asOf).toISOString(), timeZone) : "",
      ...(poll?.reference ? { reference: poll.reference } : {}),
      retry,
    }),
    [state, poll, timeZone, retry],
  );
}

export interface LiveFollow {
  readonly signedIn: boolean;
  /** The viewer's own teams and the teams they follow or pinned. */
  readonly followed: ReadonlySet<string>;
  readonly own: ReadonlySet<string>;
  readonly isFollowing: (teamId: string) => boolean;
  /** Follows on the server when signed in; pins on this device otherwise. */
  readonly toggle: (teamId: string) => Promise<void>;
  readonly pending: boolean;
  /** Why the last follow did not save, in words. */
  readonly error?: { readonly message: string; readonly reference?: string };
}

interface LiveContextValue {
  readonly slug: string;
  readonly snapshot: LiveSnapshot;
  readonly timeZone: string;
  readonly sync: LiveSync;
  readonly follow: LiveFollow;
}

const LiveContext = createContext<LiveContextValue | null>(null);

export function useLive(): LiveContextValue {
  const value = useContext(LiveContext);
  if (!value) throw new Error("useLive needs a LiveProvider above it");
  return value;
}

/** Teams followed: the server's list when signed in, this device's pins otherwise. */
export function useTeamFollow(input: {
  readonly slug: string;
  readonly sessionId: string;
  readonly signedIn: boolean;
  readonly ownTeamIds: readonly string[];
  readonly followedTeamIds: readonly string[];
}): LiveFollow {
  const { slug, sessionId, signedIn, ownTeamIds } = input;
  const [serverFollows, setServerFollows] = useState(input.followedTeamIds);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<LiveFollow["error"]>();
  const pins = useSyncExternalStore(
    subscribePins,
    () => (signedIn ? NO_PINS : pinsSnapshot(slug)),
    () => NO_PINS,
  );
  const follows = signedIn ? serverFollows : pins;
  const own = useMemo(() => new Set(ownTeamIds), [ownTeamIds]);
  const followed = useMemo(
    () => new Set([...ownTeamIds, ...follows]),
    [ownTeamIds, follows],
  );
  const toggle = useCallback(
    async (teamId: string) => {
      setError(undefined);
      if (!signedIn) {
        // On this device only: no request is made.
        toggleDevicePin(slug, teamId);
        return;
      }
      const follow = !serverFollows.includes(teamId);
      const before = serverFollows;
      setServerFollows(
        follow ? [...before, teamId] : before.filter((id) => id !== teamId),
      );
      setPending(true);
      try {
        const result = await setTeamFollowAction({ sessionId, teamId, follow });
        if (result.ok) setServerFollows(result.value);
        else {
          setServerFollows(before);
          setError({
            message: result.message,
            ...(result.reference ? { reference: result.reference } : {}),
          });
        }
      } catch {
        setServerFollows(before);
        setError({
          message: "That didn't save. Check your connection and try again.",
        });
      } finally {
        setPending(false);
      }
    },
    [signedIn, slug, sessionId, serverFollows],
  );
  return useMemo(
    () => ({
      signedIn,
      followed,
      own,
      isFollowing: (teamId: string) => follows.includes(teamId),
      toggle,
      pending,
      ...(error ? { error } : {}),
    }),
    [signedIn, followed, own, follows, toggle, pending, error],
  );
}

/**
 * Holds the event's snapshot for the page and keeps it current. The first
 * snapshot is the one the server rendered, so the page is complete before any
 * script runs; later ones replace it in place (digits roll, rows warm).
 */
export function LiveProvider({
  slug,
  initial,
  version,
  live,
  viewer,
  children,
}: {
  readonly slug: string;
  readonly initial: LiveSnapshot;
  readonly version: string;
  /** The event is in play: poll every 5 s. Otherwise every 30 s. */
  readonly live: boolean;
  readonly viewer: {
    readonly signedIn: boolean;
    readonly ownTeamIds: readonly string[];
    readonly followedTeamIds: readonly string[];
  };
  readonly children: ReactNode;
}) {
  const [snapshot, setSnapshot] = useState(initial);
  // A navigation inside the event hands down a newer server render.
  const [seen, setSeen] = useState(version);
  if (seen !== version) {
    setSeen(version);
    setSnapshot(initial);
  }
  const timeZone = snapshot.event.timezone;
  const sync = useLivePoll<LiveSnapshot>({
    url: `/api/live/${encodeURIComponent(slug)}/snapshot`,
    version,
    timeZone,
    intervalMs: live ? POLL_INTERVAL_MS : 30_000,
    onData: setSnapshot,
  });
  const follow = useTeamFollow({
    slug,
    sessionId: snapshot.event.id,
    signedIn: viewer.signedIn,
    ownTeamIds: viewer.ownTeamIds,
    followedTeamIds: viewer.followedTeamIds,
  });
  const value = useMemo(
    () => ({ slug, snapshot, timeZone, sync, follow }),
    [slug, snapshot, timeZone, sync, follow],
  );
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}
