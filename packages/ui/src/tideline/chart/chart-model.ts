/**
 * Tideline charts: the data shape every chart takes, the formats, and the
 * words. Pure functions, shared by the React components, the chart
 * definitions and the tests. Nothing here touches the DOM.
 *
 * Every prop is plain data so a Server Component can hand it to the client
 * charts: formats are named (`{ kind: "money", currency }`), never functions.
 */
import { formatMoney } from "@duna/core";

/** The chart colours. Each maps to a Tideline token (chart.css); none is blue. */
export const CHART_TONES = [
  "ink",
  "hardwood",
  "haze",
  "dune",
  "sea",
  "dusk",
] as const;
export type ChartTone = (typeof CHART_TONES)[number];

/** One value on the category axis: a week, a session, a source. */
export interface ChartDatum {
  /** Stable and unique within its series: an id or an ISO date. */
  readonly key: string;
  /** What the axis and the table say: "Nov 3", "Beginners clinic". */
  readonly label: string;
  /** `null` is "not recorded", drawn as a gap and never as zero. */
  readonly value: number | null;
  /** A second line in the tooltip and the table: "6 sessions". */
  readonly detail?: string;
  /** Overrides the series colour for this datum (a phase, a status). */
  readonly tone?: ChartTone;
}

export interface ChartSeries {
  readonly id: string;
  /** The legend, tooltip and table name: "Planned", "Places booked". */
  readonly label: string;
  readonly data: readonly ChartDatum[];
  /** Defaults to the series' place in `CHART_TONES`. */
  readonly tone?: ChartTone;
}

/**
 * How values read. `money` amounts are in minor units (cents) and use the
 * shared `formatMoney`; `percent` values are 0 to 100.
 */
export type ChartFormat =
  | {
      readonly kind: "number";
      /** Decimal places for exact values. Default 0. */
      readonly digits?: number;
      /** A unit after the number: "kcal", "h", "bpm". */
      readonly unit?: string;
    }
  | { readonly kind: "percent" }
  | { readonly kind: "money"; readonly currency: string };

export const COUNT: ChartFormat = { kind: "number" };

/**
 * A value as words. `exact` is for tooltips, tables and figures; `axis` is
 * shorter (whole money units, 12K for big counts) for tick labels.
 */
export function formatChartValue(
  value: number | null | undefined,
  format: ChartFormat = COUNT,
  mode: "exact" | "axis" = "exact",
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "Not recorded";
  }
  switch (format.kind) {
    case "percent":
      return `${Math.round(value)}%`;
    case "money": {
      if (mode === "exact") return formatMoney(value, format.currency);
      const whole = value / 100;
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: format.currency,
        maximumFractionDigits: Math.abs(whole) >= 10_000 ? 1 : 0,
        notation: Math.abs(whole) >= 10_000 ? "compact" : "standard",
      }).format(whole);
    }
    case "number": {
      const big = mode === "axis" && Math.abs(value) >= 10_000;
      const text = new Intl.NumberFormat("en-US", {
        maximumFractionDigits: mode === "axis" ? 1 : (format.digits ?? 0),
        notation: big ? "compact" : "standard",
      }).format(value);
      return format.unit ? `${text} ${format.unit}` : text;
    }
  }
}

/** The tone a series paints with: its own, or its place in the palette. */
export function seriesTone(series: ChartSeries, index: number): ChartTone {
  return series.tone ?? CHART_TONES[index % CHART_TONES.length]!;
}

/** The CSS colour for a tone. The variables live in chart.css. */
export function toneColor(tone: ChartTone): string {
  return `var(--td-chart-${tone})`;
}

/** One row per (series, datum): the shape the chart marks read. */
export interface ChartRow {
  readonly series: string;
  readonly seriesLabel: string;
  readonly key: string;
  readonly label: string;
  readonly value: number | null;
  readonly valueText: string;
  readonly detail?: string;
  readonly color: string;
  /** Position on the category axis, for stable ordering. */
  readonly order: number;
}

/**
 * Flattens series into rows in category order. The categories are the
 * union of every series' keys, first appearance first, so a series that
 * skips a week leaves a gap instead of shifting the others.
 */
