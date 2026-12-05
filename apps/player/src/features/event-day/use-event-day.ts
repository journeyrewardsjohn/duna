/**
 * The event day's data: the saved answer first (so it shows without
 * signal), then the live one, polled by version. Polling stops in the
 * background and backs off on errors (`useLivePoll`). A person who is not
 * entered still gets the event (courts, pools, bracket) without "my" answer.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { report } from "@duna/observability";
import { useLivePoll } from "@duna/ui/native";
import * as Network from "expo-network";
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePlayerRuntime } from "../../../runtime";
import { RouteFocusContext } from "../../app/ShellContext";
import { loadDayCache, saveDayCache, showingAsOf } from "./day-cache";
import { detectCourtChange, type CourtChange } from "./day-model";
import {
  previewLiveDay,
  withoutCourts,
  type PreviewScenario,
} from "./preview-event-day";
import type { EventSnapshot, PlayerEventDay } from "./types";

export type DaySync = "ready" | "updating" | "offline" | "failed";

export interface EventDayData {
  readonly phase: "loading" | "ready" | "failed";
  readonly day?: PlayerEventDay;
  readonly snapshot?: EventSnapshot;
  readonly sync: DaySync;
  /** "10:32 AM": when the answer on screen was last good, while it is not live. */
  readonly asOf?: string;
  readonly reference?: string;
  readonly courtChange: CourtChange | null;
  readonly preview: boolean;
  readonly refresh: () => void;
  readonly dismissCourtChange: () => void;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Ask for "my day" again at least this often, whatever the version says. */
const DAY_EVERY = 6;

/** The API refused "my day": not entered, or not this junior's guardian. */
export function isRefusal(reason: unknown): boolean {
  const code = (reason as { data?: { code?: string } } | null)?.data?.code;
  return (
    code === "FORBIDDEN" ||
    code === "NOT_FOUND" ||
    code === "UNAUTHORIZED" ||
    code === "BAD_REQUEST"
  );
}

async function isOffline(): Promise<boolean> {
  const state = await Network.getNetworkStateAsync().catch(() => undefined);
  return Boolean(
    state && (!state.isConnected || state.isInternetReachable === false),
  );
}

interface Held {
  readonly day?: PlayerEventDay;
  readonly snapshot?: EventSnapshot;
  readonly sync: DaySync;
  /** When the answer held was last good (ISO). */
  readonly goodAt?: string;
  /** Read from the phone, not yet confirmed by the API. */
  readonly saved?: boolean;
  readonly reference?: string;
  readonly failed: boolean;
}

function asOfText(held: Held): string | undefined {
  if (!held.goodAt || (!held.day && !held.snapshot)) return undefined;
  if (held.sync === "ready") return undefined;
  if (held.sync === "updating" && !held.saved) return undefined;
  return showingAsOf({
    v: 1,
    savedAt: held.goodAt,
    ...(held.day ? { day: held.day } : {}),
    ...(held.snapshot ? { snapshot: held.snapshot } : {}),
  });
}

