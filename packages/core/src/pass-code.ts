/**
 * The Duna pass code (docs/product/check-in.md, "The code").
 *
 * One code per person, on every wallet surface. It identifies the PASS to
 * Duna and says nothing else: no name, no email, no member number, no
 * membership. Everything a scan means is decided by the server at the moment
 * of the scan.
 *
 *   DP1 <key:26> <window:6> <signature:13>      48 characters, no separators
 *
 * - `DP1`: format marker (Duna pass, version 1 of this layout).
 * - `key`: the pass, 130 bits of randomness. Revoking a pass retires its key.
 * - `window`: when the code was drawn, in 30-second steps since 1970, or
 *   `000000` for a code that never changes (a printed card, Apple Wallet).
 *   A window is a FACT the server reads, not a gate: an old screenshot still
 *   says whose pass it is.
 * - `signature`: HMAC-SHA-256 of `DP1|key|window` under that pass's own
 *   secret, first 65 bits. Only the server can make or check one.
 *
 * Every character is Crockford base 32 in capitals (0-9, A-Z without I, L, O
 * and U): QR alphanumeric mode, a keyboard-wedge scanner and a person reading
 * it aloud all carry it unchanged, and Caps Lock does not matter.
 *
 * The earlier credential (`duna:member:v1:<token>`, member-credential.ts)
 * keeps resolving.
 */
import { parseDunaMemberCredential } from "./member-credential";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CHARS = "0-9A-HJKMNP-TV-Z";

export const PASS_CODE_MARKER = "DP1";
export const PASS_CODE_KEY_LENGTH = 26;
export const PASS_CODE_WINDOW_LENGTH = 6;
export const PASS_CODE_SIGNATURE_LENGTH = 13;
export const PASS_CODE_LENGTH =
  PASS_CODE_MARKER.length +
  PASS_CODE_KEY_LENGTH +
  PASS_CODE_WINDOW_LENGTH +
  PASS_CODE_SIGNATURE_LENGTH;
/** A code is redrawn every 30 seconds where the surface can redraw. */
export const PASS_CODE_WINDOW_SECONDS = 30;
/** The window of a code that never changes. */
export const PASS_CODE_STATIC_WINDOW = "0".repeat(PASS_CODE_WINDOW_LENGTH);

const passCodePattern = new RegExp(
  `^${PASS_CODE_MARKER}([${CHARS}]{${PASS_CODE_KEY_LENGTH}})([${CHARS}]{${PASS_CODE_WINDOW_LENGTH}})([${CHARS}]{${PASS_CODE_SIGNATURE_LENGTH}})$`,
);
const passCodeInText = new RegExp(
  `${PASS_CODE_MARKER}[${CHARS}]{${PASS_CODE_LENGTH - PASS_CODE_MARKER.length}}`,
  "i",
);
const memberCredentialInText = /duna:member:v1:([a-zA-Z0-9_-]{32,96})/i;

export interface PassCode {
  readonly key: string;
  readonly window: string;
  readonly signature: string;
}

/** Crockford base 32, most significant bits first, zero-padded at the end. */
export function encodePassBase32(bytes: Uint8Array, length: number): string {
  let out = "";
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5 && out.length < length) {
      bits -= 5;
      out += ALPHABET[(buffer >> bits) & 31];
    }
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0 && out.length < length) {
    out += ALPHABET[(buffer << (5 - bits)) & 31];
  }
  return out.padEnd(length, "0").slice(0, length);
}

/** The 30-second window `at` falls in, as the six characters in the code. */
export function passCodeWindowAt(at: Date): string {
  let step = Math.max(
    0,
    Math.floor(at.getTime() / 1000 / PASS_CODE_WINDOW_SECONDS),
  );
  let out = "";
  for (let index = 0; index < PASS_CODE_WINDOW_LENGTH; index += 1) {
    out = ALPHABET[step % 32]! + out;
    step = Math.floor(step / 32);
  }
  return out;
}

/** When a window started; undefined for the static window. */
export function passCodeWindowStart(window: string): Date | undefined {
  if (window === PASS_CODE_STATIC_WINDOW) return undefined;
  let step = 0;
  for (const character of window) {
    const value = ALPHABET.indexOf(character);
    if (value < 0) return undefined;
    step = step * 32 + value;
  }
  return new Date(step * PASS_CODE_WINDOW_SECONDS * 1000);
}

/** The bytes a signature covers. */
export function passCodeSigningInput(key: string, window: string): string {
  return `${PASS_CODE_MARKER}|${key}|${window}`;
}

export function formatPassCode(code: PassCode): string {
  const value = `${PASS_CODE_MARKER}${code.key}${code.window}${code.signature}`;
  if (!passCodePattern.test(value)) {
    throw new Error("Duna pass code parts are invalid.");
  }
  return value;
}

/** Reads exactly one pass code (capitals or not, spaces around it or not). */
export function parsePassCode(value: string): PassCode | undefined {
  const match = passCodePattern.exec(value.trim().toUpperCase());
  return match
    ? { key: match[1]!, window: match[2]!, signature: match[3]! }
    : undefined;
}

export type ScannedPass =
  | { readonly format: "pass"; readonly code: string }
  | { readonly format: "member-v1"; readonly code: string };

/**
 * Finds a pass code inside whatever a scanner sent: a symbology prefix
 * (`]Q1`), a suffix, Tab or Enter, capitals from Caps Lock. Answers the code
 * in its canonical spelling, or undefined when there is none. Never matches
 * ordinary words: both formats need their marker and at least 32 further
 * characters from a narrow alphabet.
 */
export function findPassCode(text: string): ScannedPass | undefined {
  const pass = passCodeInText.exec(text);
  if (pass) return { format: "pass", code: pass[0].toUpperCase() };
  const member = memberCredentialInText.exec(text);
  if (member?.[1]) {
    // The stored token is lower-case hex; Caps Lock must not break it.
    const token = /^[0-9a-f]+$/i.test(member[1])
      ? member[1].toLowerCase()
      : member[1];
    const code = `duna:member:v1:${token}`;
    return parseDunaMemberCredential(code)
      ? { format: "member-v1", code }
      : undefined;
  }
  return undefined;
}
