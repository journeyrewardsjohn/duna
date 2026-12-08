import type { ComponentType, ReactNode } from "react";
import { cx } from "../base/cx";
import {
  COUNT,
  trendSummary,
  type ChartFormat,
  type ChartSeries,
} from "./chart-model";
import { Sparkline } from "./charts";

/** The anchor a tile renders when it has `href`: `<a>`, or Next's `Link`. */
export type StatTileLink = ComponentType<{
  href: string;
  className?: string;
  id?: string;
  "aria-describedby"?: string;
  children?: ReactNode;
}>;

export interface StatTileProps {
  /** What the number counts: "Places booked". */
  readonly label: string;
  /** The number as text, already formatted: "1,240", "$12,480", "82%". */
  readonly value: string;
  /** How it compares, in words: "12% more than October". */
  readonly note?: ReactNode;
  /** Opens the rows behind the number. */
  readonly href?: string;
  /** The link component for `href`. Default: a plain anchor. */
  readonly linkComponent?: StatTileLink;
  /** A sparkline under the number: the same figure over the period. */
  readonly trend?: {
    readonly series: ChartSeries;
    readonly format?: ChartFormat;
    /** The trend in words. Default: written from the data. */
    readonly summary?: string;
  };
  /** Needed with `note` so the link can point at it. */
  readonly id?: string;
  readonly className?: string;
}

function Anchor({
  children,
  ...props
}: {
  href: string;
  className?: string;
  id?: string;
  "aria-describedby"?: string;
  children?: ReactNode;
}) {
  return <a {...props}>{children}</a>;
}

/**
 * One figure: what it counts, the number, an optional sparkline and how it
 * compares. A link when it has rows behind it. Server-safe: only the
 * sparkline is a client component, and its trend is also spoken in words.
 */
export function StatTile({
  label,
  value,
  note,
  href,
  linkComponent: Link = Anchor,
  trend,
  id,
  className,
}: StatTileProps) {
  const noteId = id && note ? `${id}-note` : undefined;
  const words = trend
    ? (trend.summary ??
      trendSummary(
        trend.series.label,
        trend.series.data,
        trend.format ?? COUNT,
      ))
    : undefined;
  const body = (
    <>
      <span className="td-stat__label">{label}</span>
      <span className="td-stat__value">{value}</span>
      {trend ? (
        <span aria-hidden="true" className="td-stat__trend">
          <Sparkline
            format={trend.format}
            label={words}
            series={trend.series}
          />
        </span>
      ) : null}
      {words ? <span className="td-sr">{words}</span> : null}
      <span className="td-stat__note" id={noteId}>
        {note ?? " "}
      </span>
    </>
  );
  const classes = cx("td-stat", trend && "td-stat--trend", className);
  return href ? (
    <Link aria-describedby={noteId} className={classes} href={href} id={id}>
      {body}
    </Link>
  ) : (
    <div className={classes} id={id}>
      {body}
    </div>
  );
}

export interface ChartSkeletonProps {
  /** The shape of the chart that is loading. */
  readonly kind?: "bars" | "line" | "stat";
  /** Plot height in pixels, to match the chart that replaces it. */
  readonly height?: number;
  /** Announces the wait once for a region; leave out on the rest. */
  readonly label?: string;
  readonly className?: string;
}

const BAR_HEIGHTS = [46, 64, 38, 72, 58, 84, 52, 68];

/** A chart while it loads: its shape in the shimmer, at its final height. */
export function ChartSkeleton({
  kind = "bars",
  height = 220,
  label,
  className,
}: ChartSkeletonProps) {
  return (
    <span
      aria-hidden={label ? undefined : true}
      className={cx("td-chart-skeleton", className)}
      data-kind={kind}
      role={label ? "status" : undefined}
      style={kind === "stat" ? undefined : { height }}
    >
      {kind === "bars" ? (
        BAR_HEIGHTS.map((percent, index) => (
          <span
            className="td-skel td-chart-skeleton__bar"
            key={index}
            style={{ height: `${percent}%` }}
          />
        ))
      ) : kind === "line" ? (
        <span className="td-skel td-chart-skeleton__area" />
      ) : (
        <>
          <span className="td-skel td-chart-skeleton__line" />
          <span className="td-skel td-chart-skeleton__figure" />
          <span className="td-skel td-chart-skeleton__line" />
        </>
      )}
      {label ? <span className="td-sr">{label}</span> : null}
    </span>
  );
}
