/**
 * CrestSteps (Brand Book 2.0, section 8): a short flow's progress drawn as
 * the Crest. One crest per step, filling from the net outward: a completed
 * step's crest is inked, the step in progress is Dune (the warm signal),
 * the rest are a ghost. A crest Rises out of the line the moment its step
 * completes. Three steps at most: group a longer flow into three phases.
 *
 * A progressbar for assistive technology ("Step 2 of 3: Your game"). Plain
 * markup, no client JavaScript. The native twin is
 * `packages/ui/src/native/progress/CrestSteps.tsx`; both read
 * `crestStepsModel`.
 */
import { CRESTS, MARK_VIEWBOX, NET } from "../../brand/geometry";
import { cx } from "../base/cx";
import { crestStepsModel } from "./crest-steps-core";

export interface CrestStepsProps {
  /** The phases, in order: one to three short names. */
  steps: readonly string[];
  /** The index of the step in progress; `steps.length` when all are done. */
  current: number;
  /** Names the flow for assistive technology, like "Duna Rating setup". */
  label: string;
  /** Mark height: 20 beside text (default), 24 at most. */
  size?: 16 | 20 | 24;
  /** Shows the current step's name beside the mark. Default on. */
  showStep?: boolean;
  /** `surface` on a dark Tideline 5 Surface or band. */
  tone?: "ground" | "surface";
  className?: string;
}

export function CrestSteps({
  steps,
  current,
  label,
  size = 20,
  showStep = true,
  tone = "ground",
  className,
}: CrestStepsProps) {
  const model = crestStepsModel(steps, current);
  // CRESTS lists outer to inner; steps fill from the net (inner) outward.
  const inner = [...CRESTS].reverse().slice(0, model.count);
  const width =
    Math.round(((size * MARK_VIEWBOX.width) / MARK_VIEWBOX.height) * 100) / 100;
  return (
    <div
      aria-label={label}
      aria-valuemax={model.count}
      aria-valuemin={0}
      aria-valuenow={model.done}
      aria-valuetext={model.spoken}
      className={cx("td-creststeps", `td-creststeps--${tone}`, className)}
      role="progressbar"
    >
      <svg
        aria-hidden="true"
        className="td-creststeps__mark"
        focusable="false"
        height={size}
        viewBox={`${MARK_VIEWBOX.x} ${MARK_VIEWBOX.y} ${MARK_VIEWBOX.width} ${MARK_VIEWBOX.height}`}
        width={width}
      >
        <rect
          className="td-creststeps__net"
          height={NET.height}
          width={NET.width}
          x={NET.x}
          y={NET.y}
        />
        {inner.map((d, index) => (
          <path
            className="td-creststeps__crest"
            d={d}
            data-state={model.states[index]}
            key={d}
          />
        ))}
      </svg>
      {showStep && model.name ? (
        <span aria-hidden="true" className="td-creststeps__name">
          {model.name}
        </span>
      ) : null}
    </div>
  );
}
