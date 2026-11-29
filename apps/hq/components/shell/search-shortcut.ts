"use client";

import { useEffect } from "react";

/**
 * Cmd K and Ctrl K open HQ's search on every platform (people on Windows
 * and Linux press Ctrl, Mac users Cmd, and either works everywhere), even
 * while focus is in a panel. Runs before the library's own `mod+k` binding,
 * which knows only one of the two per platform, so the palette opens once.
 */
export function useSearchShortcut(open: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault();
        event.stopPropagation();
        open();
      }
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () =>
      window.removeEventListener("keydown", onKey, { capture: true });
  }, [open]);
}
