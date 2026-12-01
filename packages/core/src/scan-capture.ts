/**
 * Telling a barcode scanner from a person typing (docs/product/check-in.md,
 * "Scanner input").
 *
 * A USB or Bluetooth scanner is a keyboard: it types the code and usually
 * presses Enter. This is the pure half of the listener HQ mounts on the
 * page. Feed it every key press with its time; it answers a scan only when
 * BOTH hold:
 *
 * - the characters contain a Duna pass code (`findPassCode`), and
 * - every character of that code arrived within `maxGapMs` of the one
 *   before it. Scanners send a character every 1 to 30 ms; nobody types 40
 *   random characters without one pause longer than 50 ms.
 *
 * So ordinary typing, shortcuts and a person slowly keying a code are never
 * captured. Prefixes and suffixes a scanner adds are ignored, and a scanner
 * that sends no Enter still works: the fixed-length code completes the scan.
 */
import { findPassCode, PASS_CODE_LENGTH, type ScannedPass } from "./pass-code";

export interface ScanCaptureOptions {
  /** Longest pause between two characters of one scan. Default 50 ms. */
  readonly maxGapMs?: number;
  /** Longest burst kept (prefix + code + suffix). Default 220 characters. */
  readonly maxLength?: number;
}

export interface ScanCapture {
  /**
   * One key press. `key` is `KeyboardEvent.key`; `at` is its time in ms
   * (`event.timeStamp`). Answers the scan when this key completes one.
   */
  readonly press: (key: string, at: number) => ScannedPass | undefined;
  /** Forget what was typed (focus moved, the page hid). */
  readonly reset: () => void;
  /** Characters of the burst in progress (for a "reading…" hint). */
  readonly pending: () => number;
  /**
   * Whether a key at `at` belongs to a burst already under way. The page
   * uses it to stop a scanner's Enter from pressing whatever button has
   * focus.
   */
  readonly inBurst: (at: number) => boolean;
}

const TERMINATORS = new Set(["Enter", "Tab"]);
/** How either code format begins. */
const PASS_START = /DP1|duna:m/i;

export function createScanCapture(
  options: ScanCaptureOptions = {},
): ScanCapture {
  const maxGapMs = options.maxGapMs ?? 50;
  const maxLength = options.maxLength ?? 220;
  let burst = "";
  let last = Number.NEGATIVE_INFINITY;
  /** When the last scan completed: its trailing Enter is part of it. */
  let completed = Number.NEGATIVE_INFINITY;

  const reset = () => {
    burst = "";
    last = Number.NEGATIVE_INFINITY;
    completed = Number.NEGATIVE_INFINITY;
  };

  const take = (): ScannedPass | undefined => {
    const found = findPassCode(burst);
    if (found) reset();
    return found;
  };

  return {
    reset,
    pending: () => burst.length,
    inBurst: (at) =>
      // Only a burst that has started like a pass: fast keys that are not
      // one (a test typing, a macro) keep their Enter.
      (burst.length >= 6 && at - last <= maxGapMs && PASS_START.test(burst)) ||
      at - completed <= maxGapMs,
    press(key, at) {
      const fast = at - last <= maxGapMs;
      if (TERMINATORS.has(key)) {
        // Enter ends a scan only when it arrives at scanner speed too.
        const found = fast ? take() : undefined;
        reset();
        return found;
      }
      // Shift, Control, arrows and the like: not characters. A scanner sends
      // Shift before capitals, so they must not break the burst.
      if (key.length !== 1) return undefined;
      if (!fast) burst = "";
      last = at;
      burst = (burst + key).slice(-maxLength);
      // A scanner with no Enter: the fixed-length code completes the scan.
      // The earlier credential has no fixed length, so it waits for Enter.
      if (burst.length < PASS_CODE_LENGTH) return undefined;
      const found = findPassCode(burst);
      if (found?.format !== "pass") return undefined;
      reset();
      completed = at;
      return found;
    },
  };
}
