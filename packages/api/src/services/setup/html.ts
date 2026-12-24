/**
 * What a page's HTML says, without running it: its words as plain Markdown,
 * its links with their labels, and every picture, video and colour that
 * could be the club's. Pure functions; nothing here opens an address.
 */
import { type DefaultTreeAdapterMap, parse } from "parse5";

type Node = DefaultTreeAdapterMap["node"];
type Element = DefaultTreeAdapterMap["element"];

export interface SiteLink {
  readonly url: string;
  readonly label: string;
}

export interface SitePicture {
  readonly url: string;
  /** Where the page uses it. */
  readonly as: "logo" | "icon" | "share" | "photo";
  readonly alt?: string;
}

/** Pictures, videos and colours a home page offers, best guesses first. */
export interface SiteMedia {
  readonly pictures: readonly SitePicture[];
  /** MP4 files (never a player on another site). */
  readonly videos: readonly string[];
  /** `#RRGGBB`, the most telling first. */
  readonly colors: readonly string[];
  readonly stylesheets: readonly string[];
}

export interface HtmlReading {
  readonly title?: string;
  readonly markdown: string;
  readonly links: readonly SiteLink[];
  readonly media: SiteMedia;
}

const SKIPPED = new Set([
  "script",
  "style",
  "noscript",
  "template",
  "svg",
  "iframe",
  "canvas",
  "object",
]);
const BLOCKS = new Set(
  "address article aside blockquote dd div dl dt fieldset figcaption figure footer form header hr legend main nav ol p pre section table tbody thead tr ul".split(
    " ",
  ),
);
const MAX_PICTURES = 60;
const MAX_LINKS = 400;

const isElement = (node: Node): node is Element => "tagName" in node;
const attribute = (element: Element, name: string) =>
  element.attrs.find((item) => item.name === name)?.value.trim() || undefined;
const flat = (text: string) => text.replace(/\s+/g, " ").trim();

function textOf(node: Node): string {
  if ("value" in node) return node.value;
  if (isElement(node) && SKIPPED.has(node.tagName)) return "";
  return "childNodes" in node ? node.childNodes.map(textOf).join(" ") : "";
}

/** The largest picture a `srcset` offers. */
function largestOf(srcset: string | undefined): string | undefined {
  if (!srcset) return undefined;
  return srcset
    .split(/,\s+/)
    .map((part) => {
      const [url, size] = part.trim().split(/\s+/);
      return { url, size: Number.parseFloat(size ?? "1") || 1 };
    })
    .sort((left, right) => right.size - left.size)[0]?.url;
}

/** Somebody else's mark on the club's page: a sponsor, or who hosts the site. */
const NOT_THE_CLUBS =
  /sponsor|powered[\s_-]?by|partner|badge|app-?store|google-?play/i;

/** How large an icon says it is; the page offers one mark in many sizes. */
function iconSize(rel: string, href: string, sizes: string | undefined) {
  if (/\.svg(?:$|\?)/i.test(href)) return 1_000;
  const size = Number.parseInt(sizes ?? "", 10);
  return size || (rel.includes("apple-touch") ? 120 : 16);
}

/**
 * Wix writes a tiny blurred stand-in into the page and swaps it by script.
 * The same address without that sizing is the picture itself.
 */
export function fullPicture(url: string): string {
  const wix =
    /^(https:\/\/static\.wixstatic\.com\/media\/[^/]+\.(png|jpe?g|webp))\/v1\//i.exec(
      url,
    );
  return wix
    ? `${decodeURIComponentSafe(wix[1]!)}/v1/fit/w_1600,h_1600,q_85/file.${wix[2]!}`
    : url;
}

