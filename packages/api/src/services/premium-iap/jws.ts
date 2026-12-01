/**
 * Verifies data Apple signed (a StoreKit 2 transaction, a renewal record, an
 * App Store Server Notification): a compact JWS whose header carries the
 * certificate chain (`x5c`).
 *
 * Trusted only when all of this holds:
 * - the algorithm is ES256 and the signature is by the leaf certificate;
 * - the leaf was issued by the intermediate, and the intermediate by a root
 *   this server pins (Apple Root CA - G3). The root sent in the header is
 *   never trusted for itself;
 * - the leaf and the intermediate carry Apple's marker extensions (a receipt
 *   signing leaf, a Worldwide Developer Relations intermediate);
 * - every certificate was valid when the payload was signed, and the payload
 *   is not dated in the future.
 *
 * Nothing the app sends is believed without this. Certificate revocation
 * (OCSP) is not checked here; what a subscription is worth today is always
 * read back from Apple's App Store Server API.
 */
import { X509Certificate, verify } from "node:crypto";

/** Apple Root CA - G3 (valid to 30 April 2039). A public certificate. */
const APPLE_ROOT_CA_G3_PEM = `-----BEGIN CERTIFICATE-----
MIICQzCCAcmgAwIBAgIILcX8iNLFS5UwCgYIKoZIzj0EAwMwZzEbMBkGA1UEAwwS
QXBwbGUgUm9vdCBDQSAtIEczMSYwJAYDVQQLDB1BcHBsZSBDZXJ0aWZpY2F0aW9u
IEF1dGhvcml0eTETMBEGA1UECgwKQXBwbGUgSW5jLjELMAkGA1UEBhMCVVMwHhcN
MTQwNDMwMTgxOTA2WhcNMzkwNDMwMTgxOTA2WjBnMRswGQYDVQQDDBJBcHBsZSBS
b290IENBIC0gRzMxJjAkBgNVBAsMHUFwcGxlIENlcnRpZmljYXRpb24gQXV0aG9y
aXR5MRMwEQYDVQQKDApBcHBsZSBJbmMuMQswCQYDVQQGEwJVUzB2MBAGByqGSM49
AgEGBSuBBAAiA2IABJjpLz1AcqTtkyJygRMc3RCV8cWjTnHcFBbZDuWmBSp3ZHtf
TjjTuxxEtX/1H7YyYl3J6YRbTzBPEVoA/VhYDKX1DyxNB0cTddqXl5dvMVztK517
IDvYuVTZXpmkOlEKMaNCMEAwHQYDVR0OBBYEFLuw3qFYM4iapIqZ3r6966/ayySr
MA8GA1UdEwEB/wQFMAMBAf8wDgYDVR0PAQH/BAQDAgEGMAoGCCqGSM49BAMDA2gA
MGUCMQCD6cHEFl4aXTQY2e3v9GwOAEZLuN+yRhHFD/3meoyhpmvOwgPUnPWTxnS4
at+qIxUCMG1mihDK1A3UT82NQz60imOlM27jbdoXt2QfyFMm+YhidDkLF1vLUagM
6BgD56KyKA==
-----END CERTIFICATE-----`;

/** SHA-256 of Apple Root CA - G3, as Apple publishes it. */
export const APPLE_ROOT_CA_G3_SHA256 =
  "63:34:3A:BF:B8:9A:6A:03:EB:B5:7E:9B:3F:5F:A7:BE:7C:4F:5C:75:6F:30:17:B3:A8:C4:88:C3:65:3E:91:79";

let appleRoots: readonly X509Certificate[] | undefined;

export function appleRootCertificates(): readonly X509Certificate[] {
  appleRoots ??= [new X509Certificate(APPLE_ROOT_CA_G3_PEM)];
  return appleRoots;
}

/** DER of the object identifier 1.2.840.113635.100.6.11.1 (receipt signing). */
const LEAF_MARKER = Buffer.from("060a2a864886f76364060b01", "hex");
/** DER of the object identifier 1.2.840.113635.100.6.2.1 (WWDR intermediate). */
const INTERMEDIATE_MARKER = Buffer.from("060a2a864886f76364060201", "hex");

/** How far ahead of this server's clock a signing date may be. */
const CLOCK_SKEW_MS = 5 * 60_000;

