/**
 * The addresses of preview links, light enough for HQ's proxy: it reads
 * these on every request, before any page or service loads.
 */
import {
  getDatabase,
  websitePreviews,
  websiteSites,
  websiteSources,
} from "@duna/db";
import { eq } from "drizzle-orm";

export const PREVIEW_CODE = /^[a-z0-9]{20}$/;

/**
 * Where previews are served, like "preview.duna.page": each on its own
 * address, `code.preview.duna.page`, so a version nobody has published never
 * shares an address (or a sign-in) with the live site or HQ.
 */
export function previewHost(): string | undefined {
  const host = process.env.DUNA_SITE_PREVIEW_HOST?.trim().toLowerCase();
  return host && /^preview\.[a-z0-9.-]+(?::\d+)?$/.test(host)
    ? host
    : undefined;
}
/** The preview a request's host names, if it is one. */
export function previewCodeOf(host: string | null): string | undefined {
  const base = previewHost();
  if (!base || !host?.toLowerCase().endsWith(`.${base}`)) return undefined;
  const code = host.toLowerCase().slice(0, -base.length - 1);
  return PREVIEW_CODE.test(code) ? code : undefined;
}
export function previewOrigin(code: string): string | undefined {
  const base = previewHost();
  if (!base) return undefined;
  const local = /^preview\.localhost(?::|$)/.test(base);
  return `${local ? "http" : "https"}://${code}.${base}`;
}
/** A page of the site, or its home page for anything that isn't one. */
export const sitePath = (path: string | null | undefined) =>
  path &&
  path.length <= 300 &&
  /^\/(?:[A-Za-z0-9_.~%-]+(?:\/[A-Za-z0-9_.~%-]+)*\/?)?$/.test(path)
    ? path
    : "/";

/** The one address that may show this preview's editor in a frame. */
export async function previewAddress(
  code: string,
): Promise<string | undefined> {
  if (!PREVIEW_CODE.test(code)) return undefined;
  const [row] = await getDatabase()
    .select({ domain: websiteSites.domain, address: websiteSources.address })
    .from(websitePreviews)
    .innerJoin(websiteSites, eq(websiteSites.id, websitePreviews.siteId))
    .innerJoin(websiteSources, eq(websiteSources.siteId, websiteSites.id))
    .where(eq(websitePreviews.code, code));
  return row && (row.domain ?? row.address);
}
