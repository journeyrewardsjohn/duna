/**
 * Duna's own website reader, for when the hosted one is not set up or does
 * not answer. It reads the page as the site sends it and never runs its
 * scripts, so a site that is only a script comes back empty and the person
 * is told so. Every address passes the checks in ./public-fetch.ts.
 */
import { SetupReadError } from "./failure-reasons";
import { cssColors, readHtml } from "./html";
import { setupLimits } from "./limits";
import { fetchPublic, type PublicFile } from "./public-fetch";
import type { SetupReaderPage, SetupSiteReader } from "./reader";

const PAGE_BYTES = 4_000_000;
const STYLESHEETS = 4;
const SITEMAP_ADDRESSES = 400;

type Fetch = (
  url: string,
  options: { accept: string; maxBytes: number; timeoutMs: number },
) => Promise<PublicFile>;

function decode(file: PublicFile & { ok: true }): string {
  const charset = /charset=["']?([\w-]+)/i.exec(file.contentType)?.[1];
  try {
    return new TextDecoder(charset ?? "utf-8").decode(file.bytes);
  } catch {
    return new TextDecoder().decode(file.bytes);
  }
}

export function createOwnSetupReader(
  fetchFile: Fetch = fetchPublic,
): SetupSiteReader {
  const text = async (url: string, accept: string, maxBytes: number) => {
    const file = await fetchFile(url, { accept, maxBytes, timeoutMs: 8_000 });
    return file.ok && file.status === 200 ? decode(file) : undefined;
  };

  return {
    async read(url, { discover }): Promise<SetupReaderPage> {
      const file = await fetchFile(url, {
        accept: "text/html,application/xhtml+xml",
        maxBytes: PAGE_BYTES,
        timeoutMs: setupLimits.readerTimeoutMs,
      });
      if (!file.ok) throw new SetupReadError(file.reason);
      const page = { finalUrl: file.url, statusCode: file.status };
      if (file.status >= 400 || !/html|^text\/plain|^$/i.test(file.contentType))
        return { ...page, markdown: "", links: [] };
      const { title, markdown, links, media } = readHtml(
        decode(file),
        file.url,
      );
      if (!discover)
        return { ...page, title, markdown, links: links.map(({ url }) => url) };

      const sheets = await Promise.all(
        media.stylesheets
          .slice(0, STYLESHEETS)
          .map((sheet) =>
            text(sheet, "text/css", 1_500_000).catch(() => undefined),
          ),
      );
      const colors = [
        ...new Set([...media.colors, ...cssColors(sheets.join("\n"))]),
      ];
      const first = (as: string) =>
        media.pictures.find((picture) => picture.as === as)?.url;
      return {
        ...page,
        title,
        markdown,
        links: links.map((link) => link.url),
        labelledLinks: links,
        media: { ...media, colors },
        branding: {
          logo: first("logo"),
          icon: first("icon"),
          photo: first("share"),
          colors: { primary: colors[0], accent: colors[1] },
        },
      };
    },

    async readRobots(origin) {
      const rules = await text(
        new URL("/robots.txt", origin).toString(),
        "text/plain",
        500_000,
      );
      // An HTML page at /robots.txt is a site's 404 page, not rules.
      return !rules || /<html|<body/i.test(rules)
        ? undefined
        : rules.slice(0, 100_000);
    },

    async readSitemap(origin) {
      const read = async (url: string) => {
        const xml = await text(url, "application/xml,text/xml", 2_000_000);
        const addresses = [
          ...(xml ?? "").matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/gi),
        ].map((match) => match[1]!.replaceAll("&amp;", "&"));
        return { index: /<sitemapindex/i.test(xml ?? ""), addresses };
      };
      const main = await read(new URL("/sitemap.xml", origin).toString());
      if (!main.index) return main.addresses.slice(0, SITEMAP_ADDRESSES);
      // The pages first: posts and products are rarely about the club.
      const parts = main.addresses
        .filter((url) => new URL(url, origin).origin === origin)
        .sort((a, b) => Number(/page/.test(b)) - Number(/page/.test(a)));
      const found = await Promise.all(parts.slice(0, 2).map(read));
      return found
        .flatMap((part) => part.addresses)
        .slice(0, SITEMAP_ADDRESSES);
    },
  };
}
