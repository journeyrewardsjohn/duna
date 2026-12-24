import { phoneCountryNames } from "../phone-country-names";

const names: Readonly<Record<string, string>> = phoneCountryNames;

/** Two-letter code to its English name; undefined for no such place. */
export const countryName = (code: string | undefined): string | undefined =>
  code ? names[code] : undefined;

/** Home countries in name order, with the two most players come from first. */
export const RECRUITING_COUNTRIES: readonly {
  readonly value: string;
  readonly label: string;
}[] = [
  ...["US", "CA"].map((value) => ({ value, label: names[value]! })),
  ...Object.entries(names)
    .filter(([value]) => value !== "US" && value !== "CA")
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, "en")),
];
