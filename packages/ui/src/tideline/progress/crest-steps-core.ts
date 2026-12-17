/**
 * What `CrestSteps` draws and says, shared by web and native. Pure.
 */

export type CrestStepState = "done" | "current" | "upcoming";

export interface CrestStepsModel {
  /** Steps shown: one to three. */
  readonly count: number;
  /** Steps complete. */
  readonly done: number;
  /** Each crest, inner (first step) first. */
  readonly states: readonly CrestStepState[];
  /** The step in progress, or the last when all are done. */
  readonly name: string | null;
  /** "Step 2 of 3: Your game", or "All 3 steps done". */
  readonly spoken: string;
}

export function crestStepsModel(
  steps: readonly string[],
  current: number,
): CrestStepsModel {
  const names = steps.slice(0, 3);
  const count = Math.max(1, names.length);
  const at = Math.max(0, Math.min(count, Math.round(current)));
  const states = Array.from({ length: count }, (_, index) =>
    index < at ? "done" : index === at ? "current" : "upcoming",
  ) as CrestStepState[];
  const finished = at >= count;
  const name = (finished ? names[count - 1] : names[at]) ?? null;
  return {
    count,
    done: at,
    states,
    name,
    spoken: finished
      ? `All ${count} steps done`
      : `Step ${at + 1} of ${count}${name ? `: ${name}` : ""}`,
  };
}
