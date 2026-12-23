import { describe, expect, it } from "vitest";
import { isFieldComplete } from "./field-core";

const text = (value: string, valid = true) => ({
  type: "text",
  value,
  checkValidity: () => valid,
});

describe("isFieldComplete", () => {
  it("is complete once a valid answer is in", () => {
    expect(isFieldComplete([text("Kai")])).toBe(true);
  });

  it("never praises an empty or blank field, even an optional one", () => {
    expect(isFieldComplete([text("")])).toBe(false);
    expect(isFieldComplete([text("   ")])).toBe(false);
    expect(isFieldComplete([])).toBe(false);
  });

  it("is not complete while the browser's own rules fail", () => {
    expect(isFieldComplete([text("kai@", false)])).toBe(false);
  });

  it("lets an error your code decided win", () => {
    expect(isFieldComplete([text("kai@duna.coach")], { error: true })).toBe(
      false,
    );
  });

  it("reads a ticked box or option as an answer", () => {
    expect(isFieldComplete([{ type: "checkbox", checked: true }])).toBe(true);
    expect(
      isFieldComplete([
        { type: "radio", checked: false },
        { type: "radio", checked: false },
      ]),
    ).toBe(false);
  });

  it("skips hidden and disabled controls", () => {
    expect(
      isFieldComplete([
        { type: "hidden", value: "x" },
        { type: "text", value: "", disabled: true },
      ]),
    ).toBe(false);
    expect(
      isFieldComplete([{ type: "hidden", value: "x" }, text("Reef Riders")]),
    ).toBe(true);
  });
});
