import { describe, expect, it } from "vitest";
import {
  assignVariantSkus,
  catalogOptionCode,
  catalogVariantMatrix,
  optionCoordinatesKey,
  resolveVariantPrices,
  sortVariantsByOptions,
} from "./catalog-options";

const ages = { name: "Age group", values: ["U14", "U15", " U14 "] };

describe("options", () => {
  it("builds every combination once, first option outermost", () => {
    expect(catalogOptionCode("Âge  group!")).toBe("age_group");
    expect(catalogVariantMatrix([])).toEqual([{}]);
    expect(
      catalogVariantMatrix([ages, { name: "Level", values: ["Gold"] }]),
    ).toEqual([
      { age_group: "U14", level: "Gold" },
      { age_group: "U15", level: "Gold" },
    ]);
  });

  it("refuses two options with the same name, empty ones, and too many", () => {
    expect(() =>
      catalogVariantMatrix([ages, { name: "age group", values: ["U16"] }]),
    ).toThrow(/own name/);
    expect(() => catalogVariantMatrix([{ name: "Size", values: [] }])).toThrow(
      /at least one value/,
    );
    const many = Array.from({ length: 30 }, (_, index) => String(index));
    expect(() =>
      catalogVariantMatrix([
        { name: "A", values: many },
        { name: "B", values: many },
      ]),
    ).toThrow(/500/);
  });
});

describe("a price for each option", () => {
  const matrix = catalogVariantMatrix([ages]);

  it("uses the option's own price, or the offering's", () => {
    expect(
      resolveVariantPrices(matrix, 295_000, [
        { optionCoordinates: { age_group: "U15" }, priceMinor: 345_000 },
      ]),
    ).toEqual([295_000, 345_000]);
    // Free is a price, not a missing one.
    expect(
      resolveVariantPrices(matrix, 100, [
        { optionCoordinates: { age_group: "U14" }, priceMinor: 0 },
      ]),
    ).toEqual([0, 100]);
  });

  it("refuses a price for a value that isn't there, and two for one", () => {
    const entry = { optionCoordinates: { age_group: "U18" }, priceMinor: 1 };
    expect(() => resolveVariantPrices(matrix, 1, [entry])).toThrow(/U18/);
    const twice = { optionCoordinates: { age_group: "U14" }, priceMinor: 1 };
    expect(() => resolveVariantPrices(matrix, 1, [twice, twice])).toThrow(
      /two prices/,
    );
  });

  it("matches a combination whatever order it was stored in", () => {
    expect(optionCoordinatesKey({ b: "1", a: "2" })).toBe(
      optionCoordinatesKey({ a: "2", b: "1" }),
    );
  });
});

describe("SKUs", () => {
  it("never reuses a retired variant's number", () => {
    // A product made without options, then given two: the old default keeps
    // -001 as a retired variant.
    expect(assignVariantSkus("SHIRT", [{}, {}], ["SHIRT-001"])).toEqual([
      "SHIRT-002",
      "SHIRT-003",
    ]);
  });

  it("keeps a variant's SKU when options are added before it", () => {
    expect(
      assignVariantSkus(
        "SHIRT",
        [{}, { sku: "SHIRT-001" }, { sku: null }],
        ["SHIRT-003"],
      ),
    ).toEqual(["SHIRT-002", "SHIRT-001", "SHIRT-004"]);
  });
});

describe("the club's own order", () => {
  it("lists S, M, L as the club typed them, retired values last", () => {
    const variants = ["L", "XL", "M", "S"].map((size) => ({
      optionCoordinates: { size },
    }));
    expect(
      sortVariantsByOptions(variants, [
        { code: "size", values: ["S", "M", "L"] },
      ]).map((variant) => variant.optionCoordinates.size),
    ).toEqual(["S", "M", "L", "XL"]);
  });
});
