import type { RecruitingPeriodKind } from "@duna/core/recruiting";
import type { CSSProperties } from "react";
import { cx } from "../base/cx";
import {
  calendarDay,
  dayRange,
  isRoomy,
  recruitingPeriods,
  seasonMonths,
  seasonName,
  seasonPlace,
  shortRuns,
  type TimelinePart,
  timelineParts,
  type TimelineSeason,
  timelineWindow,
} from "./recruiting-core";

export interface SeasonMilestone {
  /** The day something opens. */
  readonly date: string;
  /** What opens, in a few words. */
  readonly label: string;
}

export interface SeasonTimelineProps {
  /** This season, and the next one once its dates are published. */
  seasons: readonly TimelineSeason[];
  /** The day the answer is for. */
  today: string;
  /** Days that matter to one class, like the first day for messages. */
  milestones?: readonly SeasonMilestone[];
  className?: string;
}

const percent = (value: number) => `${(value * 100).toFixed(3)}%`;
const at = (place: number, more: CSSProperties = {}): CSSProperties => ({
  insetInlineStart: percent(place),
  ...more,
});
const shortNames: Record<RecruitingPeriodKind, string> = {
  contact: "Contact",
  evaluation: "Evaluation",
  quiet: "Quiet",
  dead: "Dead",
};
const nameOf = (kind: TimelinePart["kind"]) =>
  kind === "none"
    ? "No special period"
    : kind === "unknown"
      ? "Dates not published yet"
      : shortNames[kind];

/**
 * A recruiting calendar as twelve months from today: every period with its
 * own dates, the days that matter to a class, and the next season after this
 * one, or a plain gap until its dates are out. On a narrow screen the same
 * dates run down the page. Screen readers always get that list.
 */