export function chartRows(
  series: readonly ChartSeries[],
  format: ChartFormat = COUNT,
): ChartRow[] {
  const order = new Map<string, number>();
  for (const one of series) {
    for (const datum of one.data) {
      if (!order.has(datum.key)) order.set(datum.key, order.size);
    }
  }
  return series.flatMap((one, index) => {
    const tone = seriesTone(one, index);
    return one.data.map((datum) => ({
      series: one.id,
      seriesLabel: one.label,
      key: datum.key,
      label: datum.label,
      value: datum.value,
      valueText: formatChartValue(datum.value, format),
      ...(datum.detail ? { detail: datum.detail } : {}),
      color: toneColor(datum.tone ?? tone),
      order: order.get(datum.key)!,
    }));
  });
}

/** The categories in axis order, with their labels. */
export function chartCategories(
  series: readonly ChartSeries[],
): { readonly key: string; readonly label: string }[] {
  const seen = new Map<string, string>();
  for (const one of series) {
    for (const datum of one.data) {
      if (!seen.has(datum.key)) seen.set(datum.key, datum.label);
    }
  }
  return [...seen].map(([key, label]) => ({ key, label }));
}

/** Whether there is anything to draw: at least one recorded value. */
export function hasChartData(series: readonly ChartSeries[]): boolean {
  return series.some((one) =>
    one.data.some(
      (datum) => datum.value !== null && Number.isFinite(datum.value),
    ),
  );
}

/** The largest recorded value, or the largest stacked total. */
export function chartMax(
  series: readonly ChartSeries[],
  stacked = false,
): number {
  if (!stacked) {
    return Math.max(
      0,
      ...series.flatMap((one) => one.data.map((datum) => datum.value ?? 0)),
    );
  }
  const totals = new Map<string, number>();
  for (const one of series) {
    for (const datum of one.data) {
      totals.set(datum.key, (totals.get(datum.key) ?? 0) + (datum.value ?? 0));
    }
  }
  return Math.max(0, ...totals.values());
}

/** A label cut to fit an axis; the tooltip and the table keep it whole. */
export function shortLabel(label: string, max = 22): string {
  return label.length <= max ? label : `${label.slice(0, max - 1).trimEnd()}…`;
}

/**
 * One sentence for a single series over time: where it started, where it
 * ended and its high point. The chart's accessible description; it also
 * captions a sparkline, so a reader never needs the line to know the trend.
 */
export function trendSummary(
  label: string,
  data: readonly ChartDatum[],
  format: ChartFormat = COUNT,
): string {
  const recorded = data.filter(
    (datum): datum is ChartDatum & { value: number } =>
      datum.value !== null && Number.isFinite(datum.value),
  );
  if (recorded.length === 0) return `${label}: nothing recorded yet.`;
  const first = recorded[0]!;
  const last = recorded.at(-1)!;
  if (recorded.length === 1) {
    return `${label}: ${formatChartValue(first.value, format)} (${first.label}).`;
  }
  const peak = recorded.reduce((best, datum) =>
    datum.value > best.value ? datum : best,
  );
  const direction =
    last.value > first.value
      ? "up"
      : last.value < first.value
        ? "down"
        : "level";
  const from = formatChartValue(first.value, format);
  const to = formatChartValue(last.value, format);
  const movement =
    direction === "level"
      ? `level at ${to}`
      : `${direction} from ${from} (${first.label}) to ${to} (${last.label})`;
  const high =
    peak.key === last.key || peak.key === first.key
      ? ""
      : `; highest ${formatChartValue(peak.value, format)} (${peak.label})`;
  return `${label}: ${movement}${high}.`;
}

/**
 * One sentence comparing categories: the largest and the smallest. The
 * accessible description of a bar chart with one series.
 */
export function rankingSummary(
  label: string,
  data: readonly ChartDatum[],
  format: ChartFormat = COUNT,
): string {
  const recorded = data.filter(
    (datum): datum is ChartDatum & { value: number } =>
      datum.value !== null && Number.isFinite(datum.value),
  );
  if (recorded.length === 0) return `${label}: nothing recorded yet.`;
  const sorted = [...recorded].sort((a, b) => b.value - a.value);
  const top = sorted[0]!;
  const bottom = sorted.at(-1)!;
  const count = `${recorded.length} ${recorded.length === 1 ? "item" : "items"}`;
  if (recorded.length === 1) {
    return `${label}: ${top.label}, ${formatChartValue(top.value, format)}.`;
  }
  return `${label}, ${count}: highest ${top.label} (${formatChartValue(
    top.value,
    format,
  )}), lowest ${bottom.label} (${formatChartValue(bottom.value, format)}).`;
}
