"use client";

import { useEffect, useRef, useState } from "react";

interface StepLoopOptions {
  /** How long each step is held, in ms: one number, or one per step. */
  readonly hold?: number | readonly number[];
  /**
   * The step shown at rest: what the server renders and what a visitor
   * without script or with reduced motion keeps. Default: the last step.
   */
  readonly rest?: number;
  /** How much of the concept must be on screen before it runs. */
  readonly threshold?: number;
}

/**
 * A concept that plays as a short loop of steps while it is on screen
 * (a score that ticks, a list that fills). Content first: the server renders
 * the `rest` step in full. The loop starts from step 0 the first time the
 * concept is seen, pauses off screen and in a hidden tab, and never runs
 * under reduced motion. The motion itself is CSS keyed on the step, and only
 * applies once the loop has started (`data-run` on the element), so nothing
 * moves when the page first paints.
 */
export function useStepLoop<T extends Element>(
  steps: number,
  { hold = 1800, rest = steps - 1, threshold = 0.4 }: StepLoopOptions = {},
) {
  const ref = useRef<T>(null);
  const [step, setStep] = useState(rest);
  // A number, or an array the caller declares once at module scope.
  const holds = useRef(hold);

  useEffect(() => {
    const element = ref.current;
    if (!element || steps < 2) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!("IntersectionObserver" in window)) return;

    let current = rest;
    let started = false;
    let visible = false;
    let timer: number | undefined;

    const holdFor = (index: number) => {
      const value = holds.current;
      return typeof value === "number" ? value : (value[index] ?? 1800);
    };
    const go = (next: number) => {
      current = next;
      setStep(next);
      timer = window.setTimeout(() => go((current + 1) % steps), holdFor(next));
    };
    const sync = () => {
      const run = visible && !document.hidden;
      if (run && timer === undefined) {
        if (started) go(current);
        else {
          started = true;
          element.setAttribute("data-run", "");
          go(0);
        }
      } else if (!run && timer !== undefined) {
        window.clearTimeout(timer);
        timer = undefined;
      }
    };
    const observer = new IntersectionObserver(
      (entries) => {
        visible = entries.some((entry) => entry.isIntersecting);
        sync();
      },
      { threshold },
    );
    observer.observe(element);
    document.addEventListener("visibilitychange", sync);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [rest, steps, threshold]);

  return { ref, step };
}
