import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { CrestSteps } from "../progress/crest-steps";
import { crestStepsModel } from "../progress/crest-steps-core";
import { SurfaceSwitch } from "./surface-switch";
import { surfaceSide, surfaceSwitchKey } from "./surface-switch-core";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const options = [
  { value: "beach", label: "Beach" },
  { value: "indoor", label: "Indoor" },
] as const;

function render(value: "beach" | "indoor", onChange = vi.fn()) {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      <SurfaceSwitch
        aria-label="Beach or indoor"
        onChange={onChange}
        options={options}
        value={value}
      />,
    );
  });
  const radios = renderer.root.findAll(
    (node) => node.type === "button" && node.props.role === "radio",
  );
  return { renderer, radios, onChange };
}

describe("SurfaceSwitch", () => {
  it("is one radio group with one tab stop on the chosen side", () => {
    const { renderer, radios } = render("indoor");
    const group = renderer.root.findByProps({ role: "radiogroup" });
    expect(group.props["aria-label"]).toBe("Beach or indoor");
    expect(group.props["data-side"]).toBe("end");
    expect(radios.map((radio) => radio.props["aria-checked"])).toEqual([
      false,
      true,
    ]);
    expect(radios.map((radio) => radio.props.tabIndex)).toEqual([-1, 0]);
  });

  it("selects by press and by the arrow keys, Home and End", () => {
    const { radios, onChange } = render("beach");
    act(() => radios[1]!.props.onClick());
    expect(onChange).toHaveBeenLastCalledWith("indoor");
    const key = (index: number, name: string) => {
      const preventDefault = vi.fn();
      act(() =>
        radios[index]!.props.onKeyDown({
          key: name,
          preventDefault,
          currentTarget: undefined,
        }),
      );
      return preventDefault;
    };
    expect(key(0, "ArrowRight")).toHaveBeenCalled();
    expect(onChange).toHaveBeenLastCalledWith("indoor");
    const calls = onChange.mock.calls.length;
    key(1, "Home"); // Home lands on Beach, already chosen: no change.
    expect(onChange).toHaveBeenCalledTimes(calls);
    key(0, "End");
    expect(onChange).toHaveBeenCalledTimes(calls + 1);
    expect(onChange).toHaveBeenLastCalledWith("indoor");
    // A key the switch does not own is left to the page.
    expect(key(0, "Tab")).not.toHaveBeenCalled();
  });

  it("re-selecting the chosen side changes nothing", () => {
    const { radios, onChange } = render("beach");
    act(() => radios[0]!.props.onClick());
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("surfaceSwitchKey", () => {
  it("wraps, honours right-to-left and ignores other keys", () => {
    expect(surfaceSwitchKey("ArrowRight", 1)).toBe(0);
    expect(surfaceSwitchKey("ArrowLeft", 0)).toBe(1);
    expect(surfaceSwitchKey("ArrowLeft", 0, 2, "rtl")).toBe(1);
    expect(surfaceSwitchKey("ArrowRight", 0, 2, "rtl")).toBe(1);
    expect(surfaceSwitchKey("End", 0)).toBe(1);
    expect(surfaceSwitchKey("Enter", 1)).toBe(1);
    expect(surfaceSwitchKey("a", 0)).toBeNull();
    expect([surfaceSide(0), surfaceSide(1)]).toEqual(["start", "end"]);
  });
});

describe("CrestSteps", () => {
  it("fills done crests, warms the current one and says where you are", () => {
    const model = crestStepsModel(["You", "Your game", "Your rating"], 1);
    expect(model.states).toEqual(["done", "current", "upcoming"]);
    expect(model.spoken).toBe("Step 2 of 3: Your game");
    expect(crestStepsModel(["A", "B", "C"], 3).spoken).toBe("All 3 steps done");
    // Never more than three crests.
    expect(crestStepsModel(["A", "B", "C", "D"], 0).count).toBe(3);

    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        <CrestSteps
          current={1}
          label="Duna Rating setup"
          steps={["You", "Your game", "Your rating"]}
        />,
      );
    });
    const bar = renderer.root.findByProps({ role: "progressbar" });
    expect(bar.props["aria-valuenow"]).toBe(1);
    expect(bar.props["aria-valuetext"]).toBe("Step 2 of 3: Your game");
    const crests = renderer.root.findAll(
      (node) => node.type === "path" && node.props["data-state"] !== undefined,
    );
    expect(crests.map((crest) => crest.props["data-state"])).toEqual([
      "done",
      "current",
      "upcoming",
    ]);
  });
});
