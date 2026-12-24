"use client";

import {
  Select as UiSelect,
  SelectContent as UiSelectContent,
  SelectEmpty as UiSelectEmpty,
  SelectInput as UiSelectInput,
  SelectItem as UiSelectItem,
  SelectItemIndicator as UiSelectItemIndicator,
  SelectList as UiSelectList,
  SelectTrigger as UiSelectTrigger,
} from "@ui-sdk/react/select";
import { type ReactNode, useRef } from "react";
import { cx } from "../base/cx";
import { Icon } from "../base/icons";
import { SearchField, type SearchFieldProps } from "../search/search-field";
import { Segmented } from "../segmented/segmented";
import { FilterChip } from "../surfaces/surfaces";
import {
  activeFilters,
  clearFilters,
  countFilters,
  type Filter,
  type MultiFilter,
  type SelectFilter,
  toOptions,
} from "./filter-core";

/** Lists longer than this get a search box in their popup. */
const SEARCH_FROM = 9;
/** Stands for "no filter" in a list, where a value is always text. */
const ANY = "";

export interface FilterBarView {
  value: string;
  label: string;
  count?: number;
  disabled?: boolean;
}

export interface FilterBarProps {
  /** Names the bar for screen readers, like "Filter players". */
  label: string;
  /** The lists a person switches between, with counts. */
  views?: {
    /** Names the switch, like "Lists". */
    label: string;
    value: string;
    onValueChange: (value: string) => void;
    options: ReadonlyArray<FilterBarView>;
  };
  /**
   * The search box. It fetches nothing: pass `query`, `setQuery` and `status`
   * from `useAsyncSearch`, or debounce the value with `useDebouncedValue`.
   */
  search?: Omit<SearchFieldProps, "children" | "className">;
  filters?: ReadonlyArray<Filter>;
  /**
   * Runs instead of turning each filter off in turn. Use it when the filters
   * live in one place, like the address, and must change together.
   */
  onClear?: () => void;
  /** What the filters leave, like "24 players". Announced as it changes. */
  result?: ReactNode;
  /** Actions at the end of the bar, like Export. */
  actions?: ReactNode;
  messages?: Partial<FilterBarMessages>;
  className?: string;
}

export interface FilterBarMessages {
  clear: string;
  remove: (label: string, value: string) => string;
  searchOptions: (label: string) => string;
  noOptions: string;
}

const defaultMessages: FilterBarMessages = {
  clear: "Clear all",
  remove: (label, value) => `Remove ${label}: ${value}`,
  searchOptions: (label) => `Search ${label.toLocaleLowerCase()}`,
  noOptions: "No matches",
};

/** A filter that opens a list: its name, then what is picked. */
function ListFilter({
  filter,
  text,
}: {
  readonly filter: SelectFilter | MultiFilter;
  readonly text: FilterBarMessages;
}) {
  const options = toOptions(filter.options);
  const multi = filter.kind === "multi";
  const items =
    multi || filter.always
      ? options
      : [{ value: ANY, label: filter.anyLabel ?? "Any" }, ...options];
  const picked = multi ? filter.value : [filter.value ?? ANY];
  const names = picked
    .filter((value) => value !== ANY)
    .map((value) => options.find((o) => o.value === value)?.label ?? value);
  const active =
    names.length > 0 && !(filter.kind === "select" && filter.always);
  const shown = names.length > 1 ? String(names.length) : names[0];
  const searchable = options.length >= SEARCH_FROM;

  const popup = (
    <>
      <UiSelectTrigger
        aria-label={
          names.length > 0
            ? `${filter.label}: ${names.join(", ")}`
            : filter.label
        }
        className="td-chip td-chip--taxonomy td-chip--filter td-filters__list"
        data-active={active ? "" : undefined}
      >
        <span>{filter.label}</span>
        {shown ? <span className="td-filters__value">{shown}</span> : null}
        <Icon className="td-select__chevron" name="chevron-down" size="sm" />
      </UiSelectTrigger>
      <UiSelectContent className="td-popup td-listbox" sideOffset={8}>
        {searchable ? (
          <UiSelectInput
            aria-label={text.searchOptions(filter.label)}
            autoComplete="off"
            className="td-input td-filters__find"
            placeholder={text.searchOptions(filter.label)}
          />
        ) : null}
        <UiSelectList className="td-listbox__list">
          {(state) =>
            (state.items as typeof items).map((item) => (
              <UiSelectItem
                className="td-option"
                disabled={item.disabled}
                key={item.value}
                value={item.value}
              >
                <span className="td-option__label">{item.label}</span>
                <UiSelectItemIndicator className="td-option__check">
                  <Icon name="check" />
                </UiSelectItemIndicator>
              </UiSelectItem>
            ))
          }
        </UiSelectList>
        {searchable ? (
          <UiSelectEmpty className="td-listbox__empty">
            {text.noOptions}
          </UiSelectEmpty>
        ) : null}
      </UiSelectContent>
    </>
  );

  return multi ? (
    <UiSelect<string, true>
      items={items}
      multiple
      onValueChange={(next) => filter.onValueChange([...next])}
      value={[...filter.value]}
    >
      {popup}
    </UiSelect>
  ) : (
    <UiSelect<string, false>
      items={items}
      onValueChange={(next) => filter.onValueChange(next || null)}
      value={filter.value ?? (filter.always ? null : ANY)}
    >
      {popup}
    </UiSelect>
  );
}

