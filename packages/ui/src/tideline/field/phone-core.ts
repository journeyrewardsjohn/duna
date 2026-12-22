/**
 * PhoneInput rules with no React in them (tested in `phone-core.test.ts`).
 * The value a form holds is E.164 once the number is whole. Until then it is
 * what the person has typed behind their country's code, so a half-written
 * number is never lost and never passes for a whole one.
 */
import {
  callingCodeOf,
  countryOfTyped,
  formatPhoneTyping,
  mainCountryOfCode,
  type PhoneCountry,
  phoneProblemMessage,
  readContact,
  readPhone,
  splitPhone,
} from "@duna/core/phone";

export interface PhoneDraft {
  readonly country: PhoneCountry;
  /** The number box, as shown. */
  readonly text: string;
}

export function draftFrom(value: string, fallback: PhoneCountry): PhoneDraft {
  const { country, national } = splitPhone(value, fallback);
  return { country, text: national };
}

/** What the form stores for a draft: "" when empty, E.164 when whole. */
export function valueOf(draft: PhoneDraft): string {
  const result = readPhone(draft.text, draft.country);
  if (result.ok) return result.e164;
  if (result.problem === "empty") return "";
  const text = draft.text.trim();
  return text.startsWith("+")
    ? text
    : `${callingCodeOf(draft.country)} ${text}`;
}

/** The message for a number that is not whole yet; "" when all is well. */
export function problemOf(draft: PhoneDraft): string {
  const result = readPhone(draft.text, draft.country);
  return result.ok || result.problem === "empty"
    ? ""
    : phoneProblemMessage(result.problem, draft.country);
}

/**
 * One edit in the number box. Typing "+44" moves the country along. Text is
 * formatted only while typing at the end: rewriting it around a caret in the
 * middle, or under a Backspace, would fight the person.
 */
export function typeInto(
  draft: PhoneDraft,
  text: string,
  { atEnd, deleting }: { readonly atEnd: boolean; readonly deleting: boolean },
): PhoneDraft {
  const country = countryOfTyped(text, draft.country) ?? draft.country;
  return {
    country,
    text: atEnd && !deleting ? formatPhoneTyping(text, country) : text,
  };
}

/** Leaving the box: a whole number settles into how its country writes it. */
export function settle(draft: PhoneDraft): PhoneDraft {
  const result = readPhone(draft.text, draft.country);
  return result.ok ? draftFrom(result.e164, result.country) : draft;
}

/** Choosing a country keeps the digits, without a code typed for another. */
export function withCountry(
  draft: PhoneDraft,
  country: PhoneCountry,
): PhoneDraft {
  const result = readPhone(draft.text, draft.country);
  const national =
    draft.text.trim().startsWith("+") && result.ok
      ? draftFrom(result.e164, result.country).text
      : draft.text.trim().startsWith("+")
        ? ""
        : draft.text;
  return { country, text: formatPhoneTyping(national, country) };
}

/** "phone" once the text can only be a number: digits, no letters, no "@". */
export function contactKind(text: string): "empty" | "phone" | "email" {
  const value = text.trim();
  if (!value) return "empty";
  return /^[+(]?\d[\d\s().\-/]*$|^\+$/.test(value) ? "phone" : "email";
}

export function contactProblem(draft: PhoneDraft): string {
  const kind = contactKind(draft.text);
  if (kind === "phone") return problemOf(draft);
  if (kind === "empty") return "";
  const result = readContact(draft.text, draft.country);
  return result.kind === "invalid" ? result.problem : "";
}

/**
 * How well a country answers what was typed in the list's search; 0 hides it.
 * "44" and "+44" lead with the United Kingdom, then the islands that share
 * its code, and never show Angola (+244). "uni" leads with the United ones.
 */
export function countryRank(
  country: {
    readonly value: string;
    readonly name: string;
    readonly callingCode: string;
  },
  query: string,
): number {
  const plain = (text: string) =>
    text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
  const wanted = plain(query);
  if (!wanted) return 1;
  const digits = wanted.replace(/[\s+()-]/g, "");
  if (/^\d+$/.test(digits)) {
    const code = country.callingCode.replace(/\D/g, "");
    if (code !== digits) return code.startsWith(digits) ? 1 : 0;
    return (mainCountryOfCode[code] ?? country.value) === country.value ? 3 : 2;
  }
  const name = plain(country.name);
  if (plain(country.value) === wanted || name.startsWith(wanted)) return 3;
  return name.includes(` ${wanted}`) ? 2 : name.includes(wanted) ? 1 : 0;
}
