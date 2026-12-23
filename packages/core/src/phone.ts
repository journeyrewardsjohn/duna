import {
  AsYouType,
  type CountryCode,
  getCountries,
  getCountryCallingCode,
  isSupportedCountry,
  parsePhoneNumberFromString,
  validatePhoneNumberLength,
} from "libphonenumber-js/min";
import { phoneCountryNames } from "./phone-country-names";

/**
 * Phone numbers, one rule for every Duna field and service: a person picks a
 * country and writes the number the way it is written there; Duna stores
 * E.164. The country is always one the person or the club chose. It is never
 * guessed from the digits, except when they typed "+" and the code themselves.
 */

export type PhoneCountry = CountryCode;

export interface PhoneCountryOption {
  readonly code: PhoneCountry;
  readonly name: string;
  /** "+1", "+44". */
  readonly callingCode: string;
}

export const DEFAULT_PHONE_COUNTRY: PhoneCountry = "US";

/** Every place with a calling code, by name. */
export const phoneCountries: readonly PhoneCountryOption[] = getCountries()
  .map((code) => ({
    code,
    name: phoneCountryNames[code] ?? code,
    callingCode: `+${getCountryCallingCode(code)}`,
  }))
  .sort((a, b) => a.name.localeCompare(b.name, "en"));

/** The country a club's address gives, or the United States without one. */
export function phoneCountryFor(
  countryCode: string | null | undefined,
): PhoneCountry {
  const code = countryCode?.trim().toUpperCase();
  return code && isSupportedCountry(code) ? code : DEFAULT_PHONE_COUNTRY;
}

/**
 * Where a device is set up ("en-GB" is the UK), for the native apps: a number
 * written without its code is read as one from there.
 */
export function deviceCountry(
  locale: string | undefined = Intl.DateTimeFormat().resolvedOptions().locale,
): PhoneCountry {
  const region = locale?.split(/[-_]/).find((part) => /^[A-Z]{2}$/.test(part));
  return phoneCountryFor(region);
}

export function callingCodeOf(country: PhoneCountry): string {
  return `+${getCountryCallingCode(country)}`;
}

export type PhoneProblem = "empty" | "short" | "long" | "invalid";

export type PhoneResult =
  | {
      readonly ok: true;
      readonly e164: string;
      readonly country: PhoneCountry;
    }
  | { readonly ok: false; readonly problem: PhoneProblem };

/** "00" is how much of the world dials "+". */
function withPlus(raw: string): string {
  const text = raw.trim();
  return /^00[1-9]/.test(text.replace(/[^\d]/g, "")) && !text.startsWith("+")
    ? `+${text.replace(/\D/g, "").slice(2)}`
    : text;
}

/**
 * Reads a number as written in `country`. "+44 20 7946 0958" is read as
 * British whatever the country says, and a leading trunk 0 is dropped where
 * that country uses one.
 */
export function readPhone(raw: string, country: PhoneCountry): PhoneResult {
  const text = withPlus(raw);
  const digits = text.replace(/\D/g, "");
  if (!digits) return { ok: false, problem: "empty" };
  if (!/^[+\d\s().\-/\u2010-\u2015\u00a0]+$/.test(text))
    return { ok: false, problem: "invalid" };
  const parsed = parsePhoneNumberFromString(text, country);
  // North American numbers follow a strict plan, so a wrong one is refused.
  // Elsewhere the right length is enough: new ranges open faster than any
  // list of them is updated, and a real number must never be turned away.
  if (
    parsed &&
    (parsed.isValid() ||
      (parsed.countryCallingCode !== "1" && parsed.isPossible()))
  ) {
    return {
      ok: true,
      e164: parsed.number,
      country:
        parsed.country ??
        // Shared codes (+1, +44, +7): keep the chosen one when it fits.
        (getCountryCallingCode(country) === parsed.countryCallingCode
          ? country
          : (parsed.getPossibleCountries()[0] ?? country)),
    };
  }
  switch (validatePhoneNumberLength(text, country)) {
    case "TOO_SHORT":
    case "NOT_A_NUMBER":
      return { ok: false, problem: "short" };
    case "TOO_LONG":
      return { ok: false, problem: "long" };
    default:
      return { ok: false, problem: "invalid" };
  }
}