/**
 * Narrows a list: views with counts, a search box, filters that open lists,
 * toggles, and what is on now with a way to turn off one or all of it. It
 * holds no state and fetches nothing. Built on UI SDK Select, Segmented
 * Control, Toggle and Input.
 */
export function FilterBar({
  label,
  views,
  search,
  filters = [],
  onClear,
  result,
  actions,
  messages,
  className,
}: FilterBarProps) {
  const root = useRef<HTMLDivElement>(null);
  const text = { ...defaultMessages, ...messages };
  const active = activeFilters(filters);
  const count = countFilters(filters);

  /** Keeps keyboard focus in the bar when the pressed button goes away. */
  const refocus = (index: number) => {
    requestAnimationFrame(() => {
      const chips =
        root.current?.querySelectorAll<HTMLElement>("[data-filter-chip]");
      const next =
        chips?.[Math.min(index, chips.length - 1)] ??
        root.current?.querySelector<HTMLElement>(
          ".td-filters__controls button",
        );
      next?.focus();
    });
  };

  return (
    <div
      aria-label={label}
      className={cx("td-filters", className)}
      ref={root}
      role="group"
    >
      {views || actions ? (
        <div className="td-filters__top">
          {views ? (
            <div className="td-filters__views">
              <Segmented
                aria-label={views.label}
                onValueChange={(next) => {
                  if (next) views.onValueChange(next);
                }}
                options={views.options}
                value={views.value}
              />
            </div>
          ) : null}
          {actions ? (
            <div className="td-filters__actions">{actions}</div>
          ) : null}
        </div>
      ) : null}
      {search || filters.length > 0 ? (
        <div className="td-filters__bar">
          {search ? (
            <SearchField className="td-filters__search" {...search} />
          ) : null}
          {filters.length > 0 ? (
            <div className="td-filters__controls">
              {filters.map((filter) =>
                filter.kind === "toggle" ? (
                  <FilterChip
                    key={filter.id}
                    onPressedChange={(pressed) => filter.onValueChange(pressed)}
                    pressed={filter.value}
                  >
                    {filter.label}
                  </FilterChip>
                ) : (
                  <ListFilter filter={filter} key={filter.id} text={text} />
                ),
              )}
            </div>
          ) : null}
        </div>
      ) : null}
      {count > 0 || result ? (
        <div className="td-filters__now">
          {result ? (
            <p className="td-filters__result" role="status">
              {result}
            </p>
          ) : null}
          {active.map((item, index) => (
            <button
              aria-label={text.remove(item.label, item.value)}
              className="td-filters__chip"
              data-filter-chip=""
              key={item.key}
              onClick={() => {
                item.remove();
                refocus(index);
              }}
              type="button"
            >
              <span className="td-filters__chiplabel">{item.label}</span>
              {item.value}
              <Icon name="close" size="sm" />
            </button>
          ))}
          {count > 0 ? (
            <button
              className="td-filters__clear"
              onClick={() => {
                if (onClear) onClear();
                else clearFilters(filters);
                refocus(0);
              }}
              type="button"
            >
              {text.clear}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
