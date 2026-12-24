/**
 * A school's own mark, taken from the icon its website gives to phones and
 * browsers. The address is the school's, never the visitor's: only a school
 * in the catalog can be asked for, by its catalog id. Duna keeps no copy
 * beyond the response cache, and a school without a usable icon keeps its
 * monogram.
 */
import { sniffMedia } from "./brand/sniff";
import { universityDomain } from "./rating-onboarding/universities";
import { collegeDomains } from "./recruiting/colleges";
import { fetchPublic } from "./setup/public-fetch";

const PAGE_BYTES = 3_000_000;
const ICON_BYTES = 1_000_000;
const MIN_EDGE = 48;
const TIMEOUT_MS = 5_000;
/** One school never holds a request longer than this. */
const TOTAL_MS = 12_000;

export type CollegeLogo = {
  readonly bytes: Uint8Array;
  readonly contentType: string;
};
export type FetchFile = (
  url: string,
  maxBytes: number,
  options: { readonly accept: string; readonly timeoutMs: number },
) => Promise<
  | { readonly ok: true; readonly bytes: Uint8Array; readonly url: string }
  | { readonly ok: false }
>;

const fetchFound: FetchFile = async (url, maxBytes, options) => {
  const answer = await fetchPublic(url, { ...options, maxBytes });
  return answer.ok && answer.status === 200 ? answer : { ok: false };
};

const attribute = (tag: string, name: string) => {
  const found = new RegExp(
    `\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    "i",
  ).exec(tag);
  return (found?.[1] ?? found?.[2] ?? found?.[3])?.replaceAll("&amp;", "&");
};

/** The page's icons, the best for a 48 to 96 px mark first. */
export function iconLinks(html: string, base: string): string[] {
  const icons: { url: string; score: number }[] = [];
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = attribute(tag, "rel")?.toLowerCase().split(/\s+/) ?? [];
    const touch = rel.some((item) => item.startsWith("apple-touch-icon"));
    if (!touch && !rel.includes("icon")) continue;
    const href = attribute(tag, "href");
    if (!href || href.startsWith("data:")) continue;
    if (/\.(?:svg|ico)(?:\?|$)/i.test(href)) continue;
    const edge = Math.max(
      0,
      ...(attribute(tag, "sizes") ?? "")
        .split(/\s+/)
        .map((size) => Number.parseInt(size, 10) || 0),
    );
    if (!touch && edge < MIN_EDGE) continue;
    let url: URL;
    try {
      url = new URL(href, base);
    } catch {
      continue;
    }
    if (url.protocol === "http:") url.protocol = "https:";
    // Phones round their own corners, so a touch icon is the cleanest.
    icons.push({
      url: url.toString(),
      score: (touch ? 1_000 : 0) + Math.min(edge || 57, 256),
    });
  }
  return [
    ...new Set(icons.sort((a, b) => b.score - a.score).map((icon) => icon.url)),
  ];
}

function usable(bytes: Uint8Array): CollegeLogo | undefined {
  const media = sniffMedia(bytes);
  if (media?.kind !== "image") return undefined;
  const { width, height } = media;
  // A banner squeezed into a square mark is worse than a monogram.
  if (Math.min(width, height) < MIN_EDGE) return undefined;
  if (Math.max(width, height) / Math.min(width, height) > 1.25)
    return undefined;
  return { bytes, contentType: media.contentType };
}

function websitesOf(id: string): string[] {
  const own = collegeDomains(id);
  const domains = own.length ? own : [universityDomain(id) ?? ""];
  return [
    ...new Set(
      domains
        .slice(0, 2)
        .map((domain) => domain.replace(/^www\./, ""))
        .filter(Boolean)
        .flatMap((domain) => [`https://www.${domain}/`, `https://${domain}/`]),
    ),
  ];
}

export async function findCollegeLogo(
  id: string,
  fetchFile: FetchFile = fetchFound,
): Promise<CollegeLogo | undefined> {
  const deadline = Date.now() + TOTAL_MS;
  const read = (url: string, maxBytes: number, accept: string) => {
    const timeoutMs = Math.min(TIMEOUT_MS, deadline - Date.now());
    return timeoutMs > 200
      ? fetchFile(url, maxBytes, { accept, timeoutMs })
      : undefined;
  };
  for (const site of websitesOf(id)) {
    const page = await read(site, PAGE_BYTES, "text/html");
    if (!page?.ok) continue;
    const links = iconLinks(new TextDecoder().decode(page.bytes), page.url);
    const fallback = new URL("/apple-touch-icon.png", page.url).toString();
    for (const url of new Set([...links.slice(0, 3), fallback])) {
      const icon = await read(url, ICON_BYTES, "image/png,image/webp,image/*");
      const logo = icon?.ok ? usable(icon.bytes) : undefined;
      if (logo) return logo;
    }
    return undefined;
  }
  return undefined;
}

const DAY = 86_400;

/** The route both websites serve. Same answer for everybody, so cacheable. */
export async function collegeLogoResponse(
  request: Request,
  id: string,
  fetchFile?: FetchFile,
): Promise<Response> {
  const nothing = (status: number, seconds: number) =>
    new Response(null, {
      status,
      headers: {
        "cache-control": `public, max-age=${seconds}, s-maxage=${seconds}`,
      },
    });
  // A query string would only be a way around the cache.
  if (new URL(request.url).search) return nothing(400, DAY);
  if (!/^[a-z]{2}-[a-z0-9-]{1,120}$/.test(id)) return nothing(404, DAY);
  // No mark is an answer, not a failure: the page keeps its monogram.
  const logo = await findCollegeLogo(id, fetchFile);
  if (!logo) return nothing(204, DAY);
  return new Response(Buffer.from(logo.bytes), {
    headers: {
      "content-type": logo.contentType,
      "cache-control": `public, max-age=${7 * DAY}, s-maxage=${30 * DAY}, stale-while-revalidate=${30 * DAY}`,
      "content-security-policy": "default-src 'none'; sandbox",
      "x-content-type-options": "nosniff",
    },
  });
}
