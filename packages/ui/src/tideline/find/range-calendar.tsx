"use client";

import { type KeyboardEvent, useMemo, useRef, useState } from "react";
import { cx } from "../base/cx";
import { Icon } from "../base/icons";
import {
  addDays,
  addMonths,
  compareDates,
  daysInMonth,
  formatIsoDate,
  type IsoDate,
  weekdayOf,
} from "../calendar/date-utils";
import {
  type DayMarks,
  type DraftSpan,
  dayPlace,
  previewSpan,
  tapDay,
} from "./find-model";

export interface RangeCalendarProps {
  /** The span so far. `end` is `null` between the two taps. */
  value: DraftSpan;
  onChange: (value: DraftSpan) => void;
  /** Days before this are disabled. */
  today: IsoDate;
  /** Months side by side (stacked on phones). Default 2. */
  months?: number;
  /** Busyness for a day, drawn as up to three small marks under the numeral. */
  marks?: (day: IsoDate) => DayMarks;
  /** The key under the grid that says what the marks mean. */
  marksLabel?: string;
  /** Days a person cannot pick, besides the past. */
  isDisabled?: (day: IsoDate) => boolean;
  locale?: string;
  className?: string;
}

const MARK_WORDS = ["", "some games", "lots of games", "the busiest"] as const;

function firstOfMonth(day: IsoDate): IsoDate {
  return `${day.slice(0, 8)}01`;
}

/**
 * Pick one day or a span in one or more months: the first tap sets the start,
 * pointing previews the span, the second tap sets the end. A grid of buttons
 * with one tab stop; arrow keys move by day and week, Page keys by month,
 * Enter or Space picks. Each day can carry busyness marks, always explained
 * by `marksLabel`.
 */
export function RangeCalendar({
  value,
  onChange,
  today,
  months = 2,
  marks,
  marksLabel = "Busier days",
  isDisabled,
  locale = "en-US",
  className,
}: RangeCalendarProps) {
  const [view, setView] = useState(() => firstOfMonth(value.start ?? today));
  const [pointing, setPointing] = useState<IsoDate | null>(null);
  const [focusDay, setFocusDay] = useState<IsoDate>(value.start ?? today);
  const grid = useRef<HTMLDivElement>(null);
  const span = previewSpan(value, pointing);
  const firstView = firstOfMonth(today);
  const lastDay = addDays(addMonths(view, months), -1);

  const disabled = (day: IsoDate) =>
    compareDates(day, today) < 0 || Boolean(isDisabled?.(day));

  const inView = (day: IsoDate) =>
    compareDates(day, view) >= 0 && compareDates(day, lastDay) <= 0;
  const tabDay =
    inView(focusDay) && !disabled(focusDay)
      ? focusDay
      : compareDates(today, view) >= 0 && inView(today)
        ? today
        : view;

  const pick = (day: IsoDate) => {
    if (disabled(day)) return;
    setPointing(null);
    setFocusDay(day);
    onChange(tapDay(value, day));
  };

  const move = (day: IsoDate) => {
    if (compareDates(day, today) < 0) return;
    if (compareDates(day, view) < 0) setView(firstOfMonth(day));
    else if (compareDates(day, lastDay) > 0)
      setView(firstOfMonth(addMonths(day, 1 - months)));
    setFocusDay(day);
    if (value.start && !value.end) setPointing(day);
    requestAnimationFrame(() =>
      grid.current
        ?.querySelector<HTMLButtonElement>(`[data-day="${day}"]`)
        ?.focus(),
    );
  };

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const steps: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    };
    if (event.key in steps) {
      event.preventDefault();
      move(addDays(focusDay, steps[event.key] ?? 0));
    } else if (event.key === "PageDown" || event.key === "PageUp") {
      event.preventDefault();
      move(addMonths(focusDay, event.key === "PageDown" ? 1 : -1));
    }
  };

  const monthViews = useMemo(
    () =>
      Array.from({ length: Math.max(1, months) }, (_, i) => addMonths(view, i)),
    [view, months],
  );

  return (
    <div className={cx("td-rangecal", className)}>
      <div className="td-rangecal__nav">
        <button
          aria-label="Previous month"
          className="td-iconbtn td-iconbtn--sm"
          disabled={compareDates(view, firstView) <= 0}
          onClick={() => setView(addMonths(view, -1))}
          type="button"
        >
          <Icon name="chevron-left" />
        </button>
        <button
          aria-label="Next month"
          className="td-iconbtn td-iconbtn--sm"
          onClick={() => setView(addMonths(view, 1))}
          type="button"
        >
          <Icon name="chevron-right" />
        </button>
      </div>
      <div
        className="td-rangecal__months"
        onKeyDown={onKey}
        onPointerLeave={() => setPointing(null)}
        ref={grid}
      >
        {monthViews.map((month) => {
          const [year, monthNumber] = month.split("-").map(Number);
          const count = daysInMonth(year ?? 0, monthNumber ?? 1);
          const lead = weekdayOf(month);
          return (
            <div className="td-rangecal__month" key={month}>
              <p className="td-rangecal__title">
                {formatIsoDate(month, locale, {
                  month: "long",
                  year: "numeric",
                })}
              </p>
              <div aria-hidden="true" className="td-rangecal__weekdays">
                {["S", "M", "T", "W", "T", "F", "S"].map((letter, i) => (
                  <span key={i}>{letter}</span>
                ))}
              </div>
              <div
                className="td-rangecal__grid"
                role="group"
                aria-label={formatIsoDate(month, locale, {
                  month: "long",
                  year: "numeric",
                })}
              >
                {Array.from({ length: lead }, (_, i) => (
                  <span aria-hidden="true" key={`lead-${i}`} />
                ))}
                {Array.from({ length: count }, (_, i) => {
                  const day = addDays(month, i);
                  const place = dayPlace(day, span);
                  const off = disabled(day);
                  const mark = off ? 0 : (marks?.(day) ?? 0);
                  const chosen =
                    day === value.start ||
                    (value.end !== null && day === value.end);
                  return (
                    <button
                      aria-label={`${formatIsoDate(day, locale, { weekday: "long", month: "long", day: "numeric" })}${mark ? `, ${MARK_WORDS[mark]}` : ""}`}
                      aria-pressed={chosen}
                      className="td-rangecal__day"
                      data-day={day}
                      data-place={place}
                      data-preview={value.start && !value.end ? "" : undefined}
                      data-today={day === today ? "" : undefined}
                      disabled={off}
                      key={day}
                      onClick={() => pick(day)}
                      onFocus={() => setFocusDay(day)}
                      onPointerEnter={() => {
                        if (value.start && !value.end && !off) setPointing(day);
                      }}
                      tabIndex={day === tabDay ? 0 : -1}
                      type="button"
                    >
                      <span className="td-rangecal__num">
                        {i + 1}
                        <span aria-hidden="true" className="td-rangecal__marks">
                          {Array.from({ length: mark }, (_, m) => (
                            <i key={m} />
                          ))}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      {marks ? (
        <p className="td-rangecal__key">
          <span aria-hidden="true" className="td-rangecal__marks">
            <i />
            <i />
            <i />
          </span>
          {marksLabel}
        </p>
      ) : null}
    </div>
  );
}
