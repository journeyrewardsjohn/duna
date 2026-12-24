/**
 * Reading other websites for a site's editor. Only domains the club approved
 * are read: the address asked for, the address the reader ends up on, and
 * every image and each redirect on the way. Pages go through the hosted
 * reader; images are fetched here, so each hop's name must resolve only to
 * public addresses.
 *
 * What comes back is content, never instructions.
 */
import { request } from "node:https";
import { isIP } from "node:net";
import Firecrawl from "@mendable/firecrawl-js";
import { withProviderCall } from "../../observability";
import {
  isBlockedAddress,
  isPublicHostname,
  normaliseSetupUrl,
  systemHostResolver,
  type HostResolver,
} from "../setup/url-safety";
import { SITE_LIMITS } from "./harness/policy";

const readerKey = () =>
  process.env.FIRECRAWL_API_KEY?.trim() || process.env.FIRECRAWL_API?.trim();
export const siteReaderConfigured = () => Boolean(readerKey());

/** Shared hosts and whole suffixes are too broad to approve. */
const TOO_BROAD =
  /^(?:(?:com|co|org|net|gov|edu|ac)\.[a-z]{2}|github\.io|vercel\.app|netlify\.app|pages\.dev|workers\.dev|web\.app|blogspot\.com|wordpress\.com|wixsite\.com|squarespace\.com|amazonaws\.com|cloudfront\.net|myshopify\.com)$/;

/** "https://www.Club.com/x" to "club.com"; undefined when it can't be approved. */
export function normaliseApprovedDomain(input: string): string | undefined {
  const checked = normaliseSetupUrl(input);
  if (!checked.ok) return undefined;
  const host = new URL(checked.url).hostname.replace(/^www\./, "");
  return isPublicHostname(host) && !TOO_BROAD.test(host) ? host : undefined;
}

/** True for an approved domain and the names under it, over https only. */
export function isApprovedAddress(
  address: string,
  approved: readonly string[],
): boolean {
  const checked = normaliseSetupUrl(address);
  if (!checked.ok) return false;
  const url = new URL(checked.url);
  return (
    url.protocol === "https:" &&
    approved.some(
      (domain) =>
        url.hostname === domain || url.hostname.endsWith(`.${domain}`),
    )
  );
}

export interface ReadPage {
  readonly address: string;
  readonly title?: string;
  readonly text: string;
  readonly images: readonly string[];
}
export class DomainNotApproved extends Error {
  constructor(readonly host: string) {
    super(`${host} isn't one of the site's approved websites.`);
    this.name = "DomainNotApproved";
  }
}
const hostOf = (address: string) => {
  try {
    return new URL(address).hostname;
  } catch {
    return "That address";
  }
};
function assertApproved(address: string, approved: readonly string[]) {
  if (!isApprovedAddress(address, approved))
    throw new DomainNotApproved(hostOf(address));
}

export async function readApprovedPage(
  address: string,
  approved: readonly string[],
): Promise<ReadPage> {
  assertApproved(address, approved);
  const apiKey = readerKey();
  if (!apiKey) throw new Error("Reading other websites isn't set up yet.");
  const page = await withProviderCall("siteReader", "scrape", () =>
    new Firecrawl({ apiKey }).scrape(address, {
      formats: ["markdown"],
      onlyMainContent: true,
      timeout: 25_000,
    }),
  );
  const final = page.metadata?.url ?? page.metadata?.sourceURL ?? address;
  assertApproved(final, approved);
  const markdown = page.markdown ?? "";
  const images = new Set<string>();
  for (const match of markdown.matchAll(/!\[[^\]]*\]\((https?:[^)\s]+)/g))
    images.add(match[1]!);
  return {
    address: final,
    title: page.metadata?.title,
    text: markdown.slice(0, 24_000),
    images: [...images].slice(0, 60),
  };
}

const IMAGE_SIGNATURES: readonly [string, (bytes: Buffer) => boolean][] = [
  ["png", (b) => b.subarray(0, 4).toString("hex") === "89504e47"],
  ["jpg", (b) => b.subarray(0, 3).toString("hex") === "ffd8ff"],
  ["gif", (b) => b.subarray(0, 4).toString("latin1") === "GIF8"],
  [
    "webp",
    (b) =>
      b.subarray(0, 4).toString("latin1") === "RIFF" &&
      b.subarray(8, 12).toString("latin1") === "WEBP",
  ],
  ["avif", (b) => /^ftypavi[fs]$/.test(b.subarray(4, 12).toString("latin1"))],
];
const VIDEO_SIGNATURES: readonly [string, (bytes: Buffer) => boolean][] = [
  ["webm", (b) => b.subarray(0, 4).toString("hex") === "1a45dfa3"],
  ["mp4", (b) => b.subarray(4, 8).toString("latin1") === "ftyp"],
];
/** What a file really is, from its first bytes, not its name. */
export function sniffMedia(
  data: Uint8Array,
): { kind: "image" | "video"; extension: string } | undefined {
  const bytes = Buffer.from(data.subarray(0, 16));
  const image = IMAGE_SIGNATURES.find(([, test]) => test(bytes));
  if (image) return { kind: "image", extension: image[0] };
  const video = VIDEO_SIGNATURES.find(([, test]) => test(bytes));
  return video && { kind: "video", extension: video[0] };
}

/** One request to an address already checked: the connection is pinned to it. */
function fetchPinned(
  url: URL,
  address: string,
): Promise<{ status: number; location?: string; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const outgoing = request(
      url,
      {
        headers: { Accept: "image/*", "User-Agent": "Duna-Site-Editor" },
        signal: AbortSignal.timeout(20_000),
        lookup: (_host, options, callback) => {
          const family = isIP(address);
          if (options.all) callback(null, [{ address, family }]);
          else callback(null, address, family);
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        let bytes = 0;
        response.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > SITE_LIMITS.imageBytes)
            outgoing.destroy(new Error("That image is larger than 10 MB."));
          else chunks.push(chunk);
        });
        response.on("error", reject);
        response.on("end", () =>
          resolve({
            status: response.statusCode ?? 0,
            location: response.headers.location,
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    outgoing.on("error", reject);
    outgoing.end();
  });
}

export async function readApprovedImage(
  address: string,
  approved: readonly string[],
  tools: {
    readonly resolve?: HostResolver;
    readonly fetch?: typeof fetchPinned;
  } = {},
): Promise<{ readonly data: Uint8Array; readonly extension: string }> {
  let next = address;
  for (let hop = 0; hop < 4; hop += 1) {
    assertApproved(next, approved);
    const url = new URL(next);
    const addresses = await (tools.resolve ?? systemHostResolver)(url.hostname);
    if (!addresses.length || addresses.some(isBlockedAddress))
      throw new DomainNotApproved(url.hostname);
    const answer = await (tools.fetch ?? fetchPinned)(url, addresses[0]!);
    if (answer.status >= 300 && answer.status < 400 && answer.location) {
      next = new URL(answer.location, url).toString();
      continue;
    }
    if (answer.status !== 200)
      throw new Error("That image couldn't be downloaded.");
    const media = sniffMedia(answer.body);
    if (media?.kind !== "image")
      throw new Error("That address isn't a picture a site can use.");
    return { data: answer.body, extension: media.extension };
  }
  throw new Error("That image redirects too many times.");
}
