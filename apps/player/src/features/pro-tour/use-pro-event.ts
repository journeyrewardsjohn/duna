/**
 * A pro event's data (M-TOUR): `public.proEvent`, read again while its
 * screen is the one showing (every 20 s while the event is in play, every
 * minute otherwise; `useLivePoll` stops in the background and waits longer
 * after each failure). What is on screen stays on screen when a read fails:
 * the screen says so with the time the answer was last good.
 *
 * Two clocks are kept apart: `asOf` is when Duna's API last answered this
 * phone; the event's own `lastSyncedAt` is when the tour's results last
 * reached Duna (`tourFreshness`).
 */
import { report } from "@duna/observability";
import { useLivePoll } from "@duna/ui/native";
import * as Network from "expo-network";
import { useContext, useEffect, useRef, useState } from "react";
import { usePlayerRuntime } from "../../../runtime";
import { RouteFocusContext } from "../../app/ShellContext";
import {
  PREVIEW_TOUR_DELAYED_SLUG,
  PREVIEW_TOUR_SLUG,
  previewTourEvent,
} from "./preview-pro-tour";
import type { TourEvent } from "./tour-model";

export type TourSync = "ready" | "updating" | "offline" | "failed";

export interface ProEventData {
  readonly phase: "loading" | "ready" | "failed" | "missing";
  readonly event?: TourEvent;
  readonly sync: TourSync;
  /** "10:32 AM": when the answer on screen was last good, while it is not. */
  readonly asOf?: string;
  readonly reference?: string;
  readonly preview: boolean;
  /** Moves every half minute, so "Updated 2 min ago" stays true. */
  readonly now: number;
  readonly refresh: () => void;
}

const LIVE_MS = 20_000;
const IDLE_MS = 60_000;

function isNotFound(reason: unknown): boolean {
  return (
    (reason as { data?: { code?: string } } | null)?.data?.code === "NOT_FOUND"
  );
}

async function isOffline(): Promise<boolean> {
  const state = await Network.getNetworkStateAsync().catch(() => undefined);
  return Boolean(
    state && (!state.isConnected || state.isInternetReachable === false),
  );
}

function clock(at: number): string {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(at));
}

/** The preview's own example events. */
export function isPreviewTourSlug(slug: string): boolean {
  return slug === PREVIEW_TOUR_SLUG || slug === PREVIEW_TOUR_DELAYED_SLUG;
}

interface Held {
  readonly event?: TourEvent;
  readonly goodAt?: number;
  readonly sync: TourSync;
  readonly failed: boolean;
  readonly missing: boolean;
  readonly reference?: string;
}

const START: Held = { sync: "updating", failed: false, missing: false };

export function useProEvent(slug: string): ProEventData {
  const runtime = usePlayerRuntime();
  const focused = useContext(RouteFocusContext);
  const reader = runtime.publicClient ?? runtime.client;
  const example = runtime.mode === "preview" && isPreviewTourSlug(slug);
  const [held, setHeld] = useState<Held>(START);
  const [now, setNow] = useState(() => Date.now());
  const shown = useRef(held);
  shown.current = held;

  useEffect(() => {
    shown.current = START;
    setHeld(START);
  }, [slug, example]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!example) return;
    const at = Date.now();
    setHeld({
      event: previewTourEvent(at, slug),
      goodAt: at,
      sync: "ready",
      failed: false,
      missing: false,
    });
  }, [example, slug]);

  const live = held.event?.live ?? false;
  const { refresh } = useLivePoll(
    async (signal) => {
      if (!reader || !slug) return;
      if (shown.current.event)
        setHeld((current) => ({ ...current, sync: "updating" }));
      try {
        const event = await reader.public.proEvent.query({ slug }, { signal });
        setHeld({
          event,
          goodAt: Date.now(),
          sync: "ready",
          failed: false,
          missing: false,
        });
      } catch (reason) {
        if (signal.aborted) return;
        if (isNotFound(reason)) {
          setHeld({ sync: "ready", failed: false, missing: true });
          return;
        }
        const offline = await isOffline();
        const reference = offline
          ? undefined
          : report(reason, { event: "player.tour.event.load_failed" });
        setHeld((current) => ({
          ...current,
          sync: offline ? "offline" : "failed",
          failed: !current.event,
          ...(reference ? { reference } : {}),
        }));
        throw reason;
      }
    },
    {
      enabled: !example && focused && Boolean(reader && slug),
      baseMs: live ? LIVE_MS : IDLE_MS,
      resetKey: slug,
    },
  );

  const noReader = !example && !reader;
  return {
    phase: held.missing
      ? "missing"
      : held.event
        ? "ready"
        : held.failed || noReader
          ? "failed"
          : "loading",
    ...(held.event ? { event: held.event } : {}),
    sync: held.event ? held.sync : "ready",
    ...(held.event &&
    held.goodAt &&
    (held.sync === "offline" || held.sync === "failed")
      ? { asOf: clock(held.goodAt) }
      : {}),
    ...(held.reference ? { reference: held.reference } : {}),
    preview: example,
    now,
    refresh,
  };
}
