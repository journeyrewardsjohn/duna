/**
 * The options editor's rows ("Age group: U14, U15") and each combination's
 * own price. Prices are kept by the values a person sees, not by the
 * option's name or position, so renaming an option or adding a value never
 * loses a price that was already typed.
 */
import {
  CatalogOptionError,
  catalogVariantMatrix,
  normalizeCatalogOptions,
  type VariantPriceInput,
} from "@duna/core";

export interface OptionRow {
  readonly name: string;
  readonly values: readonly string[];
}

/** What an owner usually reaches for; every one can be edited after. */
export const OPTION_PRESETS = [
  {
    id: "age-group",
    label: "Age groups",
    name: "Age group",
    values: ["U12", "U13", "U14", "U15", "U16", "U17", "U18"],
  },
  {
    id: "size",
    label: "Sizes",
    name: "Size",
    values: ["XS", "S", "M", "L", "XL", "XXL"],
  },
  {
    id: "level",
    label: "Levels",
    name: "Level",
    values: ["Beginner", "Intermediate", "Advanced"],
  },
] as const;

export function suggestionsFor(name: string): readonly string[] {
  const wanted = name.trim().toLowerCase();
  return (
    OPTION_PRESETS.find((preset) => preset.name.toLowerCase() === wanted)
      ?.values ?? []
  );
}

export type OptionPrices = Readonly<Record<string, number | null>>;

export interface Combination {
  /** Stable for the same values, whatever the options are called. */
  readonly key: string;
  readonly label: string;
  readonly coordinates: Readonly<Record<string, string>>;
}

/** Rows a person has started: an empty row is not an option yet. */
export function filledRows(rows: readonly OptionRow[]): OptionRow[] {
  return rows
    .map((row) => ({ name: row.name.trim(), values: row.values }))
    .filter((row) => row.name !== "" || row.values.length > 0);
}

export function combinationsOf(rows: readonly OptionRow[]): {
  readonly combinations: readonly Combination[];
  /** Why these rows can't be saved, in words for the person. */
  readonly problem?: string;
} {
  const filled = filledRows(rows);
  if (filled.length === 0) return { combinations: [] };
  const unnamed = filled.find((row) => row.name === "");
  if (unnamed) {
    return {
      combinations: [],
      problem: `Name the option for ${unnamed.values.slice(0, 3).join(", ")}, like "Age group".`,
    };
  }
  const empty = filled.find((row) => row.values.length === 0);
  if (empty) {
    return {
      combinations: [],
      problem: `Add at least one choice to "${empty.name}".`,
    };
  }
  try {
    const codes = normalizeCatalogOptions(filled).map((option) => option.code);
    return {
      combinations: catalogVariantMatrix(filled).map((coordinates) => {
        const values = codes.map((code) => coordinates[code] ?? "");
        return {
          key: JSON.stringify(values),
          label: values.join(" · "),
          coordinates,
        };
      }),
    };
  } catch (error) {
    if (!(error instanceof CatalogOptionError)) throw error;
    return {
      combinations: [],
      problem: /500/.test(error.message)
        ? "That makes more than 500 choices. Split it into smaller offerings."
        : error.message,
    };
  }
}

/** The saved prices, when options don't all cost the same. */
export function pricesFromSaved(
  combinations: readonly Combination[],
  saved: readonly VariantPriceInput[],
  priceMinor: number | undefined,
): OptionPrices {
  const own = new Map(
    saved.map((entry) => [sortedKey(entry.optionCoordinates), entry]),
  );
  return Object.fromEntries(
    combinations.map((entry) => [
      entry.key,
      own.get(sortedKey(entry.coordinates))?.priceMinor ?? priceMinor ?? null,
    ]),
  );
}

function sortedKey(coordinates: Readonly<Record<string, string>>): string {
  return JSON.stringify(
    Object.keys(coordinates)
      .toSorted()
      .map((code) => [code, coordinates[code]]),
  );
}

/** The combinations still waiting for a price. */
export function unpriced(
  combinations: readonly Combination[],
  prices: OptionPrices,
): readonly Combination[] {
  return combinations.filter((entry) => (prices[entry.key] ?? null) === null);
}

/** What the save sends: one price for the offering, and the ones that differ. */
export function priceInput(
  combinations: readonly Combination[],
  prices: OptionPrices,
): {
  readonly priceMinor: number;
  readonly variantPrices: readonly VariantPriceInput[];
} {
  const priceMinor = prices[combinations[0]?.key ?? ""] ?? 0;
  return {
    priceMinor,
    variantPrices: combinations.flatMap((entry) => {
      const own = prices[entry.key] ?? priceMinor;
      return own === priceMinor
        ? []
        : [{ optionCoordinates: entry.coordinates, priceMinor: own }];
    }),
  };
}

/** "$2,950.00" or "$2,950.00 to $3,450.00". */
export function priceRange(
  amounts: readonly (number | null | undefined)[],
  format: (minor: number) => string,
): string | undefined {
  const known = amounts.filter(
    (amount): amount is number => typeof amount === "number",
  );
  if (known.length === 0) return undefined;
  const low = Math.min(...known);
  const high = Math.max(...known);
  return low === high ? format(low) : `${format(low)} to ${format(high)}`;
}
