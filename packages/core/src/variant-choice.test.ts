import { describe, expect, it } from "vitest";
import { firstVariant, variantChoiceGroups } from "./variant-choice";

const options = [
  { code: "age", name: "Age group", values: ["U14", "U16"] },
  { code: "level", name: "Level", values: ["Club", "Elite"] },
];
const variant = (age: string, level: string, availableQuantity?: number) => ({
  id: `${age}-${level}`,
  title: `${age} / ${level}`,
  optionCoordinates: { age, level },
  availableQuantity,
});

describe("choosing a version", () => {
  const all = [
    variant("U14", "Club"),
    variant("U14", "Elite"),
    variant("U16", "Club"),
    variant("U16", "Elite"),
  ];

  it("changes only the answer that was tapped", () => {
    const groups = variantChoiceGroups(options, all, "U14-Elite");
    expect(groups.map((group) => group.name)).toEqual(["Age group", "Level"]);
    expect(groups[0]!.choices[1]!.variant?.id).toBe("U16-Elite");
    expect(groups[1]!.choices.map((choice) => choice.selected)).toEqual([
      false,
      true,
    ]);
  });

  it("lands on something real when the exact mix isn't sold", () => {
    const groups = variantChoiceGroups(options, all.slice(0, 3), "U14-Elite");
    expect(groups[0]!.choices[1]!.variant?.id).toBe("U16-Club");
  });

  it("says sold out only when every version with the value is", () => {
    const groups = variantChoiceGroups(
      options,
      [variant("U14", "Club", 0), variant("U14", "Elite", 0), all[2]!, all[3]!],
      "U16-Club",
    );
    expect(groups[0]!.choices.map((choice) => choice.soldOut)).toEqual([
      true,
      false,
    ]);
    expect(groups[1]!.choices.some((choice) => choice.soldOut)).toBe(false);
  });

  it("offers the versions themselves without named options", () => {
    const [group, ...rest] = variantChoiceGroups(undefined, all, "U16-Club");
    expect(rest).toHaveLength(0);
    expect(group!.choices.map((choice) => choice.value)).toContain(
      "U16 / Club",
    );
  });

  it("asks nothing when there is one version", () => {
    expect(variantChoiceGroups(options, all.slice(0, 1), undefined)).toEqual(
      [],
    );
  });

  it("starts on the first version still for sale", () => {
    expect(firstVariant([variant("U14", "Club", 0), all[1]!])?.id).toBe(
      "U14-Elite",
    );
  });
});
