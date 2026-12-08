/**
 * Tideline chart definitions on TanStack Charts. Framework-free: the React
 * components memoize these, and the tests build scenes from them.
 *
 * One look for every chart: Tideline tokens for paint (through the CSS
 * variables in chart.css), hairline grids on the value axis only, no tick
 * stubs, a strong baseline, rounded bar ends, tick labels at the 12px floor
 * and full strength, numbers in the chart's own format, and a tooltip that
 * says the category, the series and the value in words. Motion is a short
 * tween that TanStack drops under reduced motion.
 */
import {
  areaY,
  barX,
  barY,
  defineChart,
  group,
  lineY,
  text,
  type ChartPoint,
  type ChartTheme,
  type ChartTooltipContent,
} from "@tanstack/charts";
import { crosshair } from "@tanstack/charts/crosshair";
import { scaleBand } from "@tanstack/charts/scales/band";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { scalePoint } from "@tanstack/charts/scales/point";
import { tooltip } from "@tanstack/charts/tooltip";
import {
  chartCategories,
  chartMax,
  chartRows,
  COUNT,
  formatChartValue,
  shortLabel,
  type ChartFormat,
  type ChartRow,
  type ChartSeries,
} from "./chart-model";

/** Scene paint from Tideline roles; the variables resolve per theme. */
export const CHART_THEME: Partial<ChartTheme> = {
  foreground: "var(--td-text-2)",
  muted: "var(--td-text-3)",
  grid: "var(--td-line)",
  background: "transparent",
  focusRing: { radius: 5, strokeWidth: 2, fill: "var(--td-surface)" },
};

const GRID = { stroke: "var(--td-line)", strokeOpacity: 1, strokeWidth: 1 };
const BASELINE = {
  stroke: "var(--td-line-strong)",
  strokeOpacity: 1,
  strokeWidth: 1,
};
/** Readable tick labels: the 12px floor at full strength, never faded. */
const TICK_LABELS = { fontSize: 12, opacity: 1 } as const;
/** Tideline's Rise, in milliseconds (tokens: --td-duration-rise). */
const RISE = { duration: 600, easing: "ease-out" as const };

/** The tooltip reads the rows directly, so its words match the table. */
export function tooltipContent(
  points: readonly Pick<ChartPoint<ChartRow>, "datum">[],
  single: boolean,
): ChartTooltipContent {
  const first = points[0]?.datum;
  if (!first) return { rows: [] };
  if (single) {
    return {
      title: first.label,
      rows: [
        { label: first.seriesLabel, value: first.valueText },
        ...(first.detail ? [{ label: "", value: first.detail }] : []),
      ],
    };
  }
  return {
    title: first.label,
    rows: points.map(({ datum }) => ({
      label: datum.seriesLabel,
      value: datum.detail
        ? `${datum.valueText} · ${datum.detail}`
        : datum.valueText,
      color: datum.color,
    })),
  };
}

function valueScale(max: number | undefined) {
  return max === undefined
    ? { scale: scaleLinear, nice: true }
    : { scale: scaleLinear().domain([0, max]) };
}

/** The value axis: hairline grid, no baseline or stubs, the chart's format. */
function valueAxis(format: ChartFormat, max: number | undefined) {
  return {
    ...valueScale(max),
    grid: GRID,
    axis: {
      line: false as const,
      ticks: {
        line: false as const,
        count: 4,
        padding: 8,
        format: (value: number) => formatChartValue(value, format, "axis"),
      },
      tickLabels: TICK_LABELS,
    },
  };
}

/**
 * The category axis: a strong baseline and short labels. `thin` drops
 * colliding labels (dense weeks keep the ends); a ranking keeps every name.
 */
function categoryAxis(
  labelFor: ReadonlyMap<string, string>,
  length: number,
  thin: boolean,
) {
  return {
    line: BASELINE,
    ticks: {
      line: false as const,
      padding: 8,
      format: (key: string) => shortLabel(labelFor.get(key) ?? key, length),
    },
    tickLabels: thin
      ? { ...TICK_LABELS, thin: { priority: "ends" as const } }
      : { ...TICK_LABELS, thin: false },
  };
}

function labelsByKey(series: readonly ChartSeries[]) {
  const categories = chartCategories(series);
  return {
    keys: categories.map((entry) => entry.key),
    labelFor: new Map(categories.map((entry) => [entry.key, entry.label])),
  };
}

export interface BarDefinitionInput {
  readonly series: readonly ChartSeries[];
  readonly format?: ChartFormat;
  /** `vertical` columns over time or `horizontal` bars comparing things. */
  readonly orientation?: "vertical" | "horizontal";
  /** Several series side by side (`grouped`) or on top of each other. */
  readonly layout?: "grouped" | "stacked";
  /** The value axis's end: 100 for percentages. Default: the data, rounded up. */
  readonly max?: number;
  /** Writes each bar's value at its end. Default: one series, up to 16 bars. */
  readonly valueLabels?: boolean;
}

