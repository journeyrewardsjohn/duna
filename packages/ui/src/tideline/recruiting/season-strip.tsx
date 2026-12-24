import type { RecruitingPeriod } from "@duna/core/recruiting";
import { cx } from "../base/cx";
import {
  calendarDay,
  recruitingPeriods,
  seasonMonths,
  seasonParts,
  seasonPlace,
} from "./recruiting-core";

export interface SeasonStripProps {
  start: string;
  end: string;
  periods: readonly RecruitingPeriod[];
  /** Marks the day the answer is for. */
  today: string;
  className?: string;
}

/**
 * A recruiting calendar as one strip: each period in its own fill, the
 * months under it and a line on today. The same dates follow as a list.
 */
export function SeasonStrip({
  start,
  end,
  periods,
  today,
  className,
}: SeasonStripProps) {
  const season = { start, end };
  const parts = seasonParts({ start, end, periods });
  const place = seasonPlace(season, today);
  const ahead = parts.filter(
    (part) => part.kind !== "none" && part.end >= today.slice(0, 10),
  );
  const kinds = [
    ...new Set(
      parts.flatMap((part) => (part.kind === "none" ? [] : [part.kind])),
    ),
  ];
  return (
    <div className={cx("td-season", className)}>
      <div aria-hidden="true" className="td-season__chart">
        <div className="td-season__bar">
          {parts.map((part) => (
            <span
              className="td-season__part"
              data-kind={part.kind}
              key={part.start}
              style={{ flexGrow: part.days }}
            />
          ))}
        </div>
        {place === undefined ? null : (
          <span
            className="td-season__today"
            style={{ insetInlineStart: `${place * 100}%` }}
          >
            <span>Today</span>
          </span>
        )}
        <div className="td-season__months">
          {seasonMonths(season).map((month) => (
            <span
              key={`${month.label}-${month.place}`}
              style={{ insetInlineStart: `${month.place * 100}%` }}
            >
              {month.label}
            </span>
          ))}
        </div>
      </div>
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
      {ahead.length ? (
        <details className="td-season__dates">
          <summary>{`Every date still ahead (${ahead.length})`}</summary>
          <ol>
            {ahead.map((part) => (
              <li key={part.start}>
                <span>
                  {part.start === part.end
                    ? calendarDay(part.start, "short")
                    : `${calendarDay(part.start, "short")} to ${calendarDay(part.end, "short")}`}
                </span>
                <span>
                  {part.kind === "none"
                    ? ""
                    : recruitingPeriods[part.kind].label}
                </span>
              </li>
            ))}
          </ol>
        </details>
      ) : null}
    </div>
  );
}
