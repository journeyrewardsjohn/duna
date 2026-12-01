import { describe, expect, it } from "vitest";
import { PASS_CODE_STATIC_WINDOW, formatPassCode } from "./pass-code";
import { createScanCapture } from "./scan-capture";

const code = formatPassCode({
  key: "7ZK3M9QW2X4N8RTV5B6C0DEFGH",
  window: PASS_CODE_STATIC_WINDOW,
  signature: "A1B2C3D4E5F6G",
});
const legacy = `duna:member:v1:${"a1b2c3d4".repeat(8)}`;

/** Types `text` with `gap` ms between keys; answers the scans and the end time. */
function type(
  capture: ReturnType<typeof createScanCapture>,
  text: readonly string[],
  gap: number,
  from = 1_000,
) {
  const scans = [];
  let at = from;
  for (const key of text) {
    const scan = capture.press(key, at);
    if (scan) scans.push(scan);
    at += gap;
  }
  return { scans, at };
}

describe("scanner-speed keyboard capture", () => {
  it("captures a pass code typed at scanner speed and ended with Enter", () => {
    const capture = createScanCapture();
    expect(type(capture, [...code, "Enter"], 8).scans).toEqual([
      { format: "pass", code },
    ]);
    expect(capture.pending()).toBe(0);
  });

  it("captures a scanner that sends no Enter", () => {
    expect(type(createScanCapture(), [...code], 12).scans).toEqual([
      { format: "pass", code },
    ]);
  });

  it("ignores a scanner's prefix and suffix, Shift keys and Tab", () => {
    const keys = [
      "]",
      "Q",
      "1",
      ...code.split("").flatMap((c) => ["Shift", c]),
    ];
    expect(type(createScanCapture(), [...keys, "Tab"], 5).scans).toEqual([
      { format: "pass", code },
    ]);
  });

  it("captures the earlier credential on Enter", () => {
    expect(type(createScanCapture(), [...legacy, "Enter"], 10).scans).toEqual([
      { format: "member-v1", code: legacy },
    ]);
    // No fixed length, so without Enter it waits.
    expect(type(createScanCapture(), [...legacy], 10).scans).toEqual([]);
  });

  it("never captures a person typing the same characters", () => {
    // A fast typist: 90 ms a key.
    expect(type(createScanCapture(), [...code, "Enter"], 90).scans).toEqual([]);
  });

  it("never captures a code with one human pause in it", () => {
    const capture = createScanCapture();
    const first = type(capture, [...code.slice(0, 20)], 8);
    const rest = type(capture, [...code.slice(20), "Enter"], 8, first.at + 400);
    expect([...first.scans, ...rest.scans]).toEqual([]);
  });

  it("never captures ordinary fast keys or shortcuts", () => {
    const capture = createScanCapture();
    expect(type(capture, [..."hello world", "Enter"], 5).scans).toEqual([]);
    expect(type(capture, ["Meta", "k", "Escape", "/"], 5).scans).toEqual([]);
  });

  it("reads two passes in a row", () => {
    const capture = createScanCapture();
    const first = type(capture, [...code, "Enter"], 6);
    const second = type(capture, [...code, "Enter"], 6, first.at + 1_500);
    expect([...first.scans, ...second.scans]).toHaveLength(2);
  });

  it("an Enter that arrives late does not complete a scan", () => {
    const capture = createScanCapture();
    const typed = type(capture, [...legacy], 8);
    expect(capture.press("Enter", typed.at + 500)).toBeUndefined();
  });

  it("knows when an Enter belongs to a scan (so it must not press a button)", () => {
    const capture = createScanCapture();
    const typed = type(capture, [...code.slice(0, 12)], 8);
    expect(capture.inBurst(typed.at)).toBe(true);
    expect(capture.inBurst(typed.at + 400)).toBe(false);
    // The Enter a scanner sends straight after a complete code.
    const whole = type(capture, [...code.slice(12)], 8, typed.at);
    expect(whole.scans).toHaveLength(1);
    expect(capture.inBurst(whole.at)).toBe(true);
    expect(capture.inBurst(whole.at + 400)).toBe(false);
    capture.reset();
    // Fast keys that are not a pass keep their Enter.
    const macro = type(capture, [..."select all the rows"], 4);
    expect(capture.inBurst(macro.at)).toBe(false);
    capture.reset();
    type(capture, [..."ok"], 8);
    expect(capture.inBurst(1_020)).toBe(false);
  });

  it("forgets on reset", () => {
    const capture = createScanCapture();
    const half = type(capture, [...code.slice(0, 30)], 8);
    capture.reset();
    expect(type(capture, [...code.slice(30)], 8, half.at).scans).toEqual([]);
  });
});
