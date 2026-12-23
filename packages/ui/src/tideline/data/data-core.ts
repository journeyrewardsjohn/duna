/**
 * The pure logic behind Tideline's data family (rows, stat tiles, meters,
 * tables and the resource timeline), kept apart from React so it is tested
 * directly. Spec: docs/design/tideline-data.md.
 */

/** A smooth-enough line through values, scaled into a `width × height` box. */
export function sparklinePath(
  values: readonly number[],
  width: number,
  height: number,
  inset = 2,
): { line: string; area: string } {
  if (values.length === 0) return { line: "", area: "" };
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  const points = values.map((value, index) => {
    const x = values.length > 1 ? index * step : width / 2;
    const y = inset + (1 - (value - min) / span) * (height - inset * 2);
    return [round(x), round(y)] as const;
  });
  const line = `M${points.map(([x, y]) => `${x},${y}`).join(" L")}`;
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const area = `${line} L${last[0]},${height} L${first[0]},${height} Z`;
  return { line, area };
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

export type DeltaDirection = "up" | "down" | "flat";

export interface DeltaWords {
  direction: DeltaDirection;
  /** What the tile shows: "+12%", "−3", "No change". */
  text: string;
  /** What a screen reader hears: "up 12% on last week". */
  spoken: string;
}

/**
 * Words for a change against a comparison period. `percent` shows the
 * change as a share of `previous`; a zero previous falls back to the count,
 * never "Infinity%".
 */
export function deltaWords(
  current: number,
  previous: number,
  options: { percent?: boolean; comparison?: string } = {},
): DeltaWords {
  const { percent = false, comparison = "last period" } = options;
  const diff = current - previous;
  if (diff === 0) {
    return {
      direction: "flat",
      text: "No change",
      spoken: `no change on ${comparison}`,
    };
  }
  const direction: DeltaDirection = diff > 0 ? "up" : "down";
  const asPercent = percent && previous !== 0;
  const magnitude = asPercent
    ? `${Math.round((Math.abs(diff) / Math.abs(previous)) * 100)}%`
    : Math.abs(diff).toLocaleString("en-US");
  const sign = diff > 0 ? "+" : "\u2212";
  return {
    direction,
    text: `${sign}${magnitude}`,
    spoken: `${direction} ${magnitude} on ${comparison}`,
  };
}

export type MeterState = "open" | "filling" | "full" | "over";

export interface MeterReading {
  /** 0 to 1, clamped, for the bar. */
  ratio: number;
  state: MeterState;
  /** "27 of 32", "Full", "2 over". */
  text: string;
  /** "27 of 32 spots taken". */
  spoken: string;
}

/**
 * How full something with a capacity is. `filling` starts at 80%, the point
 * where an operator usually acts. A capacity of zero or less is unknown,
 * not full: it reads as the count alone.
 */
export function meterReading(
  taken: number,
  capacity: number,
  unit = "spots",
): MeterReading {
  if (!(capacity > 0)) {
    return {
      ratio: 0,
      state: "open",
      text: `${taken}`,
      spoken: `${taken} ${unit} taken`,
    };
  }
  const ratio = Math.max(0, Math.min(1, taken / capacity));
  if (taken > capacity) {
    return {
      ratio: 1,
      state: "over",
      text: `${taken - capacity} over`,
      spoken: `${taken} of ${capacity} ${unit} taken, ${taken - capacity} over`,
    };
  }
  if (taken === capacity) {
    return {
      ratio: 1,
      state: "full",
      text: "Full",
      spoken: `full, ${capacity} of ${capacity} ${unit} taken`,
    };
  }
  return {
    ratio,
    state: ratio >= 0.8 ? "filling" : "open",
    text: `${taken} of ${capacity}`,
    spoken: `${taken} of ${capacity} ${unit} taken`,
  };
}

export type SortDirection = "ascending" | "descending";

export interface SortState {
  column: string;
  direction: SortDirection;
}

/**
 * The next sort after a header press: a new column starts ascending, the
 * same column flips, and a third press clears back to the given order.
 */
export function nextSort(
  current: SortState | null,
  column: string,
): SortState | null {
  if (!current || current.column !== column) {
    return { column, direction: "ascending" };
  }
  if (current.direction === "ascending") {
    return { column, direction: "descending" };
  }
  return null;
}

export type SortValue = string | number | Date | null | undefined;

/**
 * Rows sorted by a value. Stable; empty values always sink to the end in
 * either direction, because "no data" is never the first answer.
 */
export function sortRows<T>(
  rows: readonly T[],
  sort: SortState | null,
  valueOf: (row: T, column: string) => SortValue,
): T[] {
  if (!sort) return [...rows];
  const factor = sort.direction === "ascending" ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index, value: valueOf(row, sort.column) }))
    .sort((a, b) => {
      const aEmpty =
        a.value === null || a.value === undefined || a.value === "";
      const bEmpty =
        b.value === null || b.value === undefined || b.value === "";
      if (aEmpty || bEmpty) {
        if (aEmpty && bEmpty) return a.index - b.index;
        return aEmpty ? 1 : -1;
      }
      const order = compare(a.value, b.value);
      return order === 0 ? a.index - b.index : order * factor;
    })
    .map((entry) => entry.row);
}

