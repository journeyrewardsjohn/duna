"use client";

import type { KeyboardEvent } from "react";
import { cx } from "../base/cx";
import { Icon } from "../base/icons";
import {
  stepScore,
  type SyncNoteOptions,
  type SyncState,
} from "./event-day-core";
import { NumberRoll } from "./number-roll";
import { SyncStatus } from "./status-chip";

export interface ScoreStepperProps extends SyncNoteOptions {
  /** The team this score belongs to. Names the group and both buttons. */
  team: string;
  value: number;
  /** Called with the next score and the step (+1 or -1). */
  onChange: (next: number, delta: 1 | -1) => void;
  min?: number;
  max?: number;
  disabled?: boolean;
  /** `lg` is for a phone in the sun: bigger numerals and targets. */
  size?: "md" | "lg";
  /** How the last entry is doing: saved, waiting offline, failed. */
  state?: SyncState;
  className?: string;
}

/**
 * Scores one team: remove a point, the score, add a point. Both buttons
 * are at least 44 px and say whose point they change; the score rolls and
 * is announced. With focus inside, the up and down arrow keys step too.
 * Entries made offline say "Offline" in words and keep their value.
 */
export function ScoreStepper({
  team,
  value,
  onChange,
  min = 0,
  max = Number.POSITIVE_INFINITY,
  disabled = false,
  size = "md",
  state = "ready",
  className,
  ...note
}: ScoreStepperProps) {
  const step = (delta: 1 | -1) => {
    const next = stepScore(value, delta, { min, max });
    if (next !== value && !disabled) onChange(next, delta);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      step(1);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      step(-1);
    }
  };
  return (
    <div
      aria-label={`${team} score`}
      className={cx(
        "td-scorestep",
        size === "lg" && "td-scorestep--lg",
        className,
      )}
      onKeyDown={onKeyDown}
      role="group"
    >
      <span className="td-scorestep__team">{team}</span>
      <span className="td-scorestep__controls">
        <button
          aria-label={`Remove a point from ${team}`}
          className="td-scorestep__btn"
          disabled={disabled || value <= min}
          onClick={() => step(-1)}
          type="button"
        >
          <Icon name="minus" />
        </button>
        <NumberRoll
          announce
          className="td-scorestep__value"
          label={team}
          value={value}
        />
        <button
          aria-label={`Add a point for ${team}`}
          className="td-scorestep__btn td-scorestep__btn--add"
          disabled={disabled || value >= max}
          onClick={() => step(1)}
          type="button"
        >
          <Icon name="plus" />
        </button>
      </span>
      <SyncStatus
        className="td-scorestep__note"
        state={state === "updating" ? "ready" : state}
        {...note}
      />
    </div>
  );
}
