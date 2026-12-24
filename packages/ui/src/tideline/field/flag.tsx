import type { CSSProperties } from "react";
import { flagCell } from "./phone-flags";

/** A country's flag. Decoration: the country's name is always beside it. */
export function Flag({ country }: { readonly country: string }) {
  const cell = flagCell(country);
  return (
    <span
      aria-hidden="true"
      className="td-phone__flag"
      style={
        cell
          ? ({ "--td-flag-x": cell.x, "--td-flag-y": cell.y } as CSSProperties)
          : undefined
      }
    >
      {cell ? null : country}
    </span>
  );
}

/** Opens the list with the chosen country in the middle, once it has its size. */
export function showChosen(list: HTMLElement | null) {
  if (!list) return;
  requestAnimationFrame(() => {
    const chosen = list.querySelector('[aria-selected="true"]');
    if (!chosen) return;
    const row = chosen.getBoundingClientRect();
    const box = list.getBoundingClientRect();
    list.scrollTop += row.top - box.top - (box.height - row.height) / 2;
  });
}
