"use client";

import { type KeyboardEvent, type ReactNode, useState } from "react";
import { cx } from "../base/cx";
import { Icon, type IconName } from "../base/icons";
import { highlightParts, stepActive } from "./find-model";

/** One row: a club, a court, a place, Near me, Anywhere, a recent search. */
export interface Suggestion {
  id: string;
  title: string;
  /** Area and kind: "Springville, UT · 4 sand courts". */
  detail?: ReactNode;
  /** Right column: "11 this week". */
  meta?: ReactNode;
  /** Something happening now ("Playing now"); the only use of the live colour. */
  live?: ReactNode;
  /** The leading mark: `SuggestMark`. */
  mark: ReactNode;
}

export interface SuggestionGroup {
  id: string;
  /** Small uppercase heading; leave out for the first, unlabelled rows. */
  label?: string;
  options: Suggestion[];
}

export interface SuggestListProps {
  /** The listbox id; the input's `aria-controls` points at it. */
  id: string;
  label: string;
  groups: SuggestionGroup[];
  /** The typed text, set apart in each title. */
  query?: string;
  activeId?: string | null;
  onPick: (option: Suggestion) => void;
  onPoint?: (id: string) => void;
  /** Shown when every group is empty. */
  empty?: ReactNode;
  className?: string;
}

/** The DOM id of an option, for `aria-activedescendant`. */
export function suggestionDomId(listId: string, optionId: string): string {
  return `${listId}-${optionId}`;
}

/**
 * The grouped list under a Where field: one listbox, groups with small
 * headings, a leading mark, the typed part set apart, and a meta column for
 * real supply ("11 this week"). Drive it from the input with `useSuggest`.
 */
export function SuggestList({
  id,
  label,
  groups,
  query = "",
  activeId,
  onPick,
  onPoint,
  empty,
  className,
}: SuggestListProps) {
  const filled = groups.filter((group) => group.options.length > 0);
  return (
    <div
      aria-label={label}
      className={cx("td-suggest", className)}
      id={id}
      role="listbox"
    >
      {filled.length === 0 && empty ? (
        <div className="td-suggest__empty">{empty}</div>
      ) : null}
      {filled.map((group) => (
        <div
          aria-labelledby={group.label ? `${id}-${group.id}` : undefined}
          className="td-suggest__group"
          key={group.id}
          role="group"
        >
          {group.label ? (
            <p className="td-suggest__label" id={`${id}-${group.id}`}>
              {group.label}
            </p>
          ) : null}
          {group.options.map((option) => (
            <div
              aria-selected={option.id === activeId}
              className="td-suggest__option"
              data-active={option.id === activeId ? "" : undefined}
              id={suggestionDomId(id, option.id)}
              key={option.id}
              onClick={() => onPick(option)}
              onPointerMove={() => onPoint?.(option.id)}
              role="option"
              tabIndex={-1}
            >
              {option.mark}
              <span className="td-suggest__text">
                <span className="td-suggest__title">
                  {highlightParts(option.title, query).map((part, i) =>
                    part.match ? (
                      <mark key={i}>{part.text}</mark>
                    ) : (
                      <span key={i}>{part.text}</span>
                    ),
                  )}
                </span>
                {option.detail ? (
                  <span className="td-suggest__detail">{option.detail}</span>
                ) : null}
              </span>
              {option.live || option.meta ? (
                <span className="td-suggest__meta">
                  {option.live ? (
                    <span className="td-suggest__live">{option.live}</span>
                  ) : null}
                  {option.meta}
                </span>
              ) : null}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * The leading mark of a suggestion: a 20px icon in a hairline tile, or a
 * club's two-character Jost monogram on the club's colour (`fill`).
 */
export function SuggestMark({
  icon,
  monogram,
  fill,
}: {
  icon?: IconName;
  monogram?: string;
  /** The club's own colour for its monogram. Defaults to Dune. */
  fill?: string;
}) {
  if (monogram) {
    return (
      <span
        aria-hidden="true"
        className="td-suggest__mark td-suggest__mark--club"
        style={fill ? { background: fill } : undefined}
      >
        {monogram.slice(0, 2)}
      </span>
    );
  }
  return (
    <span aria-hidden="true" className="td-suggest__mark">
      <Icon name={icon ?? "pin"} size="control" />
    </span>
  );
}

/**
 * Keyboard for a combobox over `SuggestList`: arrows, Home and End move the
 * active option, Enter picks it. Spread `inputProps` on the input.
 */
export function useSuggest(
  listId: string,
  options: readonly Suggestion[],
  onPick: (option: Suggestion) => void,
) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const index = options.findIndex((option) => option.id === activeId);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (
      event.key === "ArrowDown" ||
      event.key === "ArrowUp" ||
      ((event.key === "Home" || event.key === "End") && index >= 0)
    ) {
      event.preventDefault();
      const next = stepActive(index, options.length, event.key);
      const option = options[next];
      setActiveId(option?.id ?? null);
      document
        .getElementById(suggestionDomId(listId, option?.id ?? ""))
        ?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && index >= 0) {
      const option = options[index];
      if (option) {
        event.preventDefault();
        onPick(option);
      }
    }
  };
  return {
    activeId: index >= 0 ? activeId : null,
    setActiveId,
    inputProps: {
      role: "combobox" as const,
      "aria-controls": listId,
      "aria-autocomplete": "list" as const,
      "aria-activedescendant":
        index >= 0 && activeId ? suggestionDomId(listId, activeId) : undefined,
      onKeyDown,
    },
  };
}
