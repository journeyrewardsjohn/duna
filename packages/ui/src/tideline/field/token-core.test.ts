import { describe, expect, it } from "vitest";
import { addTokens } from "./token-core";

const limits = { max: 4, maxLength: 6 };

describe("addTokens", () => {
  it("splits a pasted list and keeps the order it was given", () => {
    expect(addTokens(["S"], " M , L;XL\n", limits)).toEqual({
      value: ["S", "M", "L", "XL"],
      added: ["M", "L", "XL"],
    });
  });

  it("drops blanks, repeats in any case, and anything past the limit", () => {
    expect(addTokens(["S", "M"], "s,, m ,L,XL,XXL", limits).value).toEqual([
      "S",
      "M",
      "L",
      "XL",
    ]);
    expect(addTokens([], "eighteen", limits).value).toEqual(["eighte"]);
    expect(addTokens(["S"], "  ", limits).added).toEqual([]);
  });
});
