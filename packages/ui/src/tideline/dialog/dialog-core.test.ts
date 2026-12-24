import { describe, expect, it } from "vitest";
import { asksBeforeClosing, createDragWatch, mayDismiss } from "./dialog-core";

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

describe("a sheet that leaves on its own", () => {
  it("is not a swipe when nobody has touched it, or only tapped", () => {
    const watch = createDragWatch();
    expect(watch.leftByItself("swipe")).toBe(true);
    watch.see({ type: "touchstart" });
    watch.see({ type: "pointermove", buttons: 0 });
    expect(watch.leftByItself("swipe")).toBe(true);
  });

  it("is a swipe after a drag, until the next press", () => {
    const watch = createDragWatch();
    watch.see({ type: "touchstart" });
    watch.see({ type: "touchmove" });
    expect(watch.leftByItself("swipe")).toBe(false);
    watch.see({ type: "pointerdown", buttons: 1 });
    expect(watch.leftByItself("swipe")).toBe(true);
    watch.see({ type: "pointermove", buttons: 1 });
    expect(watch.leftByItself("swipe")).toBe(false);
  });

  it("never holds back Escape, an outside press or a button", () => {
    const watch = createDragWatch();
    expect(watch.leftByItself("escape-key")).toBe(false);
    expect(watch.leftByItself("outside-press")).toBe(false);
  });
});
