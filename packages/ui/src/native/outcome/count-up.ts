import { useEffect, useState } from "react";
import {
  COUNT_UP_MS,
  countUpValue,
} from "../../tideline/outcome/celebration-core";
import { useReducedMotion } from "../motion/reduced-motion";

export interface CountUpOptions {
  /** Waits this long before counting (a moment's beat), ms. */
  readonly delay?: number;
  /** Where the count starts; default about 40 below, never below 1. */
  readonly from?: number;
  /** How long the count takes, ms. Default `COUNT_UP_MS`. */
  readonly duration?: number;
  /** Shows the final number at once (still frames, or not playing yet). */
  readonly still?: boolean;
}

/**
 * A celebration's number counting up once (`docs/design/celebrations.md`;
 * the web twin is `useCountUp` in `@duna/ui/tideline`): a playing history's
 * events and matches. Reduced motion shows the final number. Put the final
 * value in the accessibility label; this is what the eye sees.
 */
export function useCountUp(
  target: number,
  {
    delay = 0,
    from,
    duration = COUNT_UP_MS,
    still = false,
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
    }, delay);
    return () => {
      clearTimeout(start);
      cancelAnimationFrame(frame);
    };
  }, [target, reduced, delay, duration, from]);
  return value;
}
