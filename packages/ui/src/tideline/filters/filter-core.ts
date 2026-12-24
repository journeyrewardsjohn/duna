/** Filter rules with no React in them (tested in `filter-core.test.ts`). */
import type { SelectOption } from "../select/select";

interface FilterShared {
  /** Stable id, unique in the bar. */
  id: string;
  /** What the filter narrows, like "Position". */
  label: string;
}

/** One value from a list, or none. */
export interface SelectFilter extends FilterShared {
  kind: "select";
  options: ReadonlyArray<SelectOption | string>;
  value: string | null;
  onValueChange: (value: string | null) => void;
  /** The option that means "no filter". Default: "Any". */
  anyLabel?: string;
  /**
   * Always holds a value, like a sort order: it has no "Any" option, is not
   * counted as a filter and is left alone by "Clear all".
   */
  always?: boolean;
}

/** Any number of values from a list. */
export interface MultiFilter extends FilterShared {
  kind: "multi";
  options: ReadonlyArray<SelectOption | string>;
  value: ReadonlyArray<string>;
  onValueChange: (value: string[]) => void;
}

/** On or off, like "Has film". */
export interface ToggleFilter extends FilterShared {
  kind: "toggle";
  value: boolean;
  onValueChange: (value: boolean) => void;
}

export type Filter = SelectFilter | MultiFilter | ToggleFilter;

/** One choice that is narrowing the list now. */
export interface ActiveFilter {
  /** Unique: the filter's id and the value. */
  key: string;
  label: string;
  value: string;
  remove: () => void;
}

export function toOptions(
  options: ReadonlyArray<SelectOption | string>,
): SelectOption[] {
  return options.map((option) =>
    typeof option === "string" ? { value: option, label: option } : option,
  );
}

/**
 * The picked values, in the bar's order. A toggle is left out: its own chip
 * already shows that it is on. A value its options no longer hold still
 * counts, shown as itself, so a filter can never narrow a list unseen.
 */
export function activeFilters(filters: ReadonlyArray<Filter>): ActiveFilter[] {
  return filters.flatMap((filter): ActiveFilter[] => {
    if (filter.kind === "toggle") return [];
    if (filter.kind === "select" && filter.always) return [];
    const options = toOptions(filter.options);
    const name = (value: string) =>
      options.find((option) => option.value === value)?.label ?? value;
    if (filter.kind === "select") {
      if (filter.value === null) return [];
      return [
        {
          key: `${filter.id}:${filter.value}`,
          label: filter.label,
          value: name(filter.value),
          remove: () => filter.onValueChange(null),
        },
      ];
    }
    return filter.value.map((value) => ({
      key: `${filter.id}:${value}`,
      label: filter.label,
      value: name(value),
      remove: () =>
        filter.onValueChange(filter.value.filter((item) => item !== value)),
    }));
  });
}

/** How many choices are narrowing the list, toggles included. */
export function countFilters(filters: ReadonlyArray<Filter>): number {
  return (
    activeFilters(filters).length +
    filters.filter((filter) => filter.kind === "toggle" && filter.value).length
  );
}

/** Turns every filter off. Sort orders and other `always` selects stay. */
export function clearFilters(filters: ReadonlyArray<Filter>): void {
  for (const filter of filters) {
    if (filter.kind === "toggle") {
      if (filter.value) filter.onValueChange(false);
    } else if (filter.kind === "multi") {
      if (filter.value.length > 0) filter.onValueChange([]);
    } else if (!filter.always && filter.value !== null) {
      filter.onValueChange(null);
    }
  }
}
