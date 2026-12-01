/**
 * Sealing platform secrets: round trip, a nonce per record, tamper
 * detection, the wrong key, and rotation by key id. Every value and key
 * here is made up for the test.
 */
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  loadPlatformSecretKeyring,
  openPlatformSecret,
  platformSecretKeyProblem,
  PlatformSecretCryptoError,
  sealPlatformSecret,
} from "./crypto";

const FAKE = "fake-token-NOT-REAL-0123456789-abcd";
const NAME = "videoService.apiToken";
const key = () => randomBytes(32).toString("base64");
const ring = (environment: Record<string, string>) =>
  loadPlatformSecretKeyring(environment);
const flip = (base64: string) => {
  const bytes = Buffer.from(base64, "base64");
  bytes[0] = bytes[0]! ^ 0x01;
  return bytes.toString("base64");
};
const coded = (code: string) =>
  expect.objectContaining({ code }) as unknown as Error;

describe("platform secret sealing", () => {
  it("opens what it sealed, and the sealed form never holds the value", () => {
    const keys = ring({ PLATFORM_SECRETS_KEY: key() });
    const sealed = sealPlatformSecret(NAME, FAKE, keys);
    expect(openPlatformSecret(NAME, sealed, keys)).toBe(FAKE);
    expect(sealed.keyId).toBe("k1");
    expect(Buffer.from(sealed.nonce, "base64")).toHaveLength(12);
    expect(Buffer.from(sealed.authTag, "base64")).toHaveLength(16);
    const stored = JSON.stringify(sealed);
    expect(stored).not.toContain(FAKE);
    expect(stored).not.toContain(Buffer.from(FAKE).toString("base64"));
  });

  it("uses a new random nonce for every record", () => {
    const keys = ring({ PLATFORM_SECRETS_KEY: key() });
    const sealed = Array.from({ length: 50 }, () =>
      sealPlatformSecret(NAME, FAKE, keys),
    );
    expect(new Set(sealed.map((entry) => entry.nonce)).size).toBe(50);
    expect(new Set(sealed.map((entry) => entry.ciphertext)).size).toBe(50);
  });

  it("refuses a record whose ciphertext, nonce, tag, name or key id changed", () => {
    const keys = ring({
      PLATFORM_SECRETS_KEY: key(),
      PLATFORM_SECRETS_OLD_KEYS: `k0:${key()}`,
    });
    const sealed = sealPlatformSecret(NAME, FAKE, keys);
    for (const changed of [
      { ...sealed, ciphertext: flip(sealed.ciphertext) },
      { ...sealed, nonce: flip(sealed.nonce) },
      { ...sealed, authTag: flip(sealed.authTag) },
      { ...sealed, authTag: sealed.authTag.slice(0, 8) },
      { ...sealed, nonce: "" },
      // The same bytes under another key the server holds.
      { ...sealed, keyId: "k0" },
    ]) {
      expect(() => openPlatformSecret(NAME, changed, keys)).toThrow(
        coded("TAMPERED"),
      );
    }
    // A sealed value moved to another secret's row does not open.
    expect(() =>
      openPlatformSecret("videoService.workspaceId", sealed, keys),
    ).toThrow(coded("TAMPERED"));
  });

  it("does not open with the wrong key, and says nothing about the value", () => {
    const sealed = sealPlatformSecret(
      NAME,
      FAKE,
      ring({ PLATFORM_SECRETS_KEY: key() }),
    );
    let thrown: unknown;
    try {
      openPlatformSecret(NAME, sealed, ring({ PLATFORM_SECRETS_KEY: key() }));
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(PlatformSecretCryptoError);
    expect((thrown as PlatformSecretCryptoError).code).toBe("TAMPERED");
    expect(String((thrown as Error).message)).not.toContain(FAKE);
    expect(String((thrown as Error).stack)).not.toContain(FAKE);
  });

  it("rotates by key id: old records open, new ones use the new key", () => {
    const first = key();
    const second = key();
    const before = ring({ PLATFORM_SECRETS_KEY: first });
    const old = sealPlatformSecret(NAME, FAKE, before);
    expect(old.keyId).toBe("k1");

    const after = ring({
      PLATFORM_SECRETS_KEY: second,
      PLATFORM_SECRETS_KEY_ID: "k2",
      PLATFORM_SECRETS_OLD_KEYS: ` k1:${first} `,
    });
    expect(openPlatformSecret(NAME, old, after)).toBe(FAKE);
    const renewed = sealPlatformSecret(NAME, FAKE, after);
    expect(renewed.keyId).toBe("k2");
    expect(openPlatformSecret(NAME, renewed, after)).toBe(FAKE);

    // Once the old key is dropped, only the re-sealed record opens.
    const later = ring({
      PLATFORM_SECRETS_KEY: second,
      PLATFORM_SECRETS_KEY_ID: "k2",
    });
    expect(openPlatformSecret(NAME, renewed, later)).toBe(FAKE);
    expect(() => openPlatformSecret(NAME, old, later)).toThrow(
      coded("KEY_UNAVAILABLE"),
    );
  });

  it("needs a base64 32-byte key and well-formed key ids", () => {
    expect(platformSecretKeyProblem({})).toBe("KEY_NOT_CONFIGURED");
    expect(platformSecretKeyProblem({ PLATFORM_SECRETS_KEY: "  " })).toBe(
      "KEY_NOT_CONFIGURED",
    );
    expect(
      platformSecretKeyProblem({ PLATFORM_SECRETS_KEY: "too-short" }),
    ).toBe("KEY_INVALID");
    expect(
      platformSecretKeyProblem({
        PLATFORM_SECRETS_KEY: key(),
        PLATFORM_SECRETS_KEY_ID: "not a label",
      }),
    ).toBe("KEY_INVALID");
    expect(
      platformSecretKeyProblem({
        PLATFORM_SECRETS_KEY: key(),
        PLATFORM_SECRETS_OLD_KEYS: "k0",
      }),
    ).toBe("KEY_INVALID");
    expect(platformSecretKeyProblem({ PLATFORM_SECRETS_KEY: key() })).toBe(
      null,
    );
  });
});
