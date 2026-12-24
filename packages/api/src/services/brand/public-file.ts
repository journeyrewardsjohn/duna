/**
 * Reads one file from the public web, safely: https only, no private
 * address, a size and time limit, and every redirect checked again.
 */
import { lookup } from "node:dns";
import { get } from "node:https";
import { isBlockedAddress, normaliseSetupUrl } from "../setup/url-safety";

/** `gone`: asking again will not help. `unreachable`: it may. */
export type FetchedImage =
  | { readonly ok: true; readonly bytes: Uint8Array; readonly url: string }
  | { readonly ok: false; readonly reason: "gone" | "unreachable" };
export type FetchImage = (
  url: string,
  maxBytes: number,
) => Promise<FetchedImage>;
export interface FetchPublicOptions {
  readonly accept?: string;
  readonly timeoutMs?: number;
}

const TIMEOUT_MS = 15_000;
const REDIRECTS = 3;
/**
 * Reads one public https file. The address is checked where the connection
 * is made, so a name can't answer differently the second time it is asked.
 */
export async function fetchPublicFile(
  address: string,
  maxBytes: number,
  options: FetchPublicOptions = {},
): Promise<FetchedImage> {
  let url = address;
  for (let hop = 0; hop <= REDIRECTS; hop += 1) {
    const checked = normaliseSetupUrl(url);
    if (!checked.ok || !checked.url.startsWith("https://"))
      return { ok: false, reason: "gone" };
    const answer = await request(checked.url, maxBytes, options);
    if (!("redirect" in answer)) return answer;
    url = new URL(answer.redirect, checked.url).toString();
  }
  return { ok: false, reason: "gone" };
}

export const fetchPublicImage: FetchImage = (url, maxBytes) =>
  fetchPublicFile(url, maxBytes);

function request(
  url: string,
  maxBytes: number,
  { accept = "image/*", timeoutMs = TIMEOUT_MS }: FetchPublicOptions,
): Promise<FetchedImage | { readonly redirect: string }> {
  return new Promise((resolve) => {
    let blocked = false;
    const call = get(
      url,
      {
        headers: { accept, "user-agent": "Duna/1.0" },
        signal: AbortSignal.timeout(timeoutMs),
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
        if (status !== 200) {
          response.destroy();
          return resolve({
            ok: false,
            reason: status >= 500 || status === 429 ? "unreachable" : "gone",
          });
        }
        const parts: Buffer[] = [];
        let size = 0;
        response.on("data", (part: Buffer) => {
          size += part.length;
          if (size > maxBytes) {
            resolve({ ok: false, reason: "gone" });
            return response.destroy();
          }
          parts.push(part);
        });
        response.on("end", () =>
          resolve({
            ok: true,
            bytes: new Uint8Array(Buffer.concat(parts)),
            url,
          }),
        );
        response.on("error", () =>
          resolve({ ok: false, reason: "unreachable" }),
        );
      },
    );
    call.on("error", () =>
      resolve({ ok: false, reason: blocked ? "gone" : "unreachable" }),
    );
  });
}