/** The number to store, or undefined when it is not a whole number. */
export function toE164(
  raw: string,
  country: PhoneCountry = DEFAULT_PHONE_COUNTRY,
): string | undefined {
  const result = readPhone(raw, country);
  return result.ok ? result.e164 : undefined;
}

/** What to say under the field. Empty is the field's own business. */
export function phoneProblemMessage(
  problem: PhoneProblem,
  country: PhoneCountry,
): string {
  const place = phoneCountryNames[country] ?? country;
  switch (problem) {
    case "empty":
      return "Write a phone number.";
    case "short":
      return `That number is too short for ${place}. Check the digits or the country.`;
    case "long":
      return `That number is too long for ${place}. Check the digits or the country.`;
    case "invalid":
      return `That isn't a phone number in ${place}. Check the digits or the country.`;
  }
}

/** Splits a stored number for editing: its country, and how it is written there. */
export function splitPhone(
  value: string | null | undefined,
  fallback: PhoneCountry = DEFAULT_PHONE_COUNTRY,
): { readonly country: PhoneCountry; readonly national: string } {
  const text = value?.trim() ?? "";
  if (!text) return { country: fallback, national: "" };
  const result = readPhone(text, fallback);
  if (!result.ok) return { country: fallback, national: text };
  return {
    country: result.country,
    national: parsePhoneNumberFromString(result.e164)?.formatNational() ?? text,
  };
}

/** Formats while typing: "3105550142" shows as "(310) 555-0142". */
export function formatPhoneTyping(raw: string, country: PhoneCountry): string {
  const text = withPlus(raw);
  if (!/\d/.test(text)) return text.startsWith("+") ? "+" : "";
  return new AsYouType(text.startsWith("+") ? undefined : country).input(text);
}

/** A calling code several countries share, and the one people mean by it. */
export const mainCountryOfCode: Readonly<Record<string, PhoneCountry>> = {
  "1": "US",
  "7": "RU",
  "44": "GB",
  "39": "IT",
  "47": "NO",
  "61": "AU",
  "212": "MA",
  "262": "RE",
  "290": "SH",
  "358": "FI",
  "590": "GP",
  "599": "CW",
};

/** The country a typed "+44…" names, once enough digits say so. */
export function countryOfTyped(
  raw: string,
  current: PhoneCountry,
): PhoneCountry | undefined {
  const text = withPlus(raw);
  if (!text.startsWith("+")) return undefined;
  const typed = new AsYouType();
  typed.input(text);
  const code = typed.getCallingCode();
  if (!code) return undefined;
  const country = typed.getCountry();
  if (country) return country;
  if (getCountryCallingCode(current) === code) return current;
  // A shared code before the rest is typed: its main country.
  return (
    mainCountryOfCode[code] ??
    getCountries().find((item) => getCountryCallingCode(item) === code)
  );
}

/** A stored number for reading: "(310) 555-0142" at home, "+44 20 …" abroad. */
export function formatPhone(
  e164: string,
  home: PhoneCountry = DEFAULT_PHONE_COUNTRY,
): string {
  const parsed = parsePhoneNumberFromString(e164);
  if (!parsed) return e164;
  return parsed.countryCallingCode === getCountryCallingCode(home)
    ? parsed.formatNational()
    : parsed.formatInternational();
}

export type ContactResult =
  | { readonly kind: "none" }
  | { readonly kind: "email"; readonly email: string }
  | { readonly kind: "phone"; readonly phoneE164: string }
  | { readonly kind: "invalid"; readonly problem: string };

/** One box for "email or phone". Anything with an "@" is an email. */
export function readContact(
  value: string,
  country: PhoneCountry = DEFAULT_PHONE_COUNTRY,
): ContactResult {
  const text = value.trim();
  if (!text) return { kind: "none" };
  if (text.includes("@")) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)
      ? { kind: "email", email: text.toLowerCase() }
      : {
          kind: "invalid",
          problem: "That email address doesn't look complete.",
        };
  }
  const result = readPhone(text, country);
  if (result.ok) return { kind: "phone", phoneE164: result.e164 };
  return {
    kind: "invalid",
    problem: /\p{L}/u.test(text)
      ? "Write an email address or a phone number."
      : phoneProblemMessage(result.problem, country),
  };
}

/** Ready to send: a whole email address or a whole number. */
export function isWholeContact(value: string): boolean {
  const { kind } = readContact(value);
  return kind === "email" || kind === "phone";
}