/** Bars and columns: one series, or several grouped or stacked. */
export function barDefinition({
  series,
  format = COUNT,
  orientation = "vertical",
  layout = "grouped",
  max,
  valueLabels,
}: BarDefinitionInput) {
  const drawn = chartRows(series, format).filter((row) => row.value !== null);
  const { keys, labelFor } = labelsByKey(series);
  const single = series.length === 1;
  const grouped = !single && layout === "grouped";
  const vertical = orientation === "vertical";
  const labels = valueLabels ?? (single && keys.length <= 16);
  // An all-zero chart still needs a scale: 0 to 1 rather than 0 to 0.
  const top =
    max ?? (chartMax(series, !single && !grouped) > 0 ? undefined : 1);
  const categories = {
    scale: scaleBand<string>()
      .domain(keys)
      .padding(vertical ? 0.28 : 0.34),
    axis: categoryAxis(labelFor, vertical ? 12 : 24, vertical),
  };
  const values = valueAxis(format, top);
  const shared = {
    key: (row: ChartRow) => `${row.series}:${row.key}`,
    z: "series" as const,
    fill: (row: ChartRow) => row.color,
    radius: { end: 4 },
    ...(grouped ? { layout: group({ padding: 0.12 }) } : {}),
  };
  const valueText = {
    id: "values",
    text: "valueText" as const,
    fill: "var(--td-text-2)",
  };
  const marks = vertical
    ? [
        barY(drawn, { ...shared, x: "key", y: "value", maxThickness: 44 }),
        ...(labels
          ? [text(drawn, { ...valueText, x: "key", y: "value", dy: -10 })]
          : []),
      ]
    : [
        barX(drawn, { ...shared, x: "value", y: "key", maxThickness: 20 }),
        ...(labels
          ? [
              text(drawn, {
                ...valueText,
                x: "value",
                y: "key",
                anchor: "start",
                dx: 8,
              }),
            ]
          : []),
      ];
  return defineChart({
    marks,
    scales: vertical
      ? { x: categories, y: values }
      : { x: values, y: categories },
    theme: CHART_THEME,
    margin: labels ? (vertical ? { top: 20 } : { right: 56 }) : undefined,
    focus: single ? undefined : vertical ? "group-x" : "group-y",
    svgAnimation: RISE,
    tooltip: {
      use: tooltip,
      className: "td-chart__tooltip",
      content: (points) => tooltipContent(points, single),
    },
  });
}

export interface TrendDefinitionInput {
  readonly series: readonly ChartSeries[];
  readonly format?: ChartFormat;
  /** `area` fills under one series; `line` keeps several readable. */
  readonly variant?: "area" | "line";
  readonly max?: number;
  /** A dot on every value: for a handful of points. Default up to 14. */
  readonly points?: boolean;
}

/** A trend over ordered categories (weeks, days): lines, or one area. */
export function trendDefinition({
  series,
  format = COUNT,
  variant = series.length === 1 ? "area" : "line",
  max,
  points,
}: TrendDefinitionInput) {
  const rows = chartRows(series, format).toSorted((a, b) => a.order - b.order);
  const { keys, labelFor } = labelsByKey(series);
  const single = series.length === 1;
  const color = rows[0]?.color ?? "var(--td-chart-ink)";
  return defineChart({
    marks: [
      ...(variant === "area" && single
        ? [
            areaY(rows, {
              id: "fill",
              x: "key",
              y2: "value",
              y1: 0,
              fill: "url(#td-chart-fill)",
            }),
          ]
        : []),
      lineY(rows, {
        id: "line",
        x: "key",
        y: "value",
        z: "series",
        stroke: (row: ChartRow) => row.color,
        strokeWidth: 2,
        points: points ?? keys.length <= 14,
      }),
      crosshair({ x: true, y: false }),
    ],
    scales: {
      x: {
        scale: scalePoint<string>().domain(keys).padding(0.1),
        axis: categoryAxis(labelFor, 12, true),
      },
      y: valueAxis(format, max),
    },
    theme: CHART_THEME,
    gradients: [
      {
        id: "td-chart-fill",
        x1: 0,
        y1: 0,
        x2: 0,
        y2: 1,
        stops: [
          { offset: 0, color, opacity: 0.2 },
          { offset: 1, color, opacity: 0.02 },
        ],
      },
    ],
    focus: "group-x",
    maxFocusDistance: Number.POSITIVE_INFINITY,
    svgAnimation: RISE,
    tooltip: {
      use: tooltip,
      className: "td-chart__tooltip",
      // The area repeats the line's points; the tooltip lists each series once.
      content: (focused) =>
        tooltipContent(
          focused.filter((point) => point.markId === "line"),
          single,
        ),
    },
  });
}

/**
 * A sparkline: one series, no axes, no focus. It sits in a stat tile beside
 * the number it explains, and its sentence says the trend in words.
 */
export function sparklineDefinition({
  series,
  format = COUNT,
}: {
  readonly series: ChartSeries;
  readonly format?: ChartFormat;
}) {
  const rows = chartRows([series], format);
  const color = rows[0]?.color ?? "var(--td-chart-ink)";
  const last = rows.findLast((row) => row.value !== null);
  return defineChart({
    marks: [
      areaY(rows, {
        id: "fill",
        x: "key",
        y2: "value",
        y1: 0,
        fill: "url(#td-spark-fill)",
      }),
      lineY(rows, {
        id: "line",
        x: "key",
        y: "value",
        stroke: color,
        strokeWidth: 1.75,
      }),
      ...(last
        ? [
            lineY([last], {
              id: "now",
              x: "key",
              y: "value",
              stroke: color,
              points: true,
            }),
          ]
        : []),
    ],
    scales: {
      x: {
        scale: scalePoint<string>()
          .domain(rows.map((row) => row.key))
          .padding(0.04),
      },
      y: { scale: scaleLinear, nice: false },
    },
    guides: false,
    margin: 4,
    theme: CHART_THEME,
    gradients: [
      {
        id: "td-spark-fill",
        x1: 0,
        y1: 0,
        x2: 0,
        y2: 1,
        stops: [
          { offset: 0, color, opacity: 0.18 },
          { offset: 1, color, opacity: 0 },
        ],
      },
    ],
    pointer: false,
    keyboard: false,
    tooltip: false,
    focusRing: false,
    svgAnimation: RISE,
  });
}
