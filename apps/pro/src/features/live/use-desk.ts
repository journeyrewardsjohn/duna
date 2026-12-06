/**
 * The event-day desk for Pro: `operator.live.eventDesk`, kept fresh by
 * polling the event's version (one cheap query; the desk is read again only
 * when something changed, and now and then for call counts). Polling stops
 * in the background and backs off on errors (`useLivePoll`). The last desk
 * is kept on the phone, so the courts show without signal with their time.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useLivePoll } from "@duna/ui/native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useProRuntime } from "../../../runtime";
import { peekDevParam } from "../dev/dev-params";
import { classifyFailure, type Failure } from "../session/failure";
import { clock } from "./desk-model";
import {
  previewDesk,
  previewPublishedDesk,
  type PreviewRole,
} from "./preview-desk";
import type { LiveDesk } from "./types";

export type DeskSync = "ready" | "updating" | "offline" | "failed";

export interface DeskData {
  readonly phase: "loading" | "ready" | "failed";
  readonly desk?: LiveDesk;
  readonly sync: DeskSync;
  /** "10:32 AM": when the desk on screen was last good, while it is not live. */
  readonly asOf?: string;
  readonly failure?: Failure;
  readonly preview: boolean;
  readonly refresh: () => void;
  /** Preview builds: record a change so the example desk reflects it. */
  readonly applyPreview: (change: string) => void;
}

const DESK_EVERY = 6;
const cacheKey = (sessionId: string) => `duna-pro.live.desk.v1:${sessionId}`;
/** The desk last seen per event, so returning from the score sheet is instant. */
const memory = new Map<string, { desk: LiveDesk; at: string }>();

interface Held {
  readonly desk?: LiveDesk;
  readonly goodAt?: string;
  readonly sync: DeskSync;
  readonly failure?: Failure;
}

export function useDesk(sessionId: string | undefined): DeskData {
  const runtime = useProRuntime();
  const preview = runtime.mode === "preview";
  const client = runtime.client;
  const [held, setHeld] = useState<Held>(() => {
    const seen = sessionId ? memory.get(sessionId) : undefined;
    return seen
      ? { desk: seen.desk, goodAt: seen.at, sync: "updating" }
      : { sync: "updating" };
  });
  const [applied, setApplied] = useState<ReadonlySet<string>>(new Set());
  const shown = useRef(held);
  shown.current = held;
  const polls = useRef(0);

  // Preview builds: the example desk in the state the link asks for.
  useEffect(() => {
    if (!preview) return;
    const step = peekDevParam("step");
    if (step === "loading") return;
    if (step === "failed") {
      setHeld({
        sync: "failed",
        failure: { kind: "error", reference: "err_preview" },
      });
      return;
    }
    const role: PreviewRole =
      peekDevParam("role") === "scorer" ? "scorer" : "director";
    const live = previewDesk(role, Date.now(), applied);
    // "published": the schedule is out and the event is not live yet.
    const desk =
      step === "published" ? previewPublishedDesk(live, Date.now()) : live;
    setHeld(
      step === "offline"
        ? {
            desk,
            sync: "offline",
            goodAt: new Date(Date.now() - 6 * 60_000).toISOString(),
          }
        : { desk, sync: "ready", goodAt: new Date().toISOString() },
    );
  }, [preview, applied]);

  // The saved desk shows first, marked with its time.
  useEffect(() => {
    if (preview || !sessionId) return;
    polls.current = 0;
    const seen = memory.get(sessionId);
    setHeld(
      seen
        ? { desk: seen.desk, goodAt: seen.at, sync: "updating" }
        : { sync: "updating" },
    );
    if (seen) return;
    let active = true;
    void AsyncStorage.getItem(cacheKey(sessionId))
      .then((raw) => {
        if (!active || !raw || shown.current.desk) return;
        const saved = JSON.parse(raw) as { desk?: LiveDesk; at?: string };
        if (saved.desk && saved.at && saved.desk.event.id === sessionId)
          setHeld({ desk: saved.desk, goodAt: saved.at, sync: "updating" });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [preview, sessionId]);

  const poll = useCallback(
    async (signal: AbortSignal) => {
      if (!client || !sessionId) return;
      const current = shown.current.desk;
      try {
        let changed = !current || polls.current % DESK_EVERY === 0;
        if (current && !changed) {
          const answer = await client.public.live.snapshot.query(
            { slug: current.event.slug, version: current.version },
            { signal },
          );
          changed = answer.changed || answer.version !== current.version;
        }
        polls.current += 1;
        if (!changed) {
          if (shown.current.sync !== "ready")
            setHeld((value) => ({
              ...value,
              sync: "ready",
              goodAt: new Date().toISOString(),
              failure: undefined,
            }));
          return;
        }
        const desk = await client.operator.live.eventDesk.query(
          { sessionId },
          { signal },
        );
        if (signal.aborted) return;
        const at = new Date().toISOString();
        memory.set(sessionId, { desk, at });
        setHeld({ desk, goodAt: at, sync: "ready" });
        void AsyncStorage.setItem(
          cacheKey(sessionId),
          JSON.stringify({ desk, at }),
        ).catch(() => undefined);
      } catch (error) {
        if (signal.aborted) return;
        const failure = classifyFailure(error, "pro.live.desk.load-failed");
        setHeld((value) => ({
          ...value,
          sync: failure.kind === "offline" ? "offline" : "failed",
          failure,
        }));
        throw error;
      }
    },
    [client, sessionId],
  );

  const { refresh } = useLivePoll(poll, {
    enabled: !preview && Boolean(client && sessionId),
    resetKey: sessionId ?? "",
  });

  return useMemo(() => {
    const desk = held.desk;
    const stale = held.sync === "offline" || held.sync === "failed";
    return {
      phase: desk
        ? "ready"
        : held.sync === "failed" || held.sync === "offline"
          ? "failed"
          : "loading",
      ...(desk ? { desk } : {}),
      sync: held.sync,
      ...(desk && stale && held.goodAt
        ? { asOf: clock(held.goodAt, desk.event.timezone) }
        : {}),
      ...(held.failure ? { failure: held.failure } : {}),
      preview,
      refresh: () => {
        polls.current = 0;
        setHeld((value) => ({ ...value, sync: "updating" }));
        refresh();
      },
      applyPreview: (change: string) =>
        setApplied((value) => new Set([...value, change])),
    };
  }, [held, preview, refresh]);
}