export function useEventDay(input: {
  /** The event's link name or its id. */
  readonly target: string;
  /** A junior the caller is a verified guardian of. */
  readonly personId?: string;
  /** Preview builds: which state to show. */
  readonly step?: string;
}): EventDayData {
  const { target, personId, step } = input;
  const runtime = usePlayerRuntime();
  const preview = runtime.mode === "preview";
  const focused = useContext(RouteFocusContext);
  const [held, setHeld] = useState<Held>({ sync: "updating", failed: false });
  const [courtChange, setCourtChange] = useState<CourtChange | null>(null);
  const shown = useRef<Held>(held);
  shown.current = held;
  const watching = useRef(false);
  const polls = useRef(0);

  const take = useCallback((next: Held) => {
    const change = detectCourtChange(
      shown.current.day?.next,
      next.day?.next,
      Date.now(),
    );
    if (change) setCourtChange(change);
    shown.current = next;
    setHeld(next);
  }, []);

  // Another event or person: start from nothing.
  useEffect(() => {
    watching.current = false;
    polls.current = 0;
    shown.current = { sync: "updating", failed: false };
    setHeld(shown.current);
    setCourtChange(null);
  }, [target, personId, preview, step]);

  // Preview builds: the example day in the state the link asks for.
  useEffect(() => {
    if (!preview) return;
    if (step === "loading") return;
    if (step === "failed") {
      take({ sync: "failed", failed: true, reference: "err_preview" });
      return;
    }
    const scenario: PreviewScenario =
      step === "changed" ||
      step === "called" ||
      step === "bracket" ||
      step === "guardian" ||
      step === "pending" ||
      step === "finished" ||
      step === "confirmed" ||
      step === "published" ||
      step === "delayed" ||
      step === "states"
        ? step
        : "normal";
    const first = previewLiveDay(scenario, Date.now());
    if (step === "watching") {
      take({ snapshot: first.snapshot, sync: "ready", failed: false });
      return;
    }
    if (step === "courts-hidden") {
      // A reader the club does not show courts to: the event without them.
      take({
        snapshot: withoutCourts(first.snapshot),
        sync: "ready",
        failed: false,
      });
      return;
    }
    if (step === "offline") {
      const savedAt = new Date(Date.now() - 8 * 60_000).toISOString();
      take({ ...first, sync: "offline", failed: false, goodAt: savedAt });
      return;
    }
    take({ ...first, sync: "ready", failed: false });
    if (scenario !== "changed") return;
    const timer = setTimeout(
      () =>
        take({
          ...previewLiveDay("changed", Date.now(), true),
          sync: "ready",
          failed: false,
        }),
      2_500,
    );
    return () => clearTimeout(timer);
  }, [preview, step, take, target]);

  // The saved answer shows first, marked with its time.
  useEffect(() => {
    if (preview) return;
    let active = true;
    void loadDayCache(AsyncStorage, target, personId, Date.now()).then(
      (saved) => {
        if (!active || !saved || shown.current.day || shown.current.snapshot)
          return;
        take({
          ...(saved.day ? { day: saved.day } : {}),
          ...(saved.snapshot ? { snapshot: saved.snapshot } : {}),
          sync: "updating",
          goodAt: saved.savedAt,
          saved: true,
          failed: false,
        });
      },
    );
    return () => {
      active = false;
    };
  }, [preview, target, personId, take]);

  const poll = useCallback(
    async (signal: AbortSignal) => {
      const reader = runtime.publicClient ?? runtime.client;
      const client = runtime.client;
      if (!reader) return;
      const current = shown.current;
      try {
        let day = current.day;
        let snapshot = current.snapshot;
        let sessionId =
          day?.event.id ??
          snapshot?.event.id ??
          (UUID.test(target) ? target : undefined);
        let slug =
          day?.event.slug ??
          snapshot?.event.slug ??
          (UUID.test(target) ? undefined : target);
        let changed = polls.current === 0;
        const askDay = async () => {
          if (!client || !sessionId || watching.current) return;
          try {
            day = await client.player.live.eventDay.query(
              { sessionId, ...(personId ? { personId } : {}) },
              { signal },
            );
            slug = day.event.slug;
          } catch (reason) {
            if (!isRefusal(reason)) throw reason;
            watching.current = true;
            day = undefined;
          }
        };
        // An id without a link name: "my day" names the event.
        if (!slug) await askDay();
        if (slug) {
          const answer = await reader.public.live.snapshot.query(
            {
              slug,
              ...(snapshot && polls.current > 0
                ? { version: snapshot.version }
                : {}),
            },
            { signal },
          );
          if (answer.changed) {
            snapshot = answer;
            sessionId = answer.event.id;
            changed = true;
          }
        }
        if (changed || polls.current % DAY_EVERY === 0) await askDay();
        polls.current += 1;
        if (signal.aborted) return;
        if (!day && !snapshot) throw new Error("This event was not found.");
        take({
          ...(day ? { day } : {}),
          ...(snapshot ? { snapshot } : {}),
          sync: "ready",
          goodAt: new Date().toISOString(),
          failed: false,
        });
        void saveDayCache(AsyncStorage, {
          ...(day ? { day } : {}),
          ...(snapshot ? { snapshot } : {}),
          ...(personId ? { personId } : {}),
          now: new Date(),
        });
      } catch (reason) {
        if (signal.aborted) return;
        const offline = await isOffline();
        const before = shown.current;
        const has = Boolean(before.day ?? before.snapshot);
        take({
          ...before,
          sync: offline ? "offline" : "failed",
          failed: !has,
          ...(offline
            ? {}
            : {
                reference: report(reason, {
                  event: "player.live.event-day.load-failed",
                }),
              }),
        });
        throw reason;
      }
    },
    [personId, runtime.client, runtime.publicClient, take, target],
  );

  const { refresh } = useLivePoll(poll, {
    // Covered by a pushed screen, the day keeps what it shows and is read
    // again (at once) when the person comes back to it.
    enabled:
      !preview && focused && Boolean(runtime.publicClient ?? runtime.client),
    resetKey: `${target}:${personId ?? "me"}`,
  });

  return useMemo(() => {
    const has = Boolean(held.day ?? held.snapshot);
    return {
      phase: has ? "ready" : held.failed ? "failed" : "loading",
      ...(held.day ? { day: held.day } : {}),
      ...(held.snapshot ? { snapshot: held.snapshot } : {}),
      sync: held.sync,
      ...(asOfText(held) ? { asOf: asOfText(held)! } : {}),
      ...(held.reference ? { reference: held.reference } : {}),
      courtChange,
      preview,
      refresh: () => {
        if (has) setHeld((value) => ({ ...value, sync: "updating" }));
        else setHeld({ sync: "updating", failed: false });
        refresh();
      },
      dismissCourtChange: () => setCourtChange(null),
    };
  }, [held, courtChange, preview, refresh]);
}