function compare(a: SortValue, b: SortValue): number {
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "en", {
    numeric: true,
    sensitivity: "base",
  });
}

export type SelectionState = "none" | "some" | "all";

/** Whether the header checkbox is empty, mixed or checked. */
export function selectionState(
  visibleIds: readonly string[],
  selected: ReadonlySet<string>,
): SelectionState {
  if (visibleIds.length === 0) return "none";
  let count = 0;
  for (const id of visibleIds) if (selected.has(id)) count += 1;
  if (count === 0) return "none";
  return count === visibleIds.length ? "all" : "some";
}

/**
 * The header checkbox's press: selects every visible row unless all are
 * already selected, in which case it clears them. Rows selected on other
 * pages or filters stay as they were.
 */
export function toggleAll(
  visibleIds: readonly string[],
  selected: ReadonlySet<string>,
): Set<string> {
  const next = new Set(selected);
  const all = selectionState(visibleIds, selected) === "all";
  for (const id of visibleIds) {
    if (all) next.delete(id);
    else next.add(id);
  }
  return next;
}

/**
 * Shift-press range select: every visible row between the last pressed row
 * and this one takes this row's new state.
 */
export function toggleRange(
  visibleIds: readonly string[],
  selected: ReadonlySet<string>,
  anchorId: string | null,
  id: string,
  range: boolean,
): Set<string> {
  const next = new Set(selected);
  const on = !selected.has(id);
  const from = anchorId ? visibleIds.indexOf(anchorId) : -1;
  const to = visibleIds.indexOf(id);
  if (!range || from < 0 || to < 0) {
    if (on) next.add(id);
    else next.delete(id);
    return next;
  }
  const [start, end] = from < to ? [from, to] : [to, from];
  for (const rowId of visibleIds.slice(start, end + 1)) {
    if (on) next.add(rowId);
    else next.delete(rowId);
  }
  return next;
}

/** Minutes after midnight, the unit of the resource timeline. */
export type Minutes = number;

export interface TimelineBlockInput {
  id: string;
  resourceId: string;
  start: Minutes;
  end: Minutes;
}

export interface TimelinePlacement {
  id: string;
  /** Percent of the visible range from the left. */
  left: number;
  /** Percent of the visible range. */
  width: number;
  /** Starts before the visible range. */
  clippedStart: boolean;
  /** Ends after the visible range. */
  clippedEnd: boolean;
  /** Over by `now`. */
  past: boolean;
  /** `now` falls inside it. */
  current: boolean;
  /** Narrow enough that only the title fits. */
  compact: boolean;
}

/**
 * Where each block sits in a `[start, end)` window. Blocks wholly outside
 * the window are dropped; blocks that cross an edge are clipped and say so.
 * `compactBelow` is the share of the window under which a block shows its
 * title only (no faces, no detail).
 */
export function placeBlocks(
  blocks: readonly TimelineBlockInput[],
  window: { start: Minutes; end: Minutes },
  now: Minutes | null = null,
  compactBelow = 0.2,
): TimelinePlacement[] {
  const span = window.end - window.start;
  if (span <= 0) return [];
  return blocks
    .filter((block) => block.end > window.start && block.start < window.end)
    .map((block) => {
      const start = Math.max(block.start, window.start);
      const end = Math.min(block.end, window.end);
      return {
        id: block.id,
        left: ((start - window.start) / span) * 100,
        width: ((end - start) / span) * 100,
        clippedStart: block.start < window.start,
        clippedEnd: block.end > window.end,
        past: now !== null && block.end <= now,
        current: now !== null && block.start <= now && now < block.end,
        compact: (end - start) / span < compactBelow,
      };
    });
}

/** Percent from the left for the now line, or null outside the window. */
export function nowOffset(
  now: Minutes | null,
  window: { start: Minutes; end: Minutes },
): number | null {
  if (now === null || now < window.start || now > window.end) return null;
  return ((now - window.start) / (window.end - window.start)) * 100;
}

/** Whole hours inside the window, for the ruler. */
export function hourMarks(window: { start: Minutes; end: Minutes }): Minutes[] {
  const marks: Minutes[] = [];
  for (
    let minute = Math.ceil(window.start / 60) * 60;
    minute < window.end;
    minute += 60
  ) {
    marks.push(minute);
  }
  return marks;
}

/** "5 PM", "12 AM", "7:30 PM". */
export function clockLabel(minute: Minutes): string {
  const wrapped = ((Math.round(minute) % 1440) + 1440) % 1440;
  const hour = Math.floor(wrapped / 60);
  const mins = wrapped % 60;
  const suffix = hour >= 12 ? "PM" : "AM";
  const twelve = hour % 12 || 12;
  return mins === 0
    ? `${twelve} ${suffix}`
    : `${twelve}:${String(mins).padStart(2, "0")} ${suffix}`;
}
