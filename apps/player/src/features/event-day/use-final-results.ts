/**
 * An event's final placings and published prize money (M-LIVE-2):
 * `public.live.finalResults`, polled with its version (unchanged costs one
 * query), and `public.live.prizes`, read again when the results change.
 * Nothing is worked out on the phone: before confirmation the placings are
 * empty and the phase says why.
 */
import { report } from "@duna/observability";
import { useLivePoll } from "@duna/ui/native";
import { useContext, useEffect, useRef, useState } from "react";
import { usePlayerRuntime } from "../../../runtime";
import { RouteFocusContext } from "../../app/ShellContext";
import {
  previewFinalResults,
  previewPrizes,
  type PreviewScenario,
} from "./preview-event-day";
import type { EventPrizes, FinalResults } from "./types";

export interface FinalResultsData {
  readonly phase: "loading" | "ready" | "failed";
  readonly results?: FinalResults;
  readonly prizes?: EventPrizes;
  /** Fresh data is on its way; what is shown stays readable. */
  readonly updating: boolean;
  readonly offline: boolean;
  readonly reference?: string;
  readonly refresh: () => void;
}

const SLOW_MS = 15_000;

export function useFinalResults(input: {
  readonly slug: string;
  readonly enabled?: boolean;
  /** Preview builds: which state to show. */
  readonly step?: string;
}): FinalResultsData {
  const { slug, enabled = true, step } = input;
  const runtime = usePlayerRuntime();
  const preview = runtime.mode === "preview";
  const focused = useContext(RouteFocusContext);
  const reader = runtime.publicClient ?? runtime.client;
  const [held, setHeld] = useState<
    Omit<FinalResultsData, "refresh" | "updating">
  >({ phase: "loading", offline: false });
  const [updating, setUpdating] = useState(false);
  const version = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!preview || !enabled) return;
    if (step === "loading") return;
    if (step === "failed") {
      setHeld({ phase: "failed", offline: false, reference: "err_preview" });
      return;
    }
    const scenario: PreviewScenario =
      step === "finished" || step === "bracket" || step === "normal"
        ? step
        : "confirmed";
    setHeld({
      phase: "ready",
      offline: step === "offline",
      results: previewFinalResults(scenario),
      prizes: previewPrizes(scenario),
    });
  }, [enabled, preview, step]);

  const { refresh } = useLivePoll(
    async (signal) => {
      if (!reader || !slug) return;
      try {
        const answer = await reader.public.live.finalResults.query(
          { slug, ...(version.current ? { version: version.current } : {}) },
          { signal },
        );
        if (signal.aborted) return;
        if (!answer.changed) {
          setUpdating(false);
          setHeld((current) =>
            current.offline ? { ...current, offline: false } : current,
          );
          return;
        }
        // The prize tables are public numbers the club chose to publish;
        // an event without any answers with an empty list.
        const prizes = await reader.public.live.prizes
          .query({ slug }, { signal })
          .catch(() => undefined);
        if (signal.aborted) return;
        version.current = answer.version;
        setUpdating(false);
        setHeld((current) => ({
          phase: "ready",
          offline: false,
          results: answer,
          ...(prizes
            ? { prizes }
            : current.prizes
              ? { prizes: current.prizes }
              : {}),
        }));
      } catch (reason) {
        if (signal.aborted) return;
        setUpdating(false);
        const code = (reason as { data?: { code?: string } } | null)?.data
          ?.code;
        setHeld((current) =>
          current.results
            ? { ...current, offline: !code }
            : {
                phase: "failed",
                offline: !code,
                ...(code
                  ? {
                      reference: report(reason, {
                        event: "player.live.results.load_failed",
                      }),
                    }
                  : {}),
              },
        );
        throw reason;
      }
    },
    {
      enabled: !preview && enabled && focused && Boolean(reader && slug),
      baseMs: SLOW_MS,
      resetKey: slug,
    },
  );

  return {
    ...held,
    updating,
    refresh: () => {
      if (preview) return;
      setUpdating(true);
      if (!held.results) setHeld({ phase: "loading", offline: false });
      refresh();
    },
  };
}
