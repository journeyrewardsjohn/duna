"use client";

import { useEffect, useState } from "react";
import { useReducedMotion } from "../interactions/kit-hooks";
import { COUNT_UP_MS, countUpValue } from "./celebration-core";

export interface CountUpOptions {
  /** Waits this long before counting (a moment's beat), ms. */
  delayMs?: number;
  /** Where the count starts; default about 40 below, never below 1. */
  from?: number;
  /** How long the count takes, ms. Default `COUNT_UP_MS`. */
  duration?: number;
  /** Shows the final number at once (still frames, or not playing yet). */
  still?: boolean;
  /** Change it to count again. */
  replayKey?: string | number;
}

/**
 * A celebration's number counting up once (`docs/design/celebrations.md`):
 * the membership number, a playing history's events and matches. Reduced
 * motion shows the final number. Put the final value in the accessible
 * text; this is what the eye sees.
 */
export function useCountUp(
  target: number,
  {
    delayMs = 0,
    from,
    duration = COUNT_UP_MS,
    still = false,
    replayKey,
  }: CountUpOptions = {},
): number {
  const reduced = useReducedMotion() || still;
  const [value, setValue] = useState(() =>
    reduced ? target : countUpValue(target, 0, { duration, from }),
  );
  useEffect(() => {
    if (reduced) {
      setValue(target);
      return;
    }
    setValue(countUpValue(target, 0, { duration, from }));
    let frame = 0;
    let begun = 0;
    const step = (now: number) => {
      if (!begun) begun = now;
      const elapsed = now - begun;
      setValue(countUpValue(target, elapsed, { duration, from }));
      if (elapsed < duration) frame = requestAnimationFrame(step);
    };
    const start = setTimeout(() => {
      frame = requestAnimationFrame(step);
    }, delayMs);
    return () => {
      clearTimeout(start);
      cancelAnimationFrame(frame);
    };
  }, [target, reduced, replayKey, delayMs, duration, from]);
  return value;
}
