import type { CSSProperties } from "react";
import { niceTicks } from "./reports-model";

/**
 * Reports' two chart forms (H-REPORTS), drawn in HTML so text never
 * stretches and the layout follows the container: weekly columns over time,
 * and horizontal bars comparing things. One style for every chart: the bar
 * is the action colour, the axis and gridlines are hairlines, every bar has
 * its value as text, and each chart carries its data as a table for screen
 * readers (the picture is `aria-hidden`). Nothing relies on colour alone.
 */

export interface ColumnDatum {
  readonly key: string;
  /** The axis label under the column: "Nov 3". */
  readonly label: string;
  readonly value: number;
  /** The value as text: "48", "$1,240". */
  readonly valueText: string;
}

export function WeeklyColumns({
  id,
  summary,
  data,
  axisFormat,
  valueHeader,
}: {
  readonly id: string;
  /** One sentence that says what the chart shows, for everyone. */
  readonly summary: string;
  readonly data: readonly ColumnDatum[];
  readonly axisFormat: (value: number) => string;
  /** The table column for the values: "Places booked". */
  readonly valueHeader: string;
}) {
  const ticks = niceTicks(Math.max(0, ...data.map((datum) => datum.value)));
  const top = ticks.at(-1) || 1;
  return (
    <figure
      aria-labelledby={`${id}-summary`}
      className="rp-chart"
      data-dense={data.length > 8 || undefined}
    >
      <figcaption className="td-sr" id={`${id}-summary`}>
        {summary}
      </figcaption>
      <div aria-hidden="true" className="rp-cols">
        <div className="rp-cols__axis">
          {[...ticks].reverse().map((tick) => (
            <span key={tick}>{axisFormat(tick)}</span>
          ))}
        </div>
        <div className="rp-cols__plot">
          <div className="rp-cols__grid">
            {ticks.map((tick) => (
              <i key={tick} style={{ bottom: `${(tick / top) * 100}%` }} />
            ))}
          </div>
          <ol className="rp-cols__bars">
            {data.map((datum, index) => (
              <li
                key={datum.key}
                style={{ "--rp-i": index } as CSSProperties}
                title={`${datum.label}: ${datum.valueText}`}
              >
                <span className="rp-cols__value">{datum.valueText}</span>
                <span
                  className="rp-cols__bar"
                  data-zero={datum.value === 0 || undefined}
                  style={
                    datum.value === 0
                      ? undefined
                      : { height: `${(datum.value / top) * 100}%` }
                  }
                />
              </li>
            ))}
          </ol>
          <ol className="rp-cols__labels">
            {data.map((datum, index) => (
              <li data-quiet={index % 4 !== 0 || undefined} key={datum.key}>
                {datum.label}
              </li>
            ))}
          </ol>
        </div>
      </div>
      <div className="td-sr">
        <table>
          <thead>
            <tr>
              <th scope="col">Week starting</th>
              <th scope="col">{valueHeader}</th>
            </tr>
          </thead>
          <tbody>
            {data.map((datum) => (
              <tr key={datum.key}>
                <th scope="row">{datum.label}</th>
                <td>{datum.valueText}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

export interface BarDatum {
  readonly key: string;
  readonly label: string;
  /** A second line under the label: "6 sessions". */
  readonly detail?: string;
  readonly value: number;
  readonly valueText: string;
}

export function HorizontalBars({
  id,
  summary,
  data,
  max,
  axisFormat,
  labelHeader,
  valueHeader,
}: {
  readonly id: string;
  readonly summary: string;
  readonly data: readonly BarDatum[];
  /** The scale's end: 100 for percentages; the largest value otherwise. */
  readonly max?: number;
  readonly axisFormat: (value: number) => string;
  readonly labelHeader: string;
  readonly valueHeader: string;
}) {
  const ticks = niceTicks(max ?? Math.max(0, ...data.map((d) => d.value)));
  const top = ticks.at(-1) || 1;
  return (
    <figure aria-labelledby={`${id}-summary`} className="rp-chart">
      <figcaption className="td-sr" id={`${id}-summary`}>
        {summary}
      </figcaption>
      <div aria-hidden="true" className="rp-bars">
        {data.map((datum, index) => (
          <div
            className="rp-bars__row"
            key={datum.key}
            style={{ "--rp-i": index } as CSSProperties}
          >
            <span className="rp-bars__label">
              <span>{datum.label}</span>
              {datum.detail ? <small>{datum.detail}</small> : null}
            </span>
            <span className="rp-bars__track">
              <span
                className="rp-bars__bar"
                style={{ width: `${(datum.value / top) * 100}%` }}
              />
            </span>
            <span className="rp-bars__value">{datum.valueText}</span>
          </div>
        ))}
        <div className="rp-bars__axis">
          <span />
          <span className="rp-bars__ticks">
            {ticks.map((tick) => (
              <span key={tick} style={{ left: `${(tick / top) * 100}%` }}>
                {axisFormat(tick)}
              </span>
            ))}
          </span>
          <span />
        </div>
      </div>
      <div className="td-sr">
        <table>
          <thead>
            <tr>
              <th scope="col">{labelHeader}</th>
              <th scope="col">{valueHeader}</th>
            </tr>
          </thead>
          <tbody>
            {data.map((datum) => (
              <tr key={datum.key}>
                <th scope="row">
                  {datum.label}
                  {datum.detail ? ` (${datum.detail})` : ""}
                </th>
                <td>{datum.valueText}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
