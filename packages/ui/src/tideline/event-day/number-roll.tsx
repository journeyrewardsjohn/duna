"use client";

import type { ComponentProps } from "react";
import { cx } from "../base/cx";
import { NumberChange } from "../motion/motion";
import { numberRollText, type NumberRollTextOptions } from "./event-day-core";

export interface NumberRollProps
  extends NumberRollTextOptions, Omit<ComponentProps<"span">, "children"> {
  value: number | string;
  /**
   * Tells screen readers each change, politely (a live score, a court
   * number that moved). Off for numbers the person changes themselves
   * elsewhere on the screen.
   */
  announce?: boolean;
}

/**
 * A number that changes in place: only the digits that changed roll up from
 * the baseline, in a fixed-width cell (Tideline's `NumberChange`). Screen
 * readers get the number with its words ("Court 7", "18 points"), not loose
 * digits. The first render is still, and under reduced motion it is a fade.
 */
export function NumberRoll({
  value,
  format,
  label,
  unit,
  announce = false,
  className,
  ...props
}: NumberRollProps) {
  return (
    <span className={cx("td-roll", className)} {...props}>
      <span
        aria-atomic="true"
        aria-live={announce ? "polite" : undefined}
        className="td-sr"
      >
        {numberRollText(value, { format, label, unit })}
      </span>
      <NumberChange aria-hidden="true" format={format} value={value} />
    </span>
  );
}
