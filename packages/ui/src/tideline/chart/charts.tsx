"use client";

import { Chart } from "@tanstack/charts/react";
import { useMemo, type ReactNode } from "react";
import { cx } from "../base/cx";
import { Icon } from "../base/icons";
import {
  barDefinition,
  sparklineDefinition,
  trendDefinition,
} from "./chart-definitions";
import {
  chartCategories,
  COUNT,
  formatChartValue,
  hasChartData,
  rankingSummary,
  seriesTone,
  toneColor,
  trendSummary,
  type ChartFormat,
  type ChartSeries,
  type ChartTone,
} from "./chart-model";

/**
 * Tideline charts (TanStack Charts underneath). Client components: the page
 * (a Server Component is fine) passes plain data and a named format; the
 * chart builds its definition here, server-renders its SVG and takes over
 * focus, tooltips and resizing after hydration.
 *
 * Every chart has an accessible name and a one-sentence description, a
 * keyboard path through its points (Tab to the chart, then the arrow keys),
 * a tooltip that is never the only place a value lives, and "Show the
 * numbers": the same data as a table. No value relies on colour alone.
 */

export interface ChartLegendItem {
  readonly label: string;
  readonly tone: ChartTone;
}

export interface ChartBaseProps {
  /** The chart's accessible name: "Places booked each week". */
  readonly label: string;
  readonly series: readonly ChartSeries[];
  readonly format?: ChartFormat;
  /** One sentence that says what the chart shows. Default: written from the data. */
  readonly summary?: string;
  /** The table's first column: "Week starting", "Session". */
  readonly categoryHeader?: string;
  /** Pixel height of the plot. The width follows the container. */
  readonly height?: number;
  /** The width the server draws at, before the browser measures. */
  readonly initialWidth?: number;
  /** What to say when nothing was recorded. */
  readonly empty?: ReactNode;
  /** A legend of its own (phases, statuses). Default: one entry per series when there are several. */
  readonly legend?: readonly ChartLegendItem[];
  /** "Show the numbers" under the chart. Default on. */
  readonly table?: boolean;
  readonly className?: string;
}