export function readHtml(html: string, pageUrl: string): HtmlReading {
  const document = parse(html);
  const links = new Map<string, string>();
  const pictures = new Map<string, SitePicture>();
  const videos = new Set<string>();
  const stylesheets = new Set<string>();
  const css: string[] = [];
  let icon: { href: string; size: number } | undefined;
  let themeColor: string | undefined;
  let title: string | undefined;
  let base = pageUrl;

  const absolute = (value: string | undefined): string | undefined => {
    if (!value || /^(?:data|blob|javascript|about):/i.test(value)) return;
    try {
      const url = new URL(value, base);
      if (url.protocol === "http:") url.protocol = "https:";
      return url.protocol === "https:" ? url.toString() : undefined;
    } catch {
      return undefined;
    }
  };
  const picture = (
    value: string | undefined,
    as: SitePicture["as"],
    alt?: string,
  ) => {
    const found = absolute(value);
    const url = found && fullPicture(found);
    if (!url || (pictures.has(url) && as !== "logo")) return;
    if (NOT_THE_CLUBS.test(`${alt ?? ""} ${new URL(url).pathname}`)) return;
    if (pictures.size >= MAX_PICTURES && as === "photo") return;
    pictures.set(url, { url, as, ...(alt ? { alt: alt.slice(0, 160) } : {}) });
  };
  const video = (value: string | undefined) => {
    const url = absolute(value);
    if (url && /\.(?:mp4|m4v)$/i.test(new URL(url).pathname)) videos.add(url);
  };
  const linkedData = (text: string) => {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      return;
    }
    const visit = (value: unknown, depth: number) => {
      if (!value || typeof value !== "object" || depth > 6) return;
      if (Array.isArray(value)) {
        for (const item of value.slice(0, 50)) visit(item, depth + 1);
        return;
      }
      const { logo } = value as { logo?: unknown };
      picture(
        typeof logo === "string"
          ? logo
          : ((logo as { url?: unknown } | undefined)?.url as
              string | undefined),
        "logo",
      );
      for (const item of Object.values(value)) visit(item, depth + 1);
    };
    visit(data, 0);
  };

  let out = "";
  const line = () => {
    if (out && !out.endsWith("\n")) out += "\n";
  };
  const walk = (node: Node, inHeader: boolean, inLogo: boolean): void => {
    if ("value" in node) {
      const text = node.value.replace(/\s+/g, " ");
      if (text === " " && /\s$/.test(out)) return;
      out += /\s$/.test(out) ? text.trimStart() : text;
      return;
    }
    if (!isElement(node)) {
      if ("childNodes" in node)
        for (const child of node.childNodes) walk(child, inHeader, inLogo);
      return;
    }
    const tag = node.tagName;
    const named = `${attribute(node, "class") ?? ""} ${attribute(node, "id") ?? ""}`;
    const header = inHeader || tag === "header" || tag === "nav";
    const logo =
      inLogo || /(?:^|[\s_-])(?:logo|site-?brand|navbar-brand)/i.test(named);

    switch (tag) {
      case "base":
        base = absolute(attribute(node, "href")) ?? base;
        return;
      case "title":
        title ??= flat(textOf(node)) || undefined;
        return;
      case "meta": {
        const name = (
          attribute(node, "property") ??
          attribute(node, "name") ??
          ""
        ).toLowerCase();
        const content = attribute(node, "content");
        if (/^(?:og:image(?::url|:secure_url)?|twitter:image)$/.test(name))
          picture(content, /logo/i.test(content ?? "") ? "logo" : "share");
        if (/^og:video/.test(name)) video(content);
        if (name === "theme-color") themeColor ??= content;
        if (name === "description" && content) out += `${flat(content)}\n`;
        return;
      }
      case "link": {
        const rel = (attribute(node, "rel") ?? "").toLowerCase();
        const href = attribute(node, "href");
        if (href && /\bicon\b|apple-touch-icon/.test(rel)) {
          const size = iconSize(rel, href, attribute(node, "sizes"));
          if (size > (icon?.size ?? 0)) icon = { href, size };
        }
        if (/\bstylesheet\b/.test(rel)) {
          const url = absolute(href);
          if (url) stylesheets.add(url);
        }
        return;
      }
      case "style":
        css.push(
          node.childNodes.map((c) => ("value" in c ? c.value : "")).join(""),
        );
        return;
      case "script":
        if (attribute(node, "type") === "application/ld+json")
          linkedData(
            node.childNodes.map((c) => ("value" in c ? c.value : "")).join(""),
          );
        return;
      case "br":
        line();
        return;
      case "img": {
        const alt = attribute(node, "alt");
        const source =
          largestOf(
            attribute(node, "srcset") ?? attribute(node, "data-srcset"),
          ) ??
          attribute(node, "data-src") ??
          attribute(node, "data-lazy-src") ??
          attribute(node, "src");
        const isLogo =
          logo ||
          /\blogo\b/i.test(alt ?? "") ||
          /logo/i.test(source ?? "") ||
          header;
        picture(source, isLogo ? "logo" : "photo", alt);
        return;
      }
      case "video":
        picture(attribute(node, "poster"), "photo");
        video(attribute(node, "src") ?? attribute(node, "data-src"));
        break;
      case "source":
        if (attribute(node, "srcset"))
          picture(
            largestOf(attribute(node, "srcset")),
            logo || header ? "logo" : "photo",
          );
        video(attribute(node, "src") ?? attribute(node, "data-src"));
        return;
    }
    const style = attribute(node, "style");
    if (style) {
      css.push(`x{${style}}`);
      for (const [, url] of style.matchAll(/url\(\s*["']?([^"')]+)/gi))
        picture(url, logo || /logo/i.test(url!) ? "logo" : "photo");
    }
    if (SKIPPED.has(tag)) return;

    if (tag === "a") {
      const href = attribute(node, "href");
      const label = flat(textOf(node));
      const before = out;
      for (const child of node.childNodes) walk(child, header, logo);
      if (!href || /^(?:#|javascript:)/i.test(href)) return;
      if (/^(?:mailto|tel):/i.test(href)) {
        const value = decodeURIComponentSafe(
          href.replace(/^[a-z]+:/i, "").split("?")[0]!,
        );
        if (value && !label.includes(value)) out += ` ${value} `;
        return;
      }
      let url: string;
      try {
        url = new URL(href, base).toString();
      } catch {
        return;
      }
      if (links.size < MAX_LINKS && !links.get(url)) links.set(url, label);
      // Other sites' addresses stay readable: a club's Instagram is a fact.
      if (new URL(url).hostname !== new URL(pageUrl).hostname)
        out = `${before}[${label}](${url}) `;
      return;
    }
    const heading = /^h([1-6])$/.exec(tag);
    if (heading) {
      line();
      out += `\n${"#".repeat(Number(heading[1]))} `;
    } else if (tag === "li") {
      line();
      out += "- ";
    } else if (BLOCKS.has(tag)) line();
    else if (tag === "td" || tag === "th") out += " | ";
    for (const child of node.childNodes) walk(child, header, logo);
    if (heading || tag === "li" || BLOCKS.has(tag)) line();
  };
  walk(document, false, false);
  picture((icon as { href: string } | undefined)?.href, "icon");

  // Page builders keep a background video's address in their own data.
  for (const [match] of html
    .replaceAll("\\/", "/")
    .matchAll(/https?:\/\/[^\s"'<>\\()]+?\.(?:mp4|m4v)\b/gi))
    if (videos.size < 8) video(match);

  return {
    ...(title ? { title } : {}),
    markdown: out
      .split("\n")
      .map((text) => text.replace(/[ \t]+/g, " ").trim())
      .join("\n")
      .replace(/^-\n+(?=[^-\n#])/gm, "- ")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
    links: [...links].map(([url, label]) => ({ url, label })),
    media: {
      pictures: [...pictures.values()],
      videos: [...videos],
      colors: [
        ...new Set([
          ...(themeColor ? cssColors(`x{--brand:${themeColor}}`) : []),
          ...cssColors(css.join("\n")),
        ]),
      ],
      stylesheets: [...stylesheets],
    },
  };
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * The colours a site is built from, the most telling first: one the site
 * itself calls its brand counts far more than one it only uses. Black, white
 * and grey are a page's ground, never a club's colour.
 */
export function cssColors(css: string): string[] {
  const weight = new Map<string, number>();
  const declaration = /([\w-]+)\s*:\s*([^;{}]{1,300})/g;
  for (const [, property, value] of css.matchAll(declaration)) {
    const named = /^--.*(?:primary|brand|accent|theme|main|secondary)/i.test(
      property!,
    );
    const colours = value!.matchAll(
      /#([0-9a-f]{6}|[0-9a-f]{3})\b|rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/gi,
    );
    for (const [, hex, r, g, b] of colours) {
      const rgb = hex
        ? (hex.length === 3
            ? [...hex].map((c) => c + c)
            : hex.match(/../g)!
          ).map((part) => Number.parseInt(part, 16))
        : [r, g, b].map(Number);
      if (rgb.some((part) => part > 255)) continue;
      if (Math.max(...rgb) - Math.min(...rgb) < 32) continue;
      const key =
        `#${rgb.map((part) => part.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
      weight.set(key, (weight.get(key) ?? 0) + (named ? 25 : 1));
    }
  }
  return [...weight]
    .sort((left, right) => right[1] - left[1])
    .slice(0, 12)
    .map(([colour]) => colour);
}
