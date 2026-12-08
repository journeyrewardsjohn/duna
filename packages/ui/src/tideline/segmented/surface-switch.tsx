"use client";

/**
 * SurfaceSwitch (Brand Book 2.0, section 8): the two-option switch for a
 * choice that changes the whole view, Indoor or Beach. An ink net line runs
 * through the track and stands 7 px past it top and bottom; the selection
 * is a crest, flat against the net (4 px) and round on the outside (22 px),
 * and it mirrors as it Crosses to the other side. Use `Segmented` for every
 * other choice of views.
 *
 * One radio group of two: one tab stop; arrows, Home and End move the
 * choice; Space and Enter select. Under reduced motion the crest moves
 * without travel (the Cross token fade).
 */
import { type ReactNode, useRef } from "react";
import { cx } from "../base/cx";
import { Icon, type IconName } from "../base/icons";
import { surfaceSide, surfaceSwitchKey } from "./surface-switch-core";

export interface SurfaceSwitchOption<Value extends string = string> {
  value: Value;
  label: ReactNode;
  /** A glyph from the icon set, 20 px; `indoor` and `beach` by default for those values. */
  icon?: IconName | null;
}

export interface SurfaceSwitchProps<Value extends string = string> {
  /** Exactly two options, start side first. */
  options: readonly [SurfaceSwitchOption<Value>, SurfaceSwitchOption<Value>];
  value: Value;
  onChange: (value: Value) => void;
  /** Names the group, like "Beach or indoor". */
  "aria-label"?: string;
  "aria-labelledby"?: string;
  /** Fills its container's width. */
  block?: boolean;
  className?: string;
}

const DEFAULT_ICONS: Readonly<Record<string, IconName>> = {
  indoor: "indoor",
  beach: "beach",
};

export function SurfaceSwitch<Value extends string = string>({
  options,
  value,
  onChange,
  block = false,
  className,
  ...labelling
}: SurfaceSwitchProps<Value>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const chosen = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const choose = (index: number) => {
    const option = options[index];
    if (!option) return;
    if (option.value !== value) onChange(option.value);
    refs.current[index]?.focus();
  };
  return (
    <div
      {...labelling}
      className={cx("td-surfsw", block && "td-surfsw--block", className)}
      data-side={surfaceSide(chosen)}
      role="radiogroup"
    >
      <span aria-hidden="true" className="td-surfsw__crest" />
      <span aria-hidden="true" className="td-surfsw__net" />
      {options.map((option, index) => {
        const checked = index === chosen;
        const icon =
          option.icon === null
            ? null
            : (option.icon ?? DEFAULT_ICONS[option.value]);
        return (
          <button
            aria-checked={checked}
            className="td-surfsw__opt"
            data-checked={checked ? "" : undefined}
            key={option.value}
            onClick={() => choose(index)}
            onKeyDown={(event) => {
              const target = event.currentTarget as Element | undefined;
              const direction =
                typeof Element !== "undefined" &&
                target instanceof Element &&
                getComputedStyle(target).direction === "rtl"
                  ? "rtl"
                  : "ltr";
              const next = surfaceSwitchKey(
                event.key,
                index,
                options.length,
                direction,
              );
              if (next === null) return;
              event.preventDefault();
              choose(next);
            }}
            ref={(element) => {
              refs.current[index] = element;
            }}
            role="radio"
            tabIndex={checked ? 0 : -1}
            type="button"
          >
            {icon ? <Icon name={icon} size="control" /> : null}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
