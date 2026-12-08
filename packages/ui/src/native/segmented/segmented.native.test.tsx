import { createElement } from "react";
import { act, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { HapticsProvider, type HapticsAdapter } from "../motion/haptics";
import { CrestSteps } from "../progress/CrestSteps";
import { render } from "../test-support/render";
import { SurfaceSwitch } from "./SurfaceSwitch";

const withRole = (renderer: ReactTestRenderer, role: string) =>
  renderer.root.findAll(
    (node) =>
      typeof node.type !== "string" && node.props.accessibilityRole === role,
  );

const OPTIONS = [
  { value: "beach", label: "Beach" },
  { value: "indoor", label: "Indoor" },
] as const;

function adapter() {
  const selection = vi.fn<() => void>();
  const haptics: HapticsAdapter = {
    selection,
    impact: vi.fn(),
    notification: vi.fn(),
  };
  return { haptics, selection };
}

describe("SurfaceSwitch", () => {
  it("is one radio group of two with the choice checked, and a tap selects with a tick", () => {
    const onChange = vi.fn();
    const { haptics, selection } = adapter();
    const renderer = render(
      createElement(
        HapticsProvider,
        { adapter: haptics },
        createElement(SurfaceSwitch<"beach" | "indoor">, {
          accessibilityLabel: "Beach or indoor",
          onChange,
          options: OPTIONS,
          value: "beach",
        }),
      ),
    );
    const [group] = withRole(renderer, "radiogroup");
    expect(group?.props.accessibilityLabel).toBe("Beach or indoor");
    const radios = withRole(renderer, "radio").filter(
      (node) => typeof node.props.onPress === "function",
    );
    expect(radios.map((r) => r.props.accessibilityState.checked)).toEqual([
      true,
      false,
    ]);
    // Tapping the chosen side does nothing; the other side selects it.
    act(() => radios[0]?.props.onPress());
    expect(onChange).not.toHaveBeenCalled();
    act(() => radios[1]?.props.onPress());
    expect(onChange).toHaveBeenCalledWith("indoor");
    expect(selection).toHaveBeenCalledTimes(1);
  });

  it("moves the choice with VoiceOver's increment and decrement", () => {
    const onChange = vi.fn();
    const renderer = render(
      createElement(SurfaceSwitch<"beach" | "indoor">, {
        accessibilityLabel: "Beach or indoor",
        onChange,
        options: OPTIONS,
        value: "indoor",
      }),
    );
    const [group] = withRole(renderer, "radiogroup");
    act(() =>
      group?.props.onAccessibilityAction({
        nativeEvent: { actionName: "decrement" },
      }),
    );
    expect(onChange).toHaveBeenLastCalledWith("beach");
    // Increment wraps from the end side back to the start, like the arrows.
    act(() =>
      group?.props.onAccessibilityAction({
        nativeEvent: { actionName: "increment" },
      }),
    );
    expect(onChange).toHaveBeenLastCalledWith("beach");
  });
});

describe("CrestSteps", () => {
  it("says the step in words and draws one crest per step", () => {
    const renderer = render(
      createElement(CrestSteps, {
        current: 1,
        label: "Duna Rating setup",
        steps: ["You", "Your game", "Your rating"],
        testID: "steps",
      }),
    );
    const [bar] = withRole(renderer, "progressbar");
    expect(bar?.props.accessibilityLabel).toBe("Duna Rating setup");
    expect(bar?.props.accessibilityValue).toEqual({
      min: 0,
      max: 3,
      now: 1,
      text: "Step 2 of 3: Your game",
    });
    const crests = renderer.root.findAll(
      (node) =>
        typeof node.props.testID === "string" &&
        node.props.testID.startsWith("steps-crest-"),
    );
    expect(new Set(crests.map((node) => node.props.testID)).size).toBe(3);
  });
});
