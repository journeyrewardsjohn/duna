"use client";

import type { ReactNode } from "react";
import { cx } from "../base/cx";
import { Icon, type IconName } from "../base/icons";

export interface ChoiceTile {
  id: string;
  label: string;
  icon: IconName;
  /** Real supply under the label: "42 coming up". */
  meta?: ReactNode;
}

export interface ChoiceTilesProps {
  label: string;
  tiles: ChoiceTile[];
  /** The chosen ids. None chosen means everything. */
  value: readonly string[];
  onChange: (value: string[]) => void;
  className?: string;
}

/**
 * Several kinds at once (What: open games, clinics, leagues…): toggle tiles
 * in one compact row each: a 20px icon, the label and live supply. Each tile
 * is a toggle button; a chosen tile takes a 2px ink ring and a check. None
 * chosen means all.
 */
export function ChoiceTiles({
  label,
  tiles,
  value,
  onChange,
  className,
}: ChoiceTilesProps) {
  return (
    <div aria-label={label} className={cx("td-tiles", className)} role="group">
      {tiles.map((tile) => {
        const on = value.includes(tile.id);
        return (
          <button
            aria-pressed={on}
            className="td-tiles__tile"
            key={tile.id}
            onClick={() =>
              onChange(
                on ? value.filter((id) => id !== tile.id) : [...value, tile.id],
              )
            }
            type="button"
          >
            <Icon name={tile.icon} size="control" />
            <span className="td-tiles__label">{tile.label}</span>
            {tile.meta ? (
              <span className="td-tiles__meta">{tile.meta}</span>
            ) : null}
            <span aria-hidden="true" className="td-tiles__check">
              <Icon name="check" size="chip" />
            </span>
          </button>
        );
      })}
    </div>
  );
}