function ChartLegend({
  items,
  mark,
}: {
  readonly items: readonly ChartLegendItem[];
  readonly mark: "bar" | "line";
}) {
  return (
    <ul className="td-chart__legend">
      {items.map((item) => (
        <li key={item.label}>
          <span
            aria-hidden="true"
            className="td-chart__swatch"
            data-mark={mark}
            style={{ background: toneColor(item.tone) }}
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

function ChartTable({
  label,
  series,
  format,
  categoryHeader,
}: {
  readonly label: string;
  readonly series: readonly ChartSeries[];
  readonly format: ChartFormat;
  readonly categoryHeader: string;
}) {
  const categories = chartCategories(series);
  const lookup = series.map(
    (one) => new Map(one.data.map((datum) => [datum.key, datum])),
  );
  const single = series.length === 1;
  return (
    <details className="td-chart__data">
      <summary>Show the numbers</summary>
      <div className="td-chart__table-wrap">
        <table className="td-chart__table">
          <caption className="td-sr">{label}</caption>
          <thead>
            <tr>
              <th scope="col">{categoryHeader}</th>
              {series.map((one) => (
                <th data-numeric="" key={one.id} scope="col">
                  {one.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {categories.map((category) => {
              const detail = single
                ? lookup[0]!.get(category.key)?.detail
                : undefined;
              return (
                <tr key={category.key}>
                  <th scope="row">
                    {category.label}
                    {detail ? <small>{detail}</small> : null}
                  </th>
                  {series.map((one, index) => {
                    const datum = lookup[index]!.get(category.key);
                    const value = datum?.value ?? null;
                    return (
                      <td
                        data-numeric=""
                        data-quiet={value === null || undefined}
                        key={one.id}
                      >
                        {datum
                          ? formatChartValue(value, format)
                          : "Not recorded"}
                        {!single && datum?.detail ? (
                          <small>{datum.detail}</small>
                        ) : null}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function ChartEmpty({
  height,
  children,
}: {
  readonly height: number;
  readonly children: ReactNode;
}) {
  return (
    <div className="td-chart__empty" style={{ minHeight: height }}>
      <Icon name="info" size="inline" />
      <p>{children}</p>
    </div>
  );
}

function legendFor(
  props: Pick<ChartBaseProps, "legend" | "series">,
): readonly ChartLegendItem[] {
  if (props.legend) return props.legend;
  if (props.series.length < 2) return [];
  return props.series.map((one, index) => ({
    label: one.label,
    tone: seriesTone(one, index),
  }));
}

function ChartFrame({
  kind,
  props,
  height,
  children,
}: {
  readonly kind: "bar" | "line";
  readonly props: ChartBaseProps;
  readonly height: number;
  readonly children: ReactNode;
}) {
  const {
    label,
    series,
    format = COUNT,
    categoryHeader = "Category",
    empty = "Nothing recorded for this period yet.",
    table = true,
    className,
  } = props;
  if (!hasChartData(series)) {
    return (
      <figure
        aria-label={label}
        className={cx("td-chart", className)}
        data-empty=""
      >
        <ChartEmpty height={height}>{empty}</ChartEmpty>
      </figure>
    );
  }
  const legend = legendFor(props);
  return (
    <figure
      aria-label={label}
      className={cx("td-chart", className)}
      data-kind={kind}
    >
      {legend.length > 0 ? <ChartLegend items={legend} mark={kind} /> : null}
      <div className="td-chart__plot">{children}</div>
      {table ? (
        <ChartTable
          categoryHeader={categoryHeader}
          format={format}
          label={label}
          series={series}
        />
      ) : null}
    </figure>
  );
}

export interface BarChartProps extends ChartBaseProps {
  /** `vertical` columns (time), `horizontal` bars (comparing things). */
  readonly orientation?: "vertical" | "horizontal";
  /** Several series: side by side or stacked. */
  readonly layout?: "grouped" | "stacked";
  /** The value axis's end: 100 for percentages. */
  readonly max?: number;
  /** Each bar's value written at its end. Default: one series, up to 16 bars. */
  readonly valueLabels?: boolean;
}

/** Bars and columns, single, grouped or stacked. */
export function BarChart(props: BarChartProps) {
  const {
    label,
    series,
    format = COUNT,
    orientation = "vertical",
    layout = "grouped",
    max,
    valueLabels,
    initialWidth = 560,
  } = props;
  const categories = chartCategories(series).length;
  const height =
    props.height ??
    (orientation === "horizontal"
      ? Math.max(120, categories * (series.length > 1 ? 52 : 40) + 36)
      : 220);
  const definition = useMemo(
    () =>
      barDefinition({ series, format, orientation, layout, max, valueLabels }),
    [series, format, orientation, layout, max, valueLabels],
  );
  const summary =
    props.summary ??
    (series.length === 1
      ? orientation === "horizontal"
        ? rankingSummary(label, series[0]!.data, format)
        : trendSummary(label, series[0]!.data, format)
      : `${label}: ${series.map((one) => one.label).join(", ")}.`);
  return (
    <ChartFrame height={height} kind="bar" props={props}>
      <Chart
        ariaDescription={summary}
        ariaLabel={label}
        definition={definition}
        height={height}
        initialWidth={initialWidth}
      />
    </ChartFrame>
  );
}

export interface TrendChartProps extends ChartBaseProps {
  /** `area` (one series) or `line`. Default: area for one, lines for several. */
  readonly variant?: "area" | "line";
  readonly max?: number;
  /** A dot on every value. Default: up to 14 values. */
  readonly points?: boolean;
}

/** A trend over ordered time: weeks, days. */
export function TrendChart(props: TrendChartProps) {
  const {
    label,
    series,
    format = COUNT,
    variant,
    max,
    points,
    height = 220,
    initialWidth = 560,
  } = props;
  const definition = useMemo(
    () => trendDefinition({ series, format, variant, max, points }),
    [series, format, variant, max, points],
  );
  const summary =
    props.summary ??
    series.map((one) => trendSummary(one.label, one.data, format)).join(" ");
  return (
    <ChartFrame height={height} kind="line" props={props}>
      <Chart
        ariaDescription={summary}
        ariaLabel={label}
        definition={definition}
        height={height}
        initialWidth={initialWidth}
      />
    </ChartFrame>
  );
}

export interface SparklineProps {
  readonly series: ChartSeries;
  readonly format?: ChartFormat;
  /** The trend in words; default written from the data. */
  readonly label?: string;
  readonly height?: number;
  readonly initialWidth?: number;
  readonly className?: string;
}

/**
 * A small line with no axes, for a stat tile. Not focusable: its sentence
 * (the accessible name) carries the trend, and the tile carries the number.
 */
export function Sparkline({
  series,
  format = COUNT,
  label,
  height = 40,
  initialWidth = 200,
  className,
}: SparklineProps) {
  const definition = useMemo(
    () => sparklineDefinition({ series, format }),
    [series, format],
  );
  const words = label ?? trendSummary(series.label, series.data, format);
  if (!hasChartData([series])) return null;
  return (
    <span className={cx("td-sparkline", className)}>
      <Chart
        ariaLabel={words}
        definition={definition}
        height={height}
        initialWidth={initialWidth}
        tabIndex={-1}
      />
    </span>
  );
}
