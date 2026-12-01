import { describe, expect, it } from "vitest";
import {
  PASS_CODE_LENGTH,
  PASS_CODE_STATIC_WINDOW,
  encodePassBase32,
  findPassCode,
  formatPassCode,
  parsePassCode,
  passCodeWindowAt,
  passCodeWindowStart,
} from "./pass-code";

const key = "7ZK3M9QW2X4N8RTV5B6C0DEFGH";
const signature = "A1B2C3D4E5F6G";
const code = formatPassCode({
  key,
  window: PASS_CODE_STATIC_WINDOW,
  signature,
});
const legacy = `duna:member:v1:${"a1b2c3d4".repeat(8)}`;

describe("the Duna pass code", () => {
  it("is 48 capitals and digits with no separators", () => {
    expect(code).toHaveLength(PASS_CODE_LENGTH);
    expect(code).toMatch(/^DP1[0-9A-HJKMNP-TV-Z]{45}$/);
  });

  it("reads back its parts, whatever the capitals", () => {
    expect(parsePassCode(code)).toEqual({
      key,
      window: PASS_CODE_STATIC_WINDOW,
      signature,
    });
    expect(parsePassCode(` ${code.toLowerCase()} `)?.key).toBe(key);
    expect(parsePassCode(code.slice(0, -1))).toBeUndefined();
    expect(parsePassCode(`${code}0`)).toBeUndefined();
  });

  it("refuses parts outside the alphabet", () => {
    expect(() =>
      formatPassCode({
        key: key.replace("7", "I"),
        window: "000000",
        signature,
      }),
    ).toThrow();
  });

  it("names the 30-second window a moment falls in", () => {
    const at = new Date("2026-12-01T18:00:10.000Z");
    const window = passCodeWindowAt(at);
    expect(window).toHaveLength(6);
    expect(passCodeWindowStart(window)?.toISOString()).toBe(
      "2026-12-01T18:00:00.000Z",
    );
    expect(passCodeWindowAt(new Date(at.getTime() + 30_000))).not.toBe(window);
    expect(passCodeWindowStart(PASS_CODE_STATIC_WINDOW)).toBeUndefined();
  });

  it("encodes bytes as Crockford base 32", () => {
    expect(encodePassBase32(new Uint8Array([0xff, 0xff]), 4)).toBe("ZZZG");
    expect(encodePassBase32(new Uint8Array([0]), 6)).toBe("000000");
  });

  it("finds a code inside what a scanner sends", () => {
    expect(findPassCode(`]Q1${code}\r\n`)).toEqual({ format: "pass", code });
    expect(findPassCode(`\t${code.toLowerCase()}\t`)).toEqual({
      format: "pass",
      code,
    });
    expect(findPassCode(legacy)).toEqual({ format: "member-v1", code: legacy });
    // Caps Lock on a keyboard-wedge scanner.
    expect(findPassCode(legacy.toUpperCase())).toEqual({
      format: "member-v1",
      code: legacy,
    });
  });

  it("never finds a code in ordinary typing", () => {
    for (const text of [
      "Dana Park",
      "DP1 is a format marker",
      "book court 2 for thursday at 5 pm please and thank you very much",
      "duna:member:v1:short",
      "https://duna.coach/app/wallet?card=membership",
    ]) {
      expect(findPassCode(text)).toBeUndefined();
    }
  });

  it("carries nothing about the person", () => {
    // Only the marker, random key, window and signature: no field can hold
    // a name, an email or a member number.
    const parsed = parsePassCode(code)!;
    expect(Object.keys(parsed).sort()).toEqual(["key", "signature", "window"]);
  });
});
