/**
 * Makes an uploaded SVG logo safe to store and serve: only drawing elements
 * and drawing attributes survive. Scripts, event handlers, styles sheets
 * beyond simple class fills, embedded or linked files, animation, foreign
 * content and anything unrecognised are removed; a file that cannot be read
 * as plain SVG is refused. Duna only ever shows a logo through an image
 * element (never inline), so this is a second lock, not the only one.
 */
import { brandLimits } from "./limits";

const ELEMENTS = new Set([
  "svg",
  "g",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "defs",
  "lineargradient",
  "radialgradient",
  "stop",
  "clippath",
  "mask",
  "symbol",
  "use",
  "title",
  "desc",
  "text",
  "tspan",
]);
const TEXT_ELEMENTS = new Set(["title", "desc", "text", "tspan"]);

/** Presentation properties allowed as attributes and in `style` / class rules. */
const PAINT = new Set([
  "fill",
  "fill-rule",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-opacity",
  "opacity",
  "stop-color",
  "stop-opacity",
  "clip-path",
  "clip-rule",
  "mask",
  "font-family",
  "font-size",
  "font-weight",
  "text-anchor",
  "letter-spacing",
]);
const ATTRIBUTES = new Set([
  ...PAINT,
  "id",
  "d",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "dx",
  "dy",
  "fx",
  "fy",
  "width",
  "height",
  "viewBox",
  "points",
  "transform",
  "offset",
  "gradientUnits",
  "gradientTransform",
  "spreadMethod",
  "clipPathUnits",
  "maskUnits",
  "maskContentUnits",
  "preserveAspectRatio",
  "version",
  "href",
  "xlink:href",
]);

const MAX_ELEMENTS = 5_000;

export type SvgResult =
  | {
      readonly ok: true;
      readonly svg: string;
      readonly width: number;
      readonly height: number;
    }
  | { readonly ok: false; readonly reason: string };

const refuse = (reason: string): SvgResult => ({ ok: false, reason });

