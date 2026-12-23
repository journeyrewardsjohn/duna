import { readContact } from "@duna/core/phone";

/** Pure helpers for the claim form. */

export interface ClaimRow {
  readonly firstName: string;
  readonly lastName: string;
  /** A phone (with its country code) or an email, or empty. */
  readonly contact: string;
}

/** One box for a phone or an email, as `ContactInput` fills it. */
export function contactFrom(value: string): {
  readonly email?: string;
  readonly phoneE164?: string;
  readonly error?: string;
} {
  const contact = readContact(value);
  switch (contact.kind) {
    case "none":
      return {};
    case "email":
      return { email: contact.email };
    case "phone":
      // The field stores a number with its country. One without it came from
      // somewhere else, and this form texts people: ask, never guess.
      return value.trim().startsWith("+")
        ? { phoneE164: contact.phoneE164 }
        : { error: "Choose the country code for this number." };
    case "invalid":
      return { error: contact.problem };
  }
}
