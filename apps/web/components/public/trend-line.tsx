import { formatDay } from "./format";

export interface TrendPoint {
  readonly id: string;
  readonly occurredAt: string;
  readonly value: number;
  /** The value before this point, for the first step's start. */
  readonly before?: number;
  readonly result?: "win" | "loss" | "unknown";
  /** One sentence a pointer or screen reader gets for the point. */
  readonly label: string;
}

const WIDTH = 720;
const HEIGHT = 240;
const PAD = { top: 18, right: 14, bottom: 30, left: 46 };

/**
 * A step line, one step per result, placed in played order. Drawn on the
 * server: no script, nothing moves. The text alternative states where it
 * started, where it is and the range, so the line never carries meaning on
 * its own; the points carry the result as a shape (filled for a win,
 * hollow for a loss), not a colour alone.
 */
export function TrendLine({
  points,
  name,
  digits = 2,
  suffix = "",
  compact = false,
}: {
  readonly points: readonly TrendPoint[];
  /** What the line measures ("Sand Rating", "Aces per set"). */
  readonly name: string;
  readonly digits?: number;
  readonly suffix?: string;
  /** A small chart without the side axis (the stat panels). */
  readonly compact?: boolean;
}) {
  if (points.length === 0) return null;
  const width = compact ? 320 : WIDTH;
  const height = compact ? 120 : HEIGHT;
  const pad = compact ? { top: 10, right: 8, bottom: 22, left: 8 } : PAD;
  const values = points.flatMap((point) =>
    point.before === undefined ? [point.value] : [point.before, point.value],
  );
  const low = Math.min(...values);
  const high = Math.max(...values);
  const margin = Math.max((high - low) * 0.18, 10 ** -digits * 4);
  const min = low - margin;
  const max = high + margin;
  const span = Math.max(max - min, 10 ** -digits);
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const y = (value: number) => pad.top + plotH - ((value - min) / span) * plotH;
  const x = (index: number) =>
    points.length === 1
      ? pad.left + plotW / 2
      : pad.left + (index / (points.length - 1)) * plotW;
  const first = points[0]!;
  const last = points.at(-1)!;
  const start = first.before ?? first.value;
  let path = `M ${pad.left} ${y(start)} H ${x(0)} V ${y(first.value)}`;
  points.slice(1).forEach((point, index) => {
    path += ` H ${x(index + 1)} V ${y(point.value)}`;
  });
  path += ` H ${pad.left + plotW}`;
  const format = (value: number) => `${value.toFixed(digits)}${suffix}`;
  const summary = `${name}: ${points.length} ${points.length === 1 ? "result" : "results"} from ${formatDay(first.occurredAt)} to ${formatDay(last.occurredAt)}. Started at ${format(start)}, now ${format(last.value)}. Lowest ${format(low)}, highest ${format(high)}.`;
  return (
    <figure className="pub-trend" data-compact={compact ? "" : undefined}>
      <svg
        aria-label={summary}
        className="pub-trend__svg"
        role="img"
        viewBox={`0 0 ${width} ${height}`}
      >
        {(compact ? [max, min] : [max, (max + min) / 2, min]).map((value) => (
          <g key={value}>
            <line
              className="pub-trend__grid"
              x1={pad.left}
              x2={width - pad.right}
              y1={y(value)}
              y2={y(value)}
            />
            {compact ? null : (
              <text
                className="pub-trend__axis"
                textAnchor="end"
                x={pad.left - 10}
                y={y(value) + 4}
              >
                {value.toFixed(digits)}
              </text>
            )}
          </g>
        ))}
        <path className="pub-trend__line" d={path} />
        {points.map((point, index) => (
          <circle
            className="pub-trend__point"
            cx={x(index)}
            cy={y(point.value)}
            data-result={point.result ?? "unknown"}
            key={point.id}
            r={compact ? 3 : 4}
          >
            <title>{point.label}</title>
          </circle>
        ))}
        <text className="pub-trend__axis" x={pad.left} y={height - 8}>
          {formatDay(first.occurredAt, true)}
        </text>
        <text
          className="pub-trend__axis"
          textAnchor="end"
          x={width - pad.right}
          y={height - 8}
        >
          {formatDay(last.occurredAt, true)}
        </text>
      </svg>
    </figure>
  );
}