const escapeText = (value: string) =>
  value
    .replace(
      /&(?!(?:amp|lt|gt|quot|apos|#\d{1,6}|#x[0-9a-f]{1,6});)/gi,
      "&amp;",
    )
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

/** A value that cannot reach outside the file or run anything. */
function safeValue(name: string, raw: string): string | undefined {
  const value = raw.trim();
  if (value.length > 20_000) return undefined;
  // Character references could hide a scheme; a logo's attributes need none.
  if (/&#|\\/.test(value)) return undefined;
  if (/(?:javascript|vbscript|data|file|https?|ftp)\s*:/i.test(value))
    return undefined;
  if (/expression\s*\(|@import|<|>/i.test(value)) return undefined;
  if (name === "href" || name === "xlink:href")
    return /^#[\w.:-]{1,120}$/.test(value) ? value : undefined;
  // url(...) may only point inside this file.
  const urls = value.match(/url\s*\([^)]*\)/gi) ?? [];
  if (
    urls.some(
      (url) => !/^url\s*\(\s*["']?#[\w.:-]{1,120}["']?\s*\)$/i.test(url),
    )
  )
    return undefined;
  return value.replace(/"/g, "&quot;");
}

function declarations(style: string): [string, string][] {
  return style
    .split(";")
    .map((part) => {
      const at = part.indexOf(":");
      return at < 0
        ? undefined
        : ([
            part.slice(0, at).trim().toLowerCase(),
            part.slice(at + 1).trim(),
          ] as [string, string]);
    })
    .filter(
      (pair): pair is [string, string] => Boolean(pair) && PAINT.has(pair![0]),
    );
}

/** `.class { fill: … }` rules from a style sheet; every other rule is ignored. */
function classRules(css: string): Map<string, [string, string][]> {
  const rules = new Map<string, [string, string][]>();
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const match of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const found = declarations(match[2]!);
    for (const selector of match[1]!.split(",")) {
      const name = /^\s*\.([\w-]+)\s*$/.exec(selector)?.[1];
      if (name) rules.set(name, [...(rules.get(name) ?? []), ...found]);
    }
  }
  return rules;
}

const number = (value: string | undefined) => {
  const parsed = value ? Number.parseFloat(value) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
};

export function sanitizeSvg(source: string): SvgResult {
  if (source.length > brandLimits.svgMaxBytes)
    return refuse("That SVG is too large. Use one under 500 KB.");
  if (/<!ENTITY/i.test(source))
    return refuse(
      "That SVG uses features Duna can't accept. Export it as a plain SVG.",
    );
  let text = source
    .replace(/^\uFEFF/, "")
    .replace(/<\?[\s\S]*?\?>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<!DOCTYPE[^>[]*(\[[\s\S]*?\])?[^>]*>/gi, "");
  // Collect simple class rules, then drop every style sheet.
  let css = "";
  text = text.replace(
    /<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi,
    (_, body: string) => {
      css += body.replace(/<!\[CDATA\[|\]\]>/g, "");
      return "";
    },
  );
  text = text.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "");
  const rules = classRules(css);

  const tag =
    /<(\/?)([a-zA-Z][\w:.-]*)((?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>]+))?)*)\s*(\/?)>/g;
  let out = "";
  let last = 0;
  let count = 0;
  let width: number | undefined;
  let height: number | undefined;
  let sawRoot = false;
  /** Depth inside an element that is being dropped with everything in it. */
  let dropped = 0;
  const open: string[] = [];

  const between = (chunk: string) => {
    if (chunk.includes("<")) return false;
    if (
      !dropped &&
      chunk.trim() &&
      TEXT_ELEMENTS.has(open[open.length - 1] ?? "")
    )
      out += escapeText(chunk);
    return true;
  };

  for (const match of text.matchAll(tag)) {
    if (!between(text.slice(last, match.index)))
      return refuse("That SVG could not be read.");
    last = match.index + match[0].length;
    const closing = match[1] === "/";
    const name = match[2]!.toLowerCase();
    const selfClosing = match[4] === "/";
    if (dropped) {
      if (closing) dropped -= 1;
      else if (!selfClosing) dropped += 1;
      continue;
    }
    if (closing) {
      if (open[open.length - 1] !== name)
        return refuse("That SVG could not be read.");
      open.pop();
      out += `</${match[2]}>`;
      continue;
    }
    if (!sawRoot && name !== "svg")
      return refuse("That file is not an SVG image.");
    if (!ELEMENTS.has(name)) {
      if (!selfClosing) dropped = 1;
      continue;
    }
    count += 1;
    if (count > MAX_ELEMENTS)
      return refuse("That SVG is too detailed. Simplify it or upload a PNG.");
    const kept = new Map<string, string>();
    let style = "";
    let classes: string[] = [];
    for (const attribute of match[3]!.matchAll(
      /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/g,
    )) {
      const key = attribute[1]!;
      const value = attribute[2] ?? attribute[3] ?? attribute[4] ?? "";
      if (key === "style") style = value;
      else if (key === "class") classes = value.split(/\s+/).filter(Boolean);
      else if (ATTRIBUTES.has(key)) {
        const safe = safeValue(key, value);
        if (safe !== undefined) kept.set(key, safe);
      }
    }
    // Class rules first, then the element's own style, as CSS would apply them.
    for (const [key, value] of [
      ...classes.flatMap((name) => rules.get(name) ?? []),
      ...declarations(style),
    ]) {
      const safe = safeValue(key, value);
      if (safe !== undefined) kept.set(key, safe);
    }
    if (name === "svg" && !sawRoot) {
      sawRoot = true;
      const box = kept
        .get("viewBox")
        ?.split(/[\s,]+/)
        .map(Number);
      width = box?.length === 4 ? number(String(box[2])) : undefined;
      height = box?.length === 4 ? number(String(box[3])) : undefined;
      width ??= number(kept.get("width"));
      height ??= number(kept.get("height"));
      if (!width || !height)
        return refuse(
          "That SVG has no size. Export it with a viewBox, or upload a PNG.",
        );
      if (!kept.has("viewBox")) kept.set("viewBox", `0 0 ${width} ${height}`);
      kept.set("xmlns", "http://www.w3.org/2000/svg");
      kept.set("xmlns:xlink", "http://www.w3.org/1999/xlink");
    }
    out += `<${match[2]}${[...kept].map(([key, value]) => ` ${key}="${value}"`).join("")}${selfClosing ? "/" : ""}>`;
    if (!selfClosing) open.push(name);
  }
  if (!between(text.slice(last))) return refuse("That SVG could not be read.");
  if (!sawRoot || open.length || dropped || !width || !height)
    return refuse("That SVG could not be read.");
  return { ok: true, svg: out, width, height };
}
