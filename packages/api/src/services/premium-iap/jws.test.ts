import { describe, expect, it } from "vitest";
import {
  createTestChain,
  transactionPayload,
} from "./apple-chain.test-support";
import {
  APPLE_ROOT_CA_G3_SHA256,
  AppleJwsError,
  appleRootCertificates,
  verifyAppleJws,
} from "./jws";

const now = new Date("2026-12-01T12:05:00Z");
const chain = createTestChain();

function failure(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(AppleJwsError);
    // Nothing from the payload leaks into the error.
    expect((error as Error).message).not.toMatch(/2000000000000001|premium/);
    return (error as AppleJwsError).failure;
  }
  return "accepted";
}

describe("data signed by Apple", () => {
  it("pins Apple Root CA - G3, the certificate Apple publishes", () => {
    const roots = appleRootCertificates();
    expect(roots).toHaveLength(1);
    expect(roots[0]!.fingerprint256).toBe(APPLE_ROOT_CA_G3_SHA256);
    expect(roots[0]!.subject).toContain("CN=Apple Root CA - G3");
    expect(roots[0]!.ca).toBe(true);
  });

  it("accepts a payload signed by a leaf that chains to the pinned root", () => {
    const payload = transactionPayload();
    expect(
      verifyAppleJws(chain.sign(payload), { now, roots: chain.roots }),
    ).toEqual(payload);
    // The root in the header is optional: the pinned one is what counts.
    expect(
      verifyAppleJws(chain.sign(payload, { omitRoot: true }), {
        now,
        roots: chain.roots,
      }),
    ).toEqual(payload);
  });

  it("refuses a chain that does not end at Apple's root, whatever the header says", () => {
    const stranger = createTestChain();
    const jws = stranger.sign(transactionPayload());
    // Against the real pinned root (the production path).
    expect(failure(() => verifyAppleJws(jws, { now }))).toBe("untrusted_root");
    // Against another pinned root.
    expect(
      failure(() => verifyAppleJws(jws, { now, roots: chain.roots })),
    ).toBe("untrusted_root");
    // A header that carries a different root than the one that signed.
    expect(
      failure(() =>
        verifyAppleJws(
          chain.sign(transactionPayload(), { swapRoot: stranger.rootDer }),
          { now, roots: chain.roots },
        ),
      ),
    ).toBe("untrusted_root");
  });

  it("refuses a payload changed after signing", () => {
    const [header, , signature] = chain.sign(transactionPayload()).split(".");
    const forged = Buffer.from(
      JSON.stringify(
        transactionPayload({ expiresDate: Date.parse("2036-01-01T00:00:00Z") }),
      ),
    ).toString("base64url");
    expect(
      failure(() =>
        verifyAppleJws(`${header}.${forged}.${signature}`, {
          now,
          roots: chain.roots,
        }),
      ),
    ).toBe("signature");
  });

  it("refuses any algorithm but ES256, and an unsigned token", () => {
    for (const algorithm of ["none", "HS256", "RS256"]) {
      expect(
        failure(() =>
          verifyAppleJws(chain.sign(transactionPayload(), { algorithm }), {
            now,
            roots: chain.roots,
          }),
        ),
      ).toBe("algorithm");
    }
    const [header, payload] = chain.sign(transactionPayload()).split(".");
    expect(
      failure(() =>
        verifyAppleJws(`${header}.${payload}.`, { now, roots: chain.roots }),
      ),
    ).toBe("malformed");
  });

  it("refuses a leaf the intermediate did not sign", () => {
    const broken = createTestChain({ leafIssuedByStranger: true });
    expect(
      failure(() =>
        verifyAppleJws(broken.sign(transactionPayload()), {
          now,
          roots: broken.roots,
        }),
      ),
    ).toBe("chain");
  });

  it("refuses certificates without Apple's marker extensions", () => {
    for (const options of [
      { leafMarker: false },
      { intermediateMarker: false },
    ]) {
      const unmarked = createTestChain(options);
      expect(
        failure(() =>
          verifyAppleJws(unmarked.sign(transactionPayload()), {
            now,
            roots: unmarked.roots,
          }),
        ),
      ).toBe("certificate_marker");
    }
  });

  it("refuses certificates not valid when the payload was signed", () => {
    const lapsed = createTestChain({
      notBefore: new Date("2020-01-01T00:00:00Z"),
      notAfter: new Date("2026-06-01T00:00:00Z"),
    });
    expect(
      failure(() =>
        verifyAppleJws(lapsed.sign(transactionPayload()), {
          now,
          roots: lapsed.roots,
        }),
      ),
    ).toBe("certificate_dates");
    // Signed while the certificates were valid: still accepted afterwards.
    const earlier = transactionPayload({
      signedDate: Date.parse("2026-05-01T00:00:00Z"),
    });
    expect(
      verifyAppleJws(lapsed.sign(earlier), { now, roots: lapsed.roots }),
    ).toEqual(earlier);
  });

  it("refuses a payload dated in the future or without a date", () => {
    for (const signedDate of [now.getTime() + 10 * 60_000, undefined, "now"]) {
      expect(
        failure(() =>
          verifyAppleJws(chain.sign(transactionPayload({ signedDate })), {
            now,
            roots: chain.roots,
          }),
        ),
      ).toBe("signed_date");
    }
  });

  it("refuses what is not a compact JWS", () => {
    for (const value of ["", "a.b", "a.b.c.d", "!!.??.**", "e30.e30.e30"]) {
      expect(
        failure(() => verifyAppleJws(value, { now, roots: chain.roots })),
      ).not.toBe("accepted");
    }
  });
});
