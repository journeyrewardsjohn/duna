import { describe, expect, it } from "vitest";
import { asksBeforeClosing, mayDismiss } from "./dialog-core";

const state = (
  over: Partial<Parameters<typeof mayDismiss>[0]> = {},
): Parameters<typeof mayDismiss>[0] => ({
  dismissible: true,
  holdsInput: undefined,
  changed: false,
  ...over,
});

describe("the unsaved-input rule", () => {
  it("lets an untouched dialog close by swipe, outside press and Escape", () => {
    expect(mayDismiss(state())).toBe(true);
  });

  it("holds a dialog from the first change to a field inside it", () => {
    expect(mayDismiss(state({ changed: true }))).toBe(false);
  });

  it("lets the screen say when it holds input", () => {
    expect(mayDismiss(state({ holdsInput: true }))).toBe(false);
    // A filter sheet: its fields change, but nothing is lost by closing.
    expect(mayDismiss(state({ holdsInput: false, changed: true }))).toBe(true);
  });

  it("keeps the caller's own refusal", () => {
    expect(mayDismiss(state({ dismissible: false }))).toBe(false);
    expect(
      asksBeforeClosing(
        state({ dismissible: false, changed: true }),
        "escape-key",
      ),
    ).toBe(false);
  });

  it("asks before closing on Escape, an outside press and back, never on a swipe", () => {
    const held = state({ changed: true });
    expect(asksBeforeClosing(held, "escape-key")).toBe(true);
    expect(asksBeforeClosing(held, "outside-press")).toBe(true);
    expect(asksBeforeClosing(held, "back")).toBe(true);
    expect(asksBeforeClosing(held, "swipe")).toBe(false);
    expect(asksBeforeClosing(state(), "escape-key")).toBe(false);
  });
});
