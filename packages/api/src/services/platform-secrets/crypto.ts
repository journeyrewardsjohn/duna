/**
 * Sealing and opening platform secrets (VAULT). The same construction the
 * repository already uses for health data and channel tokens (a 32-byte
 * master key from a server setting, a derived key, AES-256-GCM with a random
 * 96-bit nonce), with three additions: a key id on every record so the
 * master key can be rotated, a key derived per secret name (HKDF-SHA256),
 * and the name and key id bound in as authenticated data, so a sealed value
 * moved to another row does not open.
 *
 * Server settings (names only; a value is never printed or logged):
 *
 *   PLATFORM_SECRETS_KEY       base64, 32 bytes. Seals new values.
 *   PLATFORM_SECRETS_KEY_ID    optional label of that key (default `k1`).
 *   PLATFORM_SECRETS_OLD_KEYS  optional, `id:base64,id:base64`. Opens values
 *                              sealed by an earlier key; never seals.
 *
 * To rotate: put the new key in PLATFORM_SECRETS_KEY with a new id, move the
 * old one into PLATFORM_SECRETS_OLD_KEYS, then press Replace on each saved
 * value (it is sealed again with the new key) and drop the old key.
 *
 * Errors carry a code and never a value, a key or a nonce.
 */
import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto";

export const PLATFORM_SECRETS_KEY_SETTING = "PLATFORM_SECRETS_KEY";
const KEY_ID_SETTING = "PLATFORM_SECRETS_KEY_ID";
const OLD_KEYS_SETTING = "PLATFORM_SECRETS_OLD_KEYS";
const DEFAULT_KEY_ID = "k1";
const KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const HKDF_SALT = Buffer.from("duna-platform-secrets-v1", "utf8");

type Environment = Readonly<Record<string, string | undefined>>;

export type PlatformSecretCryptoCode =
  "KEY_NOT_CONFIGURED" | "KEY_INVALID" | "KEY_UNAVAILABLE" | "TAMPERED";

export class PlatformSecretCryptoError extends Error {
  constructor(readonly code: PlatformSecretCryptoCode) {
    super(`Platform secret could not be processed (${code}).`);
  }
}

export interface SealedPlatformSecret {
  readonly ciphertext: string;
  readonly nonce: string;
  readonly authTag: string;
  readonly keyId: string;
}

export interface PlatformSecretKeyring {
  readonly currentKeyId: string;
  readonly keys: ReadonlyMap<string, Buffer>;
}

function decodeKey(encoded: string): Buffer {
  const key = Buffer.from(encoded.trim(), "base64");
  if (key.length !== 32) throw new PlatformSecretCryptoError("KEY_INVALID");
  return key;
}

/** The keys this runtime holds, or a coded refusal. Never logs. */
export function loadPlatformSecretKeyring(
  environment: Environment = process.env,
): PlatformSecretKeyring {
  const current = environment[PLATFORM_SECRETS_KEY_SETTING]?.trim();
  if (!current) throw new PlatformSecretCryptoError("KEY_NOT_CONFIGURED");
  const currentKeyId = environment[KEY_ID_SETTING]?.trim() || DEFAULT_KEY_ID;
  if (!KEY_ID_PATTERN.test(currentKeyId))
    throw new PlatformSecretCryptoError("KEY_INVALID");
  const keys = new Map<string, Buffer>();
  for (const entry of (environment[OLD_KEYS_SETTING] ?? "").split(",")) {
    if (!entry.trim()) continue;
    const at = entry.indexOf(":");
    const id = at > 0 ? entry.slice(0, at).trim() : "";
    if (!KEY_ID_PATTERN.test(id))
      throw new PlatformSecretCryptoError("KEY_INVALID");
    keys.set(id, decodeKey(entry.slice(at + 1)));
  }
  // The current key wins if an old entry reuses its id.
  keys.set(currentKeyId, decodeKey(current));
  return { currentKeyId, keys };
}

/** Why sealing is unavailable here, or null when a key is set and valid. */
export function platformSecretKeyProblem(
  environment: Environment = process.env,
): "KEY_NOT_CONFIGURED" | "KEY_INVALID" | null {
  try {
    loadPlatformSecretKeyring(environment);
    return null;
  } catch (error) {
    return error instanceof PlatformSecretCryptoError &&
      error.code === "KEY_NOT_CONFIGURED"
      ? "KEY_NOT_CONFIGURED"
      : "KEY_INVALID";
  }
}

function secretKey(master: Buffer, name: string): Buffer {
  return Buffer.from(hkdfSync("sha256", master, HKDF_SALT, name, 32));
}

const bound = (name: string, keyId: string) =>
  Buffer.from(`${name}\n${keyId}`, "utf8");

/** Seals a value under the current key with a fresh random nonce. */
export function sealPlatformSecret(
  name: string,
  plaintext: string,
  keyring: PlatformSecretKeyring = loadPlatformSecretKeyring(),
): SealedPlatformSecret {
  const master = keyring.keys.get(keyring.currentKeyId);
  if (!master) throw new PlatformSecretCryptoError("KEY_UNAVAILABLE");
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretKey(master, name), nonce);
  cipher.setAAD(bound(name, keyring.currentKeyId));
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  return {
    ciphertext: ciphertext.toString("base64"),
    nonce: nonce.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    keyId: keyring.currentKeyId,
  };
}

/** Opens a sealed value with the key its `keyId` names, or refuses. */
export function openPlatformSecret(
  name: string,
  sealed: SealedPlatformSecret,
  keyring: PlatformSecretKeyring = loadPlatformSecretKeyring(),
): string {
  const master = keyring.keys.get(sealed.keyId);
  if (!master) throw new PlatformSecretCryptoError("KEY_UNAVAILABLE");
  const nonce = Buffer.from(sealed.nonce, "base64");
  const authTag = Buffer.from(sealed.authTag, "base64");
  if (nonce.length !== 12 || authTag.length !== 16)
    throw new PlatformSecretCryptoError("TAMPERED");
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      secretKey(master, name),
      nonce,
      { authTagLength: 16 },
    );
    decipher.setAAD(bound(name, sealed.keyId));
    decipher.setAuthTag(authTag);
    return Buffer.concat([
      decipher.update(Buffer.from(sealed.ciphertext, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    // Wrong key, changed ciphertext, nonce, tag, name or key id.
    throw new PlatformSecretCryptoError("TAMPERED");
  }
}