export type AppleJwsFailure =
  | "malformed"
  | "algorithm"
  | "chain"
  | "untrusted_root"
  | "certificate_marker"
  | "certificate_dates"
  | "signature"
  | "signed_date";

export class AppleJwsError extends Error {
  constructor(readonly failure: AppleJwsFailure) {
    super(`Apple signed data was not accepted (${failure}).`);
    this.name = "AppleJwsError";
  }
}

export interface AppleJwsOptions {
  readonly now: Date;
  /** The pinned roots. Tests pass their own; production never does. */
  readonly roots?: readonly X509Certificate[];
}

function decodeJson(segment: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(
      Buffer.from(segment, "base64url").toString("utf8"),
    );
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("not an object");
    }
    return value as Record<string, unknown>;
  } catch {
    throw new AppleJwsError("malformed");
  }
}

function certificate(encoded: unknown): X509Certificate {
  if (typeof encoded !== "string" || encoded.length === 0) {
    throw new AppleJwsError("malformed");
  }
  try {
    return new X509Certificate(Buffer.from(encoded, "base64"));
  } catch {
    throw new AppleJwsError("malformed");
  }
}

function validAt(certificateToCheck: X509Certificate, at: Date): boolean {
  return (
    Date.parse(certificateToCheck.validFrom) <= at.getTime() &&
    at.getTime() <= Date.parse(certificateToCheck.validTo)
  );
}

function issuedBy(child: X509Certificate, parent: X509Certificate): boolean {
  try {
    return child.checkIssued(parent) && child.verify(parent.publicKey);
  } catch {
    return false;
  }
}

/**
 * The verified payload of a compact JWS from Apple. Throws `AppleJwsError`
 * (with no part of the payload in it) when anything does not hold.
 */
export function verifyAppleJws(
  jws: string,
  options: AppleJwsOptions,
): Record<string, unknown> {
  const parts = typeof jws === "string" ? jws.split(".") : [];
  if (parts.length !== 3 || parts.some((part) => part.length === 0)) {
    throw new AppleJwsError("malformed");
  }
  const [headerSegment, payloadSegment, signatureSegment] = parts as [
    string,
    string,
    string,
  ];
  const header = decodeJson(headerSegment);
  if (header.alg !== "ES256") throw new AppleJwsError("algorithm");
  const chain = header.x5c;
  if (!Array.isArray(chain) || chain.length < 2 || chain.length > 3) {
    throw new AppleJwsError("chain");
  }
  const leaf = certificate(chain[0]);
  const intermediate = certificate(chain[1]);

  const roots = options.roots ?? appleRootCertificates();
  const root = roots.find((candidate) => issuedBy(intermediate, candidate));
  if (!root) throw new AppleJwsError("untrusted_root");
  // A root in the header must be the pinned one, byte for byte.
  if (chain.length === 3 && !certificate(chain[2]).raw.equals(root.raw)) {
    throw new AppleJwsError("untrusted_root");
  }
  if (!intermediate.ca || leaf.ca || !issuedBy(leaf, intermediate)) {
    throw new AppleJwsError("chain");
  }
  if (
    !leaf.raw.includes(LEAF_MARKER) ||
    !intermediate.raw.includes(INTERMEDIATE_MARKER)
  ) {
    throw new AppleJwsError("certificate_marker");
  }

  let signed: boolean;
  try {
    signed = verify(
      "sha256",
      Buffer.from(`${headerSegment}.${payloadSegment}`),
      { key: leaf.publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(signatureSegment, "base64url"),
    );
  } catch {
    signed = false;
  }
  if (!signed) throw new AppleJwsError("signature");

  const payload = decodeJson(payloadSegment);
  const signedDate = payload.signedDate;
  if (typeof signedDate !== "number" || !Number.isFinite(signedDate)) {
    throw new AppleJwsError("signed_date");
  }
  if (signedDate > options.now.getTime() + CLOCK_SKEW_MS) {
    throw new AppleJwsError("signed_date");
  }
  const signedAt = new Date(signedDate);
  if (![leaf, intermediate, root].every((entry) => validAt(entry, signedAt))) {
    throw new AppleJwsError("certificate_dates");
  }
  return payload;
}
