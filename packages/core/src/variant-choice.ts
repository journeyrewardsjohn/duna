/**
 * Choosing one version of a product by its options ("U14", then "Elite").
 * Shared by the web checkout and the player app, so both offer the same
 * choices, prices and "sold out".
 */
export interface ChoiceOption {
  readonly code: string;
  readonly name: string;
  readonly values: readonly string[];
}

export interface ChoiceVariant {
  readonly id: string;
  readonly title: string;
  readonly optionCoordinates: Readonly<Record<string, string>>;
  /** Units left, when the club counts them. */
  readonly availableQuantity?: number;
}

export interface VariantChoice<T> {
  readonly value: string;
  /** What choosing this value leads to; undefined when it isn't sold. */
  readonly variant?: T;
  readonly soldOut: boolean;
  readonly selected: boolean;
}

export interface VariantChoiceGroup<T> {
  readonly code: string;
  readonly name: string;
  readonly choices: readonly VariantChoice<T>[];
}

const isSoldOut = (variant: ChoiceVariant) => variant.availableQuantity === 0;

/** What a person starts on: the first version still for sale. */
export function firstVariant<T extends ChoiceVariant>(
  variants: readonly T[],
): T | undefined {
  return variants.find((variant) => !isSoldOut(variant)) ?? variants[0];
}

/**
 * One group per option. Each value leads to the version that changes only
 * that answer; when that exact version isn't sold, to the nearest one that
 * has the value, preferring one still in stock, so a tap always lands on
 * something real. Without options the versions themselves are the choices.
 */
export function variantChoiceGroups<T extends ChoiceVariant>(
  options: readonly ChoiceOption[] | undefined,
  variants: readonly T[],
  selectedId: string | undefined,
): readonly VariantChoiceGroup<T>[] {
  if (variants.length < 2) return [];
  const selected = variants.find(({ id }) => id === selectedId) ?? variants[0]!;
  const usable = (options ?? []).filter((option) =>
    variants.every((variant) => option.code in variant.optionCoordinates),
  );
  if (usable.length === 0) {
    return [
      {
        code: "version",
        name: "Choose an option",
        choices: variants.map((variant) => ({
          value: variant.title,
          variant,
          soldOut: isSoldOut(variant),
          selected: variant.id === selected.id,
        })),
      },
    ];
  }
  const kept = (variant: T, except: string) =>
    usable.filter(
      ({ code }) =>
        code !== except &&
        variant.optionCoordinates[code] === selected.optionCoordinates[code],
    ).length;
  return usable.map((option) => ({
    code: option.code,
    name: option.name,
    choices: option.values.map((value) => {
      const candidates = variants
        .filter((variant) => variant.optionCoordinates[option.code] === value)
        .slice()
        .sort(
          (left, right) =>
            kept(right, option.code) - kept(left, option.code) ||
            Number(isSoldOut(left)) - Number(isSoldOut(right)),
        );
      const variant = candidates[0];
      return {
        value,
        variant,
        soldOut: !variant || candidates.every(isSoldOut),
        selected: selected.optionCoordinates[option.code] === value,
      };
    }),
  }));
}
