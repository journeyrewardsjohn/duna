import { createElement } from "react";
import { act } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { HapticsProvider, type HapticsAdapter } from "../motion/haptics";
import { render } from "../test-support/render";
import { BackControl, CloseControl, SheetTopRow, backLabel } from "./index";

const adapter = (): HapticsAdapter => ({
  selection: vi.fn(),
  impact: vi.fn(),
  notification: vi.fn(),
});

const withHaptics = (haptics: HapticsAdapter, child: React.ReactElement) =>
  createElement(HapticsProvider, { adapter: haptics }, child);

/** The button (the node that carries the role and the press) with a testID. */
const pressable = (renderer: ReturnType<typeof render>, testID: string) =>
  renderer.root.findAll(
    (node) =>
      node.props.testID === testID &&
      node.props.accessibilityRole === "button" &&
      typeof node.props.onPress === "function",
  )[0]!;

describe("the one back and close control", () => {
  it("names the place Back returns to", () => {
    expect(backLabel("Event day")).toBe("Back to Event day");
    expect(backLabel("  Today ")).toBe("Back to Today");
    expect(backLabel("")).toBe("Back");
  });

  it("Back says where it goes, gives one light haptic and goes there", () => {
    const haptics = adapter();
    const onPress = vi.fn();
    const renderer = render(
      withHaptics(
        haptics,
        createElement(BackControl, { to: "Schedule", onPress }),
      ),
    );
    const back = pressable(renderer, "nav-back");
    expect(back.props.accessibilityLabel).toBe("Back to Schedule");
    expect(back.props.accessibilityRole).toBe("button");
    act(() => back.props.onPress());
    expect(haptics.selection).toHaveBeenCalledTimes(1);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("Close is named, takes a screen's own name and test id", () => {
    const haptics = adapter();
    const onPress = vi.fn();
    const renderer = render(
      withHaptics(
        haptics,
        createElement(CloseControl, {
          label: "Close scanner",
          onPress,
          testID: "scanner-close",
          tone: "surface",
        }),
      ),
    );
    const close = pressable(renderer, "scanner-close");
    expect(close.props.accessibilityLabel).toBe("Close scanner");
    act(() => close.props.onPress());
    expect(haptics.selection).toHaveBeenCalledTimes(1);
    expect(onPress).toHaveBeenCalledTimes(1);
    const plain = render(createElement(CloseControl, { onPress }));
    expect(pressable(plain, "nav-close").props.accessibilityLabel).toBe(
      "Close",
    );
  });

  it("a sheet's top row shows Back to a step in place of its title", () => {
    const onClose = vi.fn();
    const onBack = vi.fn();
    const titled = render(
      createElement(SheetTopRow, { title: "Create", onClose }),
    );
    expect(
      titled.root.findAll((node) => node.props.testID === "nav-back"),
    ).toHaveLength(0);
    expect(pressable(titled, "nav-close")).toBeDefined();
    const stepped = render(
      createElement(SheetTopRow, {
        title: "Create",
        onClose,
        back: { to: "Create", onPress: onBack },
      }),
    );
    act(() => pressable(stepped, "nav-back").props.onPress());
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
