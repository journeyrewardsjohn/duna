"use client";

import { createScanCapture, type ScannedPass } from "@duna/core";
import { useEffect, useRef } from "react";

function editing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

/**
 * Listens for a barcode scanner on the whole page (a scanner is a keyboard
 * that types the code and presses Enter). It answers only a Duna pass code
 * that arrived at scanner speed while nothing was being typed into: see
 * `createScanCapture`. Ordinary typing and shortcuts pass through untouched.
 */
export function useScanCapture(
  onScan: (scan: ScannedPass) => void,
  enabled = true,
): void {
  const handler = useRef(onScan);
  useEffect(() => {
    handler.current = onScan;
  }, [onScan]);

  useEffect(() => {
    if (!enabled) return;
    const capture = createScanCapture();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) {
        capture.reset();
        return;
      }
      // Someone is typing into a field: that is theirs.
      if (editing(event.target)) {
        capture.reset();
        return;
      }
      const ends = event.key === "Enter" || event.key === "Tab";
      // A scanner's Enter must not press whatever button has focus.
      if (ends && capture.inBurst(event.timeStamp)) {
        event.preventDefault();
        event.stopPropagation();
      }
      const scan = capture.press(event.key, event.timeStamp);
      if (scan) handler.current(scan);
    };
    const forget = () => capture.reset();
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("blur", forget);
    document.addEventListener("visibilitychange", forget);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("blur", forget);
      document.removeEventListener("visibilitychange", forget);
    };
  }, [enabled]);
}
