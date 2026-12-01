/**
 * A stand-in for Apple's signing chain, made fresh in each test run: a root,
 * an intermediate and a leaf certificate with Apple's marker extensions, and
 * a signer for compact JWS. No key is stored in the repository; the keys
 * exist only in the test process.
 *
 * X.509 is written out by hand here (DER) because Node can read
 * certificates but cannot make them.
 */
import {
  X509Certificate,
  generateKeyPairSync,
  randomBytes,
  sign,
  type KeyObject,
} from "node:crypto";

function length(size: number): Buffer {
  if (size < 0x80) return Buffer.from([size]);
  const bytes: number[] = [];
  for (let rest = size; rest > 0; rest = Math.floor(rest / 256)) {
    bytes.unshift(rest % 256);
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function tlv(tag: number, ...content: readonly Buffer[]): Buffer {
  const body = Buffer.concat(content);
  return Buffer.concat([Buffer.from([tag]), length(body.length), body]);
}

const sequence = (...content: readonly Buffer[]) => tlv(0x30, ...content);

function objectIdentifier(dotted: string): Buffer {
  const [first, second, ...rest] = dotted.split(".").map(Number) as [
    number,
    number,
    ...number[],
  ];
  const bytes = [first * 40 + second];
  for (const arc of rest) {
    const group = [arc % 128];
    for (
      let value = Math.floor(arc / 128);
      value > 0;
      value = Math.floor(value / 128)
    ) {
      group.unshift((value % 128) | 0x80);
    }
    bytes.push(...group);
  }
  return tlv(0x06, Buffer.from(bytes));
}

function name(commonName: string): Buffer {
  return sequence(
    tlv(
      0x31,
      sequence(objectIdentifier("2.5.4.3"), tlv(0x0c, Buffer.from(commonName))),
    ),
  );
}

function utcTime(date: Date): Buffer {
  const text = `${date.toISOString().replace(/[-:T]/g, "").slice(2, 14)}Z`;
  return tlv(0x17, Buffer.from(text));
}

const ECDSA_SHA256 = sequence(objectIdentifier("1.2.840.10045.4.3.2"));

export const APPLE_LEAF_MARKER = "1.2.840.113635.100.6.11.1";
export const APPLE_INTERMEDIATE_MARKER = "1.2.840.113635.100.6.2.1";

function extension(oid: string, value: Buffer, critical = false): Buffer {
  return sequence(
    objectIdentifier(oid),
    ...(critical ? [tlv(0x01, Buffer.from([0xff]))] : []),
    tlv(0x04, value),
  );
}

interface Party {
  readonly commonName: string;
  readonly privateKey: KeyObject;
  readonly publicKey: KeyObject;
}

function party(commonName: string): Party {
  return {
    commonName,
    ...generateKeyPairSync("ec", { namedCurve: "prime256v1" }),
  };
}

function issue(input: {
  readonly subject: Party;
  readonly issuer: Party;
  readonly authority: boolean;
  readonly marker?: string;
  readonly notBefore: Date;
  readonly notAfter: Date;
}): Buffer {
  const extensions = [
    extension(
      "2.5.29.19",
      sequence(...(input.authority ? [tlv(0x01, Buffer.from([0xff]))] : [])),
      true,
    ),
    ...(input.marker
      ? [extension(input.marker, Buffer.from([0x05, 0x00]))]
      : []),
  ];
  const body = sequence(
    tlv(0xa0, tlv(0x02, Buffer.from([0x02]))),
    tlv(0x02, Buffer.concat([Buffer.from([0x01]), randomBytes(8)])),
    ECDSA_SHA256,
    name(input.issuer.commonName),
    sequence(utcTime(input.notBefore), utcTime(input.notAfter)),
    name(input.subject.commonName),
    input.subject.publicKey.export({ type: "spki", format: "der" }),
    tlv(0xa3, sequence(...extensions)),
  );
  const signature = sign("sha256", body, input.issuer.privateKey);
  return sequence(
    body,
    ECDSA_SHA256,
    tlv(0x03, Buffer.from([0x00]), signature),
  );
}

export interface TestChainOptions {
  readonly leafMarker?: boolean;
  readonly intermediateMarker?: boolean;
  readonly notBefore?: Date;
  readonly notAfter?: Date;
  /** Sign the leaf with a key that is not the intermediate's. */
  readonly leafIssuedByStranger?: boolean;
}

export interface TestChain {
  readonly root: X509Certificate;
  /** The pinned roots to hand the verifier. */
  readonly roots: readonly X509Certificate[];
  /** A compact JWS over `payload`, signed by the leaf. */
  readonly sign: (
    payload: Record<string, unknown>,
    options?: {
      readonly algorithm?: string;
      readonly omitRoot?: boolean;
      readonly swapRoot?: Buffer;
    },
  ) => string;
  readonly rootDer: Buffer;
}

export function createTestChain(options: TestChainOptions = {}): TestChain {
  const notBefore = options.notBefore ?? new Date("2025-01-01T00:00:00Z");
  const notAfter = options.notAfter ?? new Date("2035-01-01T00:00:00Z");
  const root = party("Test Root CA");
  const intermediate = party("Test Worldwide Developer Relations");
  const leaf = party("Test Receipt Signing");
  const rootDer = issue({
    subject: root,
    issuer: root,
    authority: true,
    notBefore,
    notAfter,
  });
  const intermediateDer = issue({
    subject: intermediate,
    issuer: root,
    authority: true,
    marker:
      options.intermediateMarker === false
        ? undefined
        : APPLE_INTERMEDIATE_MARKER,
    notBefore,
    notAfter,
  });
  const leafDer = issue({
    subject: leaf,
    issuer: options.leafIssuedByStranger
      ? { ...party("Stranger"), commonName: intermediate.commonName }
      : intermediate,
    authority: false,
    marker: options.leafMarker === false ? undefined : APPLE_LEAF_MARKER,
    notBefore,
    notAfter,
  });
  const rootCertificate = new X509Certificate(rootDer);
  return {
    root: rootCertificate,
    roots: [rootCertificate],
    rootDer,
    sign(payload, signing = {}) {
      const header = Buffer.from(
        JSON.stringify({
          alg: signing.algorithm ?? "ES256",
          x5c: [
            leafDer.toString("base64"),
            intermediateDer.toString("base64"),
            ...(signing.omitRoot
              ? []
              : [(signing.swapRoot ?? rootDer).toString("base64")]),
          ],
        }),
      ).toString("base64url");
      const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
      const signature = sign("sha256", Buffer.from(`${header}.${body}`), {
        key: leaf.privateKey,
        dsaEncoding: "ieee-p1363",
      }).toString("base64url");
      return `${header}.${body}.${signature}`;
    },
  };
}

/** A signed transaction payload as StoreKit 2 and Apple's server write it. */
export function transactionPayload(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    transactionId: "2000000000000001",
    originalTransactionId: "2000000000000001",
    bundleId: "com.duna.player",
    productId: "com.duna.player.premium.monthly",
    type: "Auto-Renewable Subscription",
    inAppOwnershipType: "PURCHASED",
    environment: "Production",
    originalPurchaseDate: Date.parse("2026-11-20T10:00:00Z"),
    purchaseDate: Date.parse("2026-11-20T10:00:00Z"),
    expiresDate: Date.parse("2026-12-20T10:00:00Z"),
    signedDate: Date.parse("2026-12-01T12:00:00Z"),
    ...overrides,
  };
}

export function renewalPayload(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    originalTransactionId: "2000000000000001",
    productId: "com.duna.player.premium.monthly",
    autoRenewProductId: "com.duna.player.premium.monthly",
    autoRenewStatus: 1,
    environment: "Production",
    signedDate: Date.parse("2026-12-01T12:00:00Z"),
    ...overrides,
  };
}
