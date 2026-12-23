"use client";

import { type ReactNode, useMemo, useRef, useState } from "react";
import { cx } from "../base/cx";
import { Icon } from "../base/icons";
import {
  nextSort,
  selectionState,
  type SortState,
  type SortValue,
  sortRows,
  toggleAll,
  toggleRange,
} from "./data-core";

export interface DataColumn<T> {
  id: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  /** Makes the header a sort button. */
  sortValue?: (row: T) => SortValue;
  /** Numbers and money align right and use tabular figures. */
  align?: "start" | "end";
  /** A CSS width: "40%", "140px". */
  width?: string;
  /** Hidden under 760px. The first column never hides. */
  hideOnPhone?: boolean;
}

export interface DataTableProps<T> {
  /** Names the table: "Members". */
  label: string;
  columns: ReadonlyArray<DataColumn<T>>;
  rows: readonly T[];
  rowId: (row: T) => string;
  /** Opens a row (the person, the booking). The first cell becomes its link. */
  onOpen?: (row: T) => void;
  /** Adds a checkbox column. Shift-press selects a range. */
  selectable?: boolean;
  selected?: ReadonlySet<string>;
  onSelectedChange?: (selected: Set<string>) => void;
  /** What can be done to the selection, shown in the bar that appears. */
  bulkActions?: (selected: ReadonlySet<string>) => ReactNode;
  sort?: SortState | null;
  onSortChange?: (sort: SortState | null) => void;
  defaultSort?: SortState | null;
  /** Shown in place of the body when there are no rows. */
  empty?: ReactNode;
  density?: "comfortable" | "compact";
  className?: string;
}

/**
 * HQ's table: a real `<table>` with a sticky header, sortable columns
 * (`aria-sort`), optional selection with shift-range and a bulk bar, and an
 * empty state in the body. Rows are 56px (48px compact); numbers align
 * right in tabular figures. On phones low-priority columns hide and the
 * table scrolls sideways inside its card, never the page.
 */
export function DataTable<T>({
  label,
  columns,
  rows,
  rowId,
  onOpen,
  selectable = false,
  selected: selectedProp,
  onSelectedChange,
  bulkActions,
  sort: sortProp,
  onSortChange,
  defaultSort = null,
  empty,
  density = "comfortable",
  className,
}: DataTableProps<T>) {
  const [sortLocal, setSortLocal] = useState<SortState | null>(defaultSort);
  const sort = sortProp === undefined ? sortLocal : sortProp;
  const setSort = (next: SortState | null) => {
    if (sortProp === undefined) setSortLocal(next);
    onSortChange?.(next);
  };
  const [selectedLocal, setSelectedLocal] = useState<Set<string>>(new Set());
  const selected = selectedProp ?? selectedLocal;
  const setSelected = (next: Set<string>) => {
    if (selectedProp === undefined) setSelectedLocal(next);
    onSelectedChange?.(next);
  };
  const anchor = useRef<string | null>(null);

  const sorted = useMemo(
    () =>
      sortRows(rows, sort, (row, column) =>
        columns.find((c) => c.id === column)?.sortValue?.(row),
      ),
    [rows, sort, columns],
  );
  const ids = sorted.map(rowId);
  const allState = selectionState(ids, selected);
  const count = ids.filter((id) => selected.has(id)).length;

  return (
    <div className={cx("td-table", `td-table--${density}`, className)}>
      {selectable && count > 0 ? (
        <div aria-live="polite" className="td-table__bulk" role="status">
          <span className="td-table__bulk-count">{count} selected</span>
          <span className="td-table__bulk-actions">
            {bulkActions?.(selected)}
          </span>
          <button
            className="td-table__bulk-clear"
            onClick={() => setSelected(new Set())}
            type="button"
          >
            Clear
          </button>
        </div>
      ) : null}
      <div className="td-table__scroll">
        <table aria-label={label}>
          <thead>
            <tr>
              {selectable ? (
                <th className="td-table__check" scope="col">
                  <input
                    aria-label={
                      allState === "all" ? "Clear all rows" : "Select all rows"
                    }
                    checked={allState === "all"}
                    onChange={() => setSelected(toggleAll(ids, selected))}
                    ref={(node) => {
                      if (node) node.indeterminate = allState === "some";
                    }}
                    type="checkbox"
                  />
                </th>
              ) : null}
              {columns.map((column) => {
                const active = sort?.column === column.id ? sort : null;
                return (
                  <th
                    aria-sort={active ? active.direction : undefined}
                    className={cx(
                      column.align === "end" && "td-table__end",
                      column.hideOnPhone && "td-table__phone-hide",
                    )}
                    key={column.id}
                    scope="col"
                    style={column.width ? { width: column.width } : undefined}
                  >
                    {column.sortValue ? (
                      <button
                        className="td-table__sort"
                        onClick={() =>
                          setSort(nextSort(sort ?? null, column.id))
                        }
                        type="button"
                      >
                        {column.header}
                        <span
                          aria-hidden="true"
                          className={cx(
                            "td-table__sort-mark",
                            active &&
                              `td-table__sort-mark--${active.direction}`,
                          )}
                        >
                          <Icon name="chevron-down" size="chip" />
                        </span>
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 ? (
              <tr>
                <td
                  className="td-table__empty"
                  colSpan={columns.length + (selectable ? 1 : 0)}
                >
                  {empty ?? "Nothing here yet."}
                </td>
              </tr>
            ) : (
              sorted.map((row) => {
                const id = rowId(row);
                const isSelected = selected.has(id);
                return (
                  <tr
                    aria-selected={selectable ? isSelected : undefined}
                    className={cx(
                      isSelected && "td-table__row--selected",
                      onOpen && "td-table__row--opens",
                    )}
                    key={id}
                    onClick={
                      onOpen
                        ? (event) => {
                            const target = event.target as HTMLElement;
                            if (target.closest("button, a, input, label"))
                              return;
                            onOpen(row);
                          }
                        : undefined
                    }
                  >
                    {selectable ? (
                      <td className="td-table__check">
                        <input
                          aria-label="Select row"
                          checked={isSelected}
                          onChange={() => undefined}
                          onClick={(event) => {
                            setSelected(
                              toggleRange(
                                ids,
                                selected,
                                anchor.current,
                                id,
                                event.shiftKey,
                              ),
                            );
                            anchor.current = id;
                          }}
                          type="checkbox"
                        />
                      </td>
                    ) : null}
                    {columns.map((column, index) => (
                      <td
                        className={cx(
                          column.align === "end" && "td-table__end",
                          column.hideOnPhone && "td-table__phone-hide",
                        )}
                        key={column.id}
                      >
                        {index === 0 && onOpen ? (
                          <button
                            className="td-table__open"
                            onClick={() => onOpen(row)}
                            type="button"
                          >
                            {column.cell(row)}
                          </button>
                        ) : (
                          column.cell(row)
                        )}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
