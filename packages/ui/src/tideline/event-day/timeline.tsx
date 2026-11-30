import type { ComponentProps, ReactNode } from "react";
import { cx } from "../base/cx";
import { Icon } from "../base/icons";

export interface DayTimelineProps extends ComponentProps<"ol"> {
  /** Names the list: "Your day". */
  label: string;
}

/** A day in order. Holds `TimelineRow`s. */
export function DayTimeline({ label, className, ...props }: DayTimelineProps) {
  return (
    <ol
      aria-label={label}
      className={cx("td-timeline", className)}
      {...props}
    />
  );
}

export interface TimelineRowProps extends Omit<ComponentProps<"li">, "title"> {
  /** The time, already formatted: "10:40". */
  time: string;
  /** Who or what: "Haas / Brandt". */
  title: ReactNode;
  /** Where: "Court 7, Pool B". */
  detail?: ReactNode;
  /** A `StatusChip`: "Won 21, 17", "Up next". */
  status?: ReactNode;
  /** `done` is behind them, `now` is the one that matters, `upcoming` is later. */
  state?: "done" | "now" | "upcoming";
}

/**
 * One entry of a day: time, what, where and its state in words. The current
 * one is lifted on a quiet panel; finished ones step back.
 */
export function TimelineRow({
  time,
  title,
  detail,
  status,
  state = "upcoming",
  className,
  ...props
}: TimelineRowProps) {
  return (
    <li
      aria-current={state === "now" ? "step" : undefined}
      className={cx(
        "td-timeline__row",
        `td-timeline__row--${state}`,
        className,
      )}
      {...props}
    >
      <span className="td-timeline__time td-num">{time}</span>
      <span className="td-timeline__what">
        <span className="td-timeline__title">{title}</span>
        {detail ? <span className="td-timeline__detail">{detail}</span> : null}
      </span>
      {status ? <span className="td-timeline__status">{status}</span> : null}
      {state === "done" ? <span className="td-sr">Finished</span> : null}
    </li>
  );
}

export interface PathBranchesProps extends ComponentProps<"div"> {
  /** Names the set: "What happens next". */
  label: string;
}

/** The branches side by side (stacked on a phone). */
export function PathBranches({
  label,
  className,
  ...props
}: PathBranchesProps) {
  return (
    <div
      aria-label={label}
      className={cx("td-paths", className)}
      role="list"
      {...props}
    />
  );
}

export interface PathBranchProps extends Omit<
  ComponentProps<"div">,
  "children"
> {
  /** The condition: "If they win at 11:30". */
  condition: string;
  /** What it leads to: "Second in Pool B. Into the quarterfinal." */
  outcome: ReactNode;
  /** Where and when, once known: "Court 3, 2:30 PM". */
  detail?: ReactNode;
  /** What follows after that. Only what the format guarantees. */
  then?: ReactNode;
  /** Outlines the branch the viewer is hoping for. */
  lead?: boolean;
}

/**
 * One way the day can go: a condition, what it leads to, and what follows.
 * It states what the format guarantees and never predicts a result.
 */
export function PathBranch({
  condition,
  outcome,
  detail,
  then,
  lead = false,
  className,
  ...props
}: PathBranchProps) {
  return (
    <div
      className={cx("td-path", lead && "td-path--lead", className)}
      role="listitem"
      {...props}
    >
      <p className="td-path__if">{condition}</p>
      <p className="td-path__outcome">{outcome}</p>
      {detail ? <p className="td-path__detail">{detail}</p> : null}
      {then ? (
        <p className="td-path__then">
          <Icon name="chevron-right" size="inline" />
          <span>
            <span className="td-sr">Then: </span>
            {then}
          </span>
        </p>
      ) : null}
    </div>
  );
}
