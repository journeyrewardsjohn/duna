"use client";

import { type ReactNode, useId } from "react";
import { cx } from "../base/cx";
import { NumberChange } from "../motion/motion";
import { deltaWords, meterReading, sparklinePath } from "./data-core";

export interface SparklineProps {
  values: readonly number[];
  width?: number;
  height?: number;
  /** Shades under the line. */
  area?: boolean;
  /** Spoken summary, like "rising over 7 days". Hidden when absent. */
  label?: string;
  className?: string;
}

/**
 * A small trend line. The line draws in once when it first renders (the
 * Cross verb); under reduced motion it is simply there.
 */
export function Sparkline({
  values,
  width = 96,
  height = 32,
  area = true,
  label,
  className,
}: SparklineProps) {
  const gradient = useId();
  const { line, area: fill } = sparklinePath(values, width, height);
  return (
    <svg
      aria-hidden={label ? undefined : true}
      aria-label={label}
      className={cx("td-spark", className)}
      height={height}
      preserveAspectRatio="none"
      role={label ? "img" : undefined}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
    >
      {area ? (
        <>
          <defs>
            <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
              <stop className="td-spark__stop" offset="0" />
              <stop className="td-spark__stop td-spark__stop--end" offset="1" />
            </linearGradient>
          </defs>
          <path
            className="td-spark__area"
            d={fill}
            fill={`url(#${gradient})`}
          />
        </>
      ) : null}
      <path className="td-spark__line" d={line} pathLength={1} />
    </svg>
  );
}

export interface StatTileProps {
  label: ReactNode;
  /** A number, or a figure already in words ("$8,420", "146 / 168"). */
  value: number | string;
  /** Turns the value into text: money, percent. */
  format?: (value: number) => string;
  /** The same measure in the comparison period. Shows a change. */
  previous?: number;
  /** Shows the change as a percentage of `previous`. */
  percent?: boolean;
  /** "last week". */
  comparison?: string;
  /** For measures where down is good (refunds, no-shows). */
  downIsGood?: boolean;
  /** Recent values, oldest first, for the sparkline. */
  trend?: readonly number[];
  /** A capacity turns the tile into "23 of 30" with a meter. */
  capacity?: number;
  /**
   * A change already in words ("+18%") when there is no `previous` number,
   * with `changeGood` saying which way it reads.
   */
  change?: string;
  changeGood?: boolean;
  /** A short line under the value when there is no change to show. */
  note?: ReactNode;
  /** Opens the report behind the number. */
  href?: string;
  className?: string;
}

/**
 * A number at a glance: label, the value (Geist 600, tabular, rolling when
 * it changes), the change against last period in words, and an optional
 * sparkline or capacity meter. Colour never carries the meaning alone: the
 * change has a sign and words.
 */
export function StatTile({
  label,
  value,
  format,
  previous,
  percent = false,
  comparison = "last period",
  downIsGood = false,
  trend,
  capacity,
  change,
  changeGood,
  note,
  href,
  className,
}: StatTileProps) {
  const numeric = typeof value === "number";
  const delta =
    previous === undefined || !numeric
      ? null
      : deltaWords(value, previous, { percent, comparison });
  const good =
    delta && delta.direction !== "flat"
      ? (delta.direction === "up") !== downIsGood
      : delta
        ? null
        : (changeGood ?? null);
  const reading =
    capacity !== undefined && numeric ? meterReading(value, capacity) : null;
  const Tag = href ? "a" : "div";
  return (
    <Tag
      className={cx("td-stat", href && "td-stat--link", className)}
      href={href}
    >
      <span className="td-stat__label">{label}</span>
      <span className="td-stat__row">
        <span className="td-stat__value">
          <NumberChange
            format={
              format && numeric ? (v) => format(Number(v)) : undefined
            }
            value={value}
          />
        </span>
        {reading ? (
          <span className="td-stat__of">
            of {capacity?.toLocaleString("en-US")}
          </span>
        ) : null}
        {delta ? (
          <span
            className={cx(
              "td-stat__delta",
              good === true && "td-stat__delta--good",
              good === false && "td-stat__delta--bad",
            )}
          >
            <span aria-hidden="true">{delta.text}</span>
            <span className="td-sr">{delta.spoken}</span>
          </span>
        ) : change ? (
          <span
            className={cx(
              "td-stat__delta",
              good === true && "td-stat__delta--good",
              good === false && "td-stat__delta--bad",
            )}
          >
            {change}
          </span>
        ) : null}
      </span>
      {note ? <span className="td-stat__note">{note}</span> : null}
      {reading ? (
        <span aria-hidden="true" className="td-stat__meter">
          <span style={{ width: `${reading.ratio * 100}%` }} />
        </span>
      ) : trend && trend.length > 1 ? (
        <Sparkline className="td-stat__spark" values={trend} />
      ) : null}
    </Tag>
  );
}

export interface MeterProps {
  taken: number;
  capacity: number;
  /** What is counted, for screen readers: "spots", "teams", "court hours". */
  unit?: string;
  /** Hides the words and keeps the bar (the words are shown elsewhere). */
  barOnly?: boolean;
  className?: string;
}

/**
 * How full something is: a bar and "27 of 32", "Full" or "2 over". Ink
 * while open, Hardwood from 80%, positive when full, danger when over.
 * Never Solar: being nearly full is not live.
 */
export function Meter({
  taken,
  capacity,
  unit = "spots",
  barOnly = false,
  className,
}: MeterProps) {
  const reading = meterReading(taken, capacity, unit);
  return (
    <span
      aria-label={reading.spoken}
      className={cx("td-meter", `td-meter--${reading.state}`, className)}
      role="img"
    >
      <span aria-hidden="true" className="td-meter__bar">
        <span style={{ width: `${reading.ratio * 100}%` }} />
      </span>
      {barOnly ? null : (
        <span aria-hidden="true" className="td-meter__text">
          {reading.text}
        </span>
      )}
    </span>
  );
}
