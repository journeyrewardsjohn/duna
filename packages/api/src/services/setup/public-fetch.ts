/**
 * Reads one public https file from Duna's own servers. The address is
 * checked where the connection is made (its name is resolved once, and that
 * answer is what gets connected to), so a name can't answer differently the
 * second time it is asked. Every redirect goes through the same checks.
 */
import { lookup } from "node:dns";
import { get } from "node:https";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";
import type { SetupFailureReason } from "./failure-reasons";
import { isBlockedAddress, normaliseSetupUrl } from "./url-safety";

export type PublicFile =
  | {
      readonly ok: true;
      readonly status: number;
      /** Where the redirects ended. */
      readonly url: string;
      readonly contentType: string;
      readonly bytes: Uint8Array;
    }
  | {
      readonly ok: false;
      readonly reason: Extract<
        SetupFailureReason,
        | "address-not-allowed"
        | "no-such-host"
        | "no-response"
        | "timed-out"
        | "too-large"
      >;
    };

export interface PublicFetchOptions {
  readonly accept: string;
  readonly maxBytes: number;
  readonly timeoutMs?: number;
}

const TIMEOUT_MS = 15_000;
const REDIRECTS = 4;

export async function fetchPublic(
  address: string,
  options: PublicFetchOptions,
): Promise<PublicFile> {
  const signal = AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS);
  let url = address;
  for (let hop = 0; hop <= REDIRECTS; hop += 1) {
    const checked = normaliseSetupUrl(url);
    if (!checked.ok) return { ok: false, reason: "address-not-allowed" };
    const secure = new URL(checked.url);
    secure.protocol = "https:";
    const answer = await request(secure.toString(), options, signal);
    if (!("redirect" in answer)) return answer;
    try {
      url = new URL(answer.redirect, secure).toString();
    } catch {
      return { ok: false, reason: "no-response" };
    }
  }
  return { ok: false, reason: "no-response" };
}

function request(
  url: string,
  { accept, maxBytes }: PublicFetchOptions,
  signal: AbortSignal,
): Promise<PublicFile | { readonly redirect: string }> {
  return new Promise((resolve) => {
    let blocked = false;
    const call = get(
      url,
      {
        headers: {
          accept,
          "accept-encoding": "gzip, deflate, br",
          "accept-language": "en,*;q=0.5",
          "user-agent": "Duna/1.0",
        },
        signal,
        lookup: (hostname, options, done) =>
          lookup(hostname, { ...options, all: true }, (error, found) => {
            if (error) return done(error, "", 0);
            if (
              found.length === 0 ||
              found.some((entry) => isBlockedAddress(entry.address))
            ) {
              blocked = true;
              return done(new Error("Address not allowed"), "", 0);
            }
            if (options.all) return done(null, found);
            done(null, found[0]!.address, found[0]!.family);
          }),
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const { location } = response.headers;
        if (status >= 300 && status < 400 && location) {
          response.destroy();
          return resolve({ redirect: location });
        }
        const parts: Buffer[] = [];
        let size = 0;
        response.on("data", (part: Buffer) => {
          size += part.length;
          if (size > maxBytes) {
            resolve({ ok: false, reason: "too-large" });
            return response.destroy();
          }
          parts.push(part);
        });
        response.on("end", () => {
          const bytes = unpack(
            Buffer.concat(parts),
            response.headers["content-encoding"],
            maxBytes,
          );
          resolve(
            bytes
              ? {
                  ok: true,
                  status,
                  url,
                  contentType: response.headers["content-type"] ?? "",
                  bytes: new Uint8Array(bytes),
                }
              : { ok: false, reason: "too-large" },
          );
        });
        response.on("error", () =>
          resolve({
            ok: false,
            reason: signal.aborted ? "timed-out" : "no-response",
          }),
        );
      },
    );
    call.on("error", (error: NodeJS.ErrnoException) =>
      resolve({
        ok: false,
        reason: blocked
          ? "address-not-allowed"
          : signal.aborted
            ? "timed-out"
            : error.code === "ENOTFOUND"
              ? "no-such-host"
              : "no-response",
      }),
    );
  });
}

/** Never unpacks past the limit, so a small file can't fill the memory. */
function unpack(
  bytes: Buffer,
  encoding: string | undefined,
  maxOutputLength: number,
): Buffer | undefined {
  try {
    switch (encoding?.trim().toLowerCase()) {
      case "gzip":
      case "x-gzip":
        return gunzipSync(bytes, { maxOutputLength });
      case "deflate":
        return inflateSync(bytes, { maxOutputLength });
      case "br":
        return brotliDecompressSync(bytes, { maxOutputLength });
      default:
        return bytes;
    }
  } catch {
    return undefined;
  }
}