export function SeasonTimeline({
  seasons,
  today: now,
  milestones = [],
  className,
}: SeasonTimelineProps) {
  const today = now.slice(0, 10);
  const window = timelineWindow(today);
  const parts = timelineParts(seasons, window);
  const place = seasonPlace(window, today) ?? 0;
  const isPast = (part: TimelinePart) => part.end < today;
  const isNow = (part: TimelinePart) =>
    part.start <= today && today <= part.end;
  // The month today's label would cover.
  const isUnder = (month: number) =>
    place > 0.9
      ? month > place - 0.13 && month < place + 0.02
      : month > place - 0.05 && month < place + 0.085;
  const months = seasonMonths(window);
  const turn = months.find((month) => month.label === "Aug")!;
  const turnYear = Number(turn.year);
  const flags = milestones
    .flatMap((item) => {
      const where = seasonPlace(window, item.date);
      return where === undefined ? [] : [{ ...item, place: where }];
    })
    .sort((a, b) => a.date.localeCompare(b.date));
  const toStart = (flag: { readonly place: number }) => flag.place > 0.4;
  // Lanes are ordered so that no line crosses another day's words.
  const laneOf = (index: number) =>
    flags.every((flag) => !toStart(flag)) ? index : flags.length - 1 - index;
  const kinds = [
    ...new Set(
      parts.flatMap((part) =>
        part.kind === "none" || part.kind === "unknown" ? [] : [part.kind],
      ),
    ),
  ];
  const rows = [
    ...parts.map((part) => ({ date: part.start, part })),
    ...flags.map((flag) => ({ date: flag.date, flag })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  return (
    <div className={cx("td-season", className)}>
      <div aria-hidden="true" className="td-season__chart">
        <div className="td-season__seasons">
          {turn.place > 0.12 ? (
            <span>{seasonName(`${turnYear - 1}-08-01`)}</span>
          ) : null}
          {turn.place < 0.88 ? (
            <span style={at(turn.place)}>
              {seasonName(`${turnYear}-08-01`)}
            </span>
          ) : null}
        </div>
        <div
          className="td-season__plot"
          style={{ paddingTop: `${flags.length * 34}px` }}
        >
          {turn.place > 0 ? (
            <span
              className="td-season__turn"
              style={at(turn.place, {
                height: `${28 + flags.length * 34 + 28 + 76}px`,
              })}
            />
          ) : null}
          {flags.map((flag, index) => (
            <span
              className="td-season__flag"
              data-side={toStart(flag) ? "start" : "end"}
              key={`${flag.date}-${flag.label}`}
              style={at(flag.place, {
                marginTop: `${laneOf(index) * 34}px`,
                height: `${(flags.length - laneOf(index)) * 34 + 28}px`,
              })}
            >
              <span>
                <strong>{dayRange(flag.date, flag.date)}</strong> {flag.label}
              </span>
            </span>
          ))}
          <div className="td-season__months">
            {months.map((month, index) => (
              <span
                data-under={isUnder(month.place) || undefined}
                key={month.place}
                style={at(month.place)}
              >
                {month.label}
                {index === 0 || month.label === "Jan" ? (
                  <small>{month.year}</small>
                ) : null}
              </span>
            ))}
            <span
              className="td-season__today"
              data-edge={place > 0.9 ? "end" : undefined}
              style={at(place)}
            >
              <b>{`Today, ${dayRange(today, today)}`}</b>
            </span>
          </div>
          <div className="td-season__bar">
            {parts.map((part) => (
              <span
                className="td-season__part"
                data-kind={part.kind}
                data-now={isNow(part) || undefined}
                data-past={isPast(part) || undefined}
                key={part.start}
                style={{ flexBasis: percent(part.to - part.from) }}
              >
                {isRoomy(part) ? (
                  <span>
                    <strong>{nameOf(part.kind)}</strong>
                    <span>
                      {part.kind === "unknown"
                        ? `From ${dayRange(part.start, part.start)}`
                        : dayRange(part.start, part.end)}
                    </span>
                  </span>
                ) : null}
              </span>
            ))}
          </div>
          <div className="td-season__runs">
            {shortRuns(parts).map((run) => {
              const from = run[0]!.from;
              const end = from > 0.76;
              return (
                <div
                  className="td-season__run"
                  data-end={end || undefined}
                  key={run[0]!.start}
                  style={end ? undefined : { marginInlineStart: percent(from) }}
                >
                  <ul>
                    {run.map((part) => (
                      <li
                        data-now={isNow(part) || undefined}
                        data-past={isPast(part) || undefined}
                        key={part.start}
                      >
                        <span
                          className="td-season__swatch"
                          data-kind={part.kind}
                        />
                        <span>{dayRange(part.start, part.end)}</span>
                        <span>{nameOf(part.kind)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <ol className="td-season__list">
        {rows.map((row) =>
          "part" in row ? (
            <li
              aria-current={isNow(row.part) ? "date" : undefined}
              data-past={isPast(row.part) || undefined}
              key={row.part.start}
            >
              <span
                aria-hidden="true"
                className="td-season__dot"
                data-kind={row.part.kind}
              />
              <strong>
                {row.part.kind === "none" || row.part.kind === "unknown"
                  ? nameOf(row.part.kind)
                  : recruitingPeriods[row.part.kind].label}
              </strong>
              <span>
                {row.part.kind === "unknown"
                  ? `From ${calendarDay(row.part.start, "short")}`
                  : `${dayRange(row.part.start, row.part.end)}, ${row.part.end.slice(0, 4)}`}
              </span>
              {isNow(row.part) ? <em>Today</em> : null}
            </li>
          ) : (
            <li data-flag="" key={`${row.flag.date}-${row.flag.label}`}>
              <span aria-hidden="true" className="td-season__dot" />
              <strong>{row.flag.label}</strong>
              <span>{calendarDay(row.flag.date, "short")}</span>
            </li>
          ),
        )}
      </ol>
      <ul className="td-season__key">
        {kinds.map((kind) => (
          <li key={kind}>
            <span
              aria-hidden="true"
              className="td-season__swatch"
              data-kind={kind}
            />
            <span>
              <strong>{recruitingPeriods[kind].label}</strong>{" "}
              {recruitingPeriods[kind].means}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
