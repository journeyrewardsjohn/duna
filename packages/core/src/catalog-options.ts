/**
 * Options on an offering ("Age group", "Size", "Level"): every combination is
 * a variant a buyer picks, and each may have its own price. Pure, and shared
 * by the catalog service and HQ, so both build the same variants in the same
 * order.
 */

export interface CatalogOptionInput {
  readonly name: string;
  readonly values: readonly string[];
}

export type OptionCoordinates = Readonly<Record<string, string>>;

/** One combination's own price, when it differs from the offering's price. */
export interface VariantPriceInput {
  readonly optionCoordinates: OptionCoordinates;
  readonly priceMinor: number;
}

export const MAX_CATALOG_VARIANTS = 500;

/** Something in the options a person can fix; the message says what. */
export class CatalogOptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CatalogOptionError";
  }
}

/** "Age group" → "age_group": the key a variant stores its value under. */
export function catalogOptionCode(name: string): string {
  return name
    .normalize("NFKD")
    .replaceAll(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "_")
    .replaceAll(/(^_|_$)/g, "")
    .slice(0, 48);
}

/** Trimmed names and values, each value once, in the order given. */
export function normalizeCatalogOptions(
  options: readonly CatalogOptionInput[],
): readonly (CatalogOptionInput & { readonly code: string })[] {
  const codes = new Set<string>();
  return options.map((option) => {
    const name = option.name.trim();
    const code = catalogOptionCode(name) || (name ? "option" : "");
    const values = [
      ...new Set(option.values.map((value) => value.trim()).filter(Boolean)),
    ];
    if (!code || values.length === 0) {
      throw new CatalogOptionError(
        "Every product option needs a name and at least one value.",
      );
    }
    if (codes.has(code)) {
      throw new CatalogOptionError(
        `Two options are called "${name}". Give each option its own name.`,
      );
    }
    codes.add(code);
    return { name, code, values };
  });
}

/** Every combination, the first option outermost. No options: one variant. */
export function catalogVariantMatrix(
  options: readonly CatalogOptionInput[],
): readonly OptionCoordinates[] {
  let matrix: readonly OptionCoordinates[] = [{}];
  for (const { code, values } of normalizeCatalogOptions(options)) {
    matrix = matrix.flatMap((coordinates) =>
      values.map((value) => ({ ...coordinates, [code]: value })),
    );
    if (matrix.length > MAX_CATALOG_VARIANTS) {
      throw new CatalogOptionError(
        "This option matrix creates more than 500 variants. Split it into smaller batches.",
      );
    }
  }
  return matrix;
}

/** One key per combination, whatever order its options were stored in. */
export function optionCoordinatesKey(coordinates: OptionCoordinates): string {
  return JSON.stringify(
    Object.entries(coordinates).toSorted(([left], [right]) =>
      left < right ? -1 : left > right ? 1 : 0,
    ),
  );
}

/**
 * A price for every combination: its own when it has one, the offering's
 * otherwise. A price for a combination that doesn't exist is refused, so a
 * renamed value can't quietly fall back to the standard price.
 */
export function resolveVariantPrices(
  matrix: readonly OptionCoordinates[],
  priceMinor: number | undefined,
  variantPrices: readonly VariantPriceInput[] = [],
): readonly (number | undefined)[] {
  const own = new Map<string, number>();
  const known = new Set(matrix.map(optionCoordinatesKey));
  for (const entry of variantPrices) {
    const key = optionCoordinatesKey(entry.optionCoordinates);
    const label =
      Object.values(entry.optionCoordinates).join(" / ") || "no option";
    if (!known.has(key)) {
      throw new CatalogOptionError(
        `There is a price for "${label}", which isn't one of the options.`,
      );
    }
    if (own.has(key)) {
      throw new CatalogOptionError(`"${label}" has two prices. Keep one.`);
    }
    own.set(key, entry.priceMinor);
  }
  return matrix.map(
    (coordinates) => own.get(optionCoordinatesKey(coordinates)) ?? priceMinor,
  );
}

/**
 * SKUs for the variants being saved. A variant keeps the SKU it was first
 * given (labels and past orders carry it), and a new one takes the next
 * number nobody has used, retired variants included.
 */
export function assignVariantSkus(
  prefix: string,
  variants: readonly { readonly sku?: string | null }[],
  retiredSkus: readonly (string | null | undefined)[],
): readonly string[] {
  const taken = new Set(
    [...variants.map((variant) => variant.sku), ...retiredSkus].filter(
      (sku): sku is string => Boolean(sku),
    ),
  );
  let next = 1;
  return variants.map((variant) => {
    if (variant.sku) return variant.sku;
    let sku: string;
    do {
      sku = `${prefix}-${String(next).padStart(3, "0")}`;
      next += 1;
    } while (taken.has(sku));
    taken.add(sku);
    return sku;
  });
}

/**
 * Variants in the order the club put its options in (S, M, L; U14 before
 * U15), not the alphabet's. Variants the options no longer cover go last.
 */
export function sortVariantsByOptions<
  Variant extends { readonly optionCoordinates: OptionCoordinates },
>(
  variants: readonly Variant[],
  options: readonly {
    readonly code: string;
    readonly values: readonly string[];
  }[],
): Variant[] {
  const rank = (variant: Variant) =>
    options.map((option) => {
      const at = option.values.indexOf(
        variant.optionCoordinates[option.code] ?? "",
      );
      return at < 0 ? Number.MAX_SAFE_INTEGER : at;
    });
  return variants
    .map((variant) => ({ variant, rank: rank(variant) }))
    .toSorted((left, right) => {
      const index = left.rank.findIndex(
        (value, at) => value !== right.rank[at],
      );
      return index < 0 ? 0 : left.rank[index]! - right.rank[index]!;
    })
    .map(({ variant }) => variant);
}
