import { describe, expect, it } from "vitest";
import {
  combinationsOf,
  priceInput,
  priceRange,
  pricesFromSaved,
  unpriced,
} from "./option-model";

const ages = { name: "Age group", values: ["U14", "U18"] };

describe("the options editor", () => {
  it("ignores an untouched row and says what a started one needs", () => {
    expect(combinationsOf([{ name: "", values: [] }])).toEqual({
      combinations: [],
    });
    expect(combinationsOf([{ name: "Size", values: [] }]).problem).toBe(
      'Add at least one choice to "Size".',
    );
    expect(combinationsOf([{ name: " ", values: ["S"] }]).problem).toMatch(
      /Name the option for S/,
    );
    expect(
      combinationsOf([ages, { name: "age group", values: ["U15"] }]).problem,
    ).toMatch(/own name/);
  });

  it("keeps typed prices when an option is renamed or gains a value", () => {
    const { combinations } = combinationsOf([ages]);
    const prices = { [combinations[1]!.key]: 345_000 };
    const renamed = combinationsOf([
      { name: "Club age", values: ["U14", "U16", "U18"] },
    ]).combinations;
    expect(unpriced(renamed, prices).map((entry) => entry.label)).toEqual([
      "U14",
      "U16",
    ]);
  });

  it("sends one price and only the options that differ, and reads them back", () => {
    const { combinations } = combinationsOf([ages]);
    const prices = Object.fromEntries(
      combinations.map((entry, index) => [
        entry.key,
        [295_000, 345_000][index]!,
      ]),
    );
    const sent = priceInput(combinations, prices);
    expect(sent).toEqual({
      priceMinor: 295_000,
      variantPrices: [
        { optionCoordinates: { age_group: "U18" }, priceMinor: 345_000 },
      ],
    });
    expect(
      pricesFromSaved(combinations, sent.variantPrices, sent.priceMinor),
    ).toEqual(prices);
  });

  it("shows a range only when prices differ, and counts free as a price", () => {
    const format = (minor: number) => `$${minor / 100}`;
    expect(priceRange([500, 500, null], format)).toBe("$5");
    expect(priceRange([0, 500], format)).toBe("$0 to $5");
    expect(priceRange([null], format)).toBeUndefined();
  });
});
