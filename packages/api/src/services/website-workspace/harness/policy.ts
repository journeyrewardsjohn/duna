/**
 * What a change to a bespoke site may contain. Every edit, whether Duna's
 * editor or a person's own assistant over MCP proposed it, passes this
 * before anything is saved:
 *
 * - only the club's files change (manifest.ts); Duna's files never do;
 * - code stays page code: no new packages, server access, network calls,
 *   scripts, forms or hidden HTML (forms and payments belong to Duna);
 * - pages keep the live Duna data and links the manifest names;
 * - links and imports resolve, and Duna's notices stay visible.
 *
 * A rule only counts against a change when the change introduces the
 * problem: what the site's builders already wrote is compared by its exact
 * source and left alone.
 *
 * This is one layer. Previews hold no secrets, and an owner publishes.
 */
import { parse } from "@babel/parser";
import { isSafeSitePath, sitePathAccess, type SiteManifest } from "./manifest";

export type SiteFiles = ReadonlyMap<string, string>;

export interface SiteProblem {
  readonly rule:
    | "duna-area"
    | "not-editable"
    | "syntax"
    | "code"
    | "style"
    | "keeps-duna"
    | "links"
    | "size";
  readonly path: string;
  /** Written for the person, and for the editor to act on. */
  readonly message: string;
}

export const SITE_LIMITS = {
  files: 40,
  textBytes: 200_000,
  imageBytes: 10_000_000,
  videoBytes: 40_000_000,
  assetBytes: 80_000_000,
} as const;

const ALLOWED_IMPORTS = new Set([
  "react",
  "next",
  "next/link",
  "next/image",
  "@duna/site-kit/links",
  "@duna/site-kit/types",
]);
const BANNED_NAMES: Readonly<Record<string, string>> = {
  process: "read the site's private settings",
  globalThis: "reach outside the page",
  global: "reach outside the page",
  self: "reach outside the page",
  document: "change the page outside React",
  navigator: "read the visitor's device",
  localStorage: "store data on the visitor's device",
  sessionStorage: "store data on the visitor's device",
  indexedDB: "store data on the visitor's device",
  fetch: "call another service",
  XMLHttpRequest: "call another service",
  WebSocket: "call another service",
  EventSource: "call another service",
  Worker: "run a background script",
  SharedWorker: "run a background script",
  Image: "load files from a script",
  eval: "run text as code",
  Function: "run text as code",
  Reflect: "reach outside the page",
  Proxy: "reach outside the page",
  require: "load other code",
  module: "load other code",
  exports: "load other code",
  createElement: "build elements outside JSX",
  cloneElement: "build elements outside JSX",
};
const ALLOWED_WINDOW = new Set([
  "addEventListener",
  "removeEventListener",
  "matchMedia",
  "innerWidth",
  "innerHeight",
  "scrollX",
  "scrollY",
  "scrollTo",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
]);
const BANNED_ELEMENTS = new Set([
  "script",
  "iframe",
  "object",
  "embed",
  "base",
  "form",
  "link",
  "meta",
  "portal",
]);
const EMBEDS =
  /^https:\/\/(?:www\.youtube-nocookie\.com\/embed\/|player\.vimeo\.com\/video\/|www\.google\.com\/maps\/embed\?)/;
const ROUTE_SETTINGS = new Set([
  "dynamic",
  "revalidate",
  "fetchCache",
  "runtime",
  "preferredRegion",
  "maxDuration",
]);
const LOADED_ATTRIBUTES = new Set(["src", "srcSet", "poster"]);

interface Node {
  readonly type: string;
  readonly start: number;
  readonly end: number;
  readonly [key: string]: unknown;
}
interface Finding {
  readonly source: string;
  readonly message: string;
}

const isNode = (value: unknown): value is Node =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as Node).type === "string" &&
  typeof (value as Node).start === "number";

function walk(
  node: Node,
  visit: (node: Node, parent: Node | undefined, key: string) => void,
  parent?: Node,
  key = "",
): void {
  visit(node, parent, key);
  for (const [childKey, value] of Object.entries(node)) {
    if (/Comments$|^(?:loc|extra|errors|tokens)$/.test(childKey)) continue;
    if (Array.isArray(value)) {
      for (const child of value)
        if (isNode(child)) walk(child, visit, node, childKey);
    } else if (isNode(value)) walk(value, visit, node, childKey);
  }
}

function parseCode(source: string): Node {
  return parse(source, {
    sourceType: "module",
    plugins: ["typescript", "jsx"],
  }).program as unknown as Node;
}

const text = (node: unknown): string | undefined => {
  if (!isNode(node)) return undefined;
  if (node.type === "StringLiteral") return String(node.value);
  if (node.type === "JSXExpressionContainer") return text(node.expression);
  if (node.type === "TemplateLiteral") {
    const quasis = node.quasis as { value: { cooked?: string } }[];
    return quasis.map((part) => part.value.cooked ?? "").join("");
  }
  return undefined;
};
const nameOf = (node: unknown): string =>
  isNode(node) && (node.type === "Identifier" || node.type === "JSXIdentifier")
    ? String(node.name)
    : "";

/** An identifier that is only a label (a property or attribute name), not a reference. */
function isLabel(node: Node, parent: Node | undefined, key: string): boolean {
  if (!parent) return false;
  if (
    (parent.type === "MemberExpression" ||
      parent.type === "OptionalMemberExpression") &&
    key === "property"
  )
    return !parent.computed;
  if (
    (parent.type === "ObjectProperty" || parent.type === "ObjectMethod") &&
    key === "key"
  )
    return !parent.computed && !parent.shorthand;
  return /^TS(?:PropertySignature|MethodSignature|QualifiedName|TypeReference|EnumMember|InterfaceDeclaration|TypeAliasDeclaration)/.test(
    parent.type,
  );
}

function codeFindings(source: string): Finding[] {
  const found: Finding[] = [];
  const add = (node: Node, message: string) =>
    found.push({
      source: source.slice(node.start, node.end).replaceAll(/\s+/g, " "),
      message,
    });
  walk(parseCode(source), (node, parent, key) => {
    switch (node.type) {
      case "ImportDeclaration":
      case "ExportNamedDeclaration":
      case "ExportAllDeclaration": {
        const from = text(node.source);
        if (
          from !== undefined &&
          !from.startsWith("./") &&
          !from.startsWith("../") &&
          !from.startsWith("@/") &&
          !ALLOWED_IMPORTS.has(from)
        )
          add(
            node,
            `It uses “${from}”, which site pages can't. Use what the site already has.`,
          );
        const declaration = node.declaration;
        if (
          node.type === "ExportNamedDeclaration" &&
          isNode(declaration) &&
          declaration.type === "VariableDeclaration"
        )
          for (const item of declaration.declarations as Node[])
            if (ROUTE_SETTINGS.has(nameOf(item.id)))
              add(
                node,
                `It changes how Duna loads the page (“${nameOf(item.id)}”).`,
              );
        return;
      }
      case "ImportExpression":
      case "Import":
        add(parent ?? node, "It loads other code while the page runs.");
        return;
      case "MetaProperty":
        add(node, "It reads the site's build settings.");
        return;
      case "Directive":
        if (/use server|use cache/.test(source.slice(node.start, node.end)))
          add(node, "It adds server code, which only Duna adds.");
        return;
      case "Identifier": {
        const name = String(node.name);
        if (name === "dangerouslySetInnerHTML") {
          add(parent ?? node, "It inserts raw HTML.");
          return;
        }
        if (name === "constructor" || name === "__proto__") {
          add(parent ?? node, "It reaches outside the page.");
          return;
        }
        if (isLabel(node, parent, key)) return;
        if (name === "window") {
          const member =
            parent?.type === "MemberExpression" && !parent.computed
              ? nameOf(parent.property)
              : "";
          const typeCheck =
            parent?.type === "UnaryExpression" && parent.operator === "typeof";
          if (!typeCheck && !ALLOWED_WINDOW.has(member))
            add(parent ?? node, "It reaches outside the page.");
          return;
        }
        const why = Object.hasOwn(BANNED_NAMES, name)
          ? BANNED_NAMES[name]
          : undefined;
        if (why)
          add(
            parent ?? node,
            `It uses “${name}” to ${why}, which site pages can't.`,
          );
        return;
      }
      case "MemberExpression":
      case "OptionalMemberExpression":
        if (nameOf(node.property) === "createElement" && !node.computed)
          add(node, "It builds elements outside JSX.");
        return;
      case "StringLiteral":
      case "TemplateElement": {
        const value =
          node.type === "StringLiteral"
            ? String(node.value)
            : String((node.value as { raw: string }).raw);
        if (
          /^\s*(?:javascript|vbscript):|^\s*data:text|<\/?script/i.test(value)
        )
          add(node, "It hides code inside text.");
        else if (
          /^(?:script|iframe|object|embed|form|dangerouslySetInnerHTML)$/i.test(
            value,
          )
        )
          add(node, "It names an element site pages can't add.");
        return;
      }
      case "JSXAttribute": {
        const attribute = nameOf(node.name);
        if (attribute === "dangerouslySetInnerHTML")
          add(node, "It inserts raw HTML.");
        if (/^(?:form)?action$/i.test(attribute))
          add(node, "It sends a form. Sign-ups and payments run on Duna.");
        if (
          LOADED_ATTRIBUTES.has(attribute) &&
          !(
            parent?.type === "JSXOpeningElement" &&
            nameOf(parent.name) === "iframe"
          ) &&
          /(?:^|[\s,])(?:https?:)?\/\//.test(text(node.value) ?? "")
        )
          add(
            node,
            "It loads a file from another website. Add the file to the site instead.",
          );
        return;
      }
      case "JSXElement": {
        const opening = node.openingElement as Node;
        const tag = nameOf(opening.name).toLowerCase();
        if (nameOf(opening.name) !== tag || !BANNED_ELEMENTS.has(tag)) return;
        if (tag === "iframe") {
          const src = (opening.attributes as Node[]).find(
            (attribute) => nameOf(attribute.name) === "src",
          );
          const spread = (opening.attributes as Node[]).some(
            (attribute) => attribute.type === "JSXSpreadAttribute",
          );
          const literal =
            isNode(src?.value) && src.value.type === "StringLiteral"
              ? String(src.value.value)
              : "";
          if (!spread && EMBEDS.test(literal)) return;
          add(
            node,
            "It embeds another website. Only YouTube, Vimeo and Google Maps can be embedded.",
          );
        } else if (tag === "form")
          add(node, "It adds a form. Sign-ups and payments run on Duna.");
        else add(node, `It adds a <${tag}> element, which only Duna adds.`);
        return;
      }
      default:
    }
  });
  return found;
}

function styleFindings(source: string, manifest: SiteManifest): Finding[] {
  // CSS escapes can spell any word; decode them before looking.
  const css = source
    .replaceAll(/\/\*[\s\S]*?\*\//g, " ")
    .replaceAll(/\\([0-9a-f]{1,6})\s?/gi, (_all, hex: string) => {
      const point = Number.parseInt(hex, 16);
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "";
    });
  const found: Finding[] = [];
  for (const match of css.matchAll(/@import\b[^;]*;?/gi))
    found.push({
      source: match[0],
      message: "The styles import another stylesheet.",
    });
  for (const match of css.matchAll(
    /(?:url|src|image-set)\(\s*["']?\s*(?:(?:https?:)?\/\/|data:(?!image\/(?:png|jpeg|webp|svg\+xml)|font\/))[^)]*\)?/gi,
  ))
    found.push({
      source: match[0],
      message:
        "The styles load a file from another website. Add the file to the site instead.",
    });
  for (const match of css.matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
    const [, selector = "", body = ""] = match;
    const kept = manifest.keepVisible.find((name) =>
      new RegExp(`\\.${name}(?![\\w-])`).test(selector),
    );
    if (
      kept &&
      /display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)|opacity\s*:\s*0?(?:\.0+)?\s*(?:[;!%]|$)|font-size\s*:\s*0|clip-path\s*:|content-visibility\s*:\s*hidden/i.test(
        body,
      )
    )
      found.push({
        source: match[0].replaceAll(/\s+/g, " ").trim(),
        message: `The styles hide a Duna notice (“${kept}”), which has to stay visible.`,
      });
  }
  return found;
}

/** Findings the change introduced, comparing exact source with the base. */
function introduced(before: Finding[], after: Finding[]): Finding[] {
  const known = new Map<string, number>();
  const id = (finding: Finding) => `${finding.message}\n${finding.source}`;
  for (const finding of before)
    known.set(id(finding), (known.get(id(finding)) ?? 0) + 1);
  return after.filter((finding) => {
    const left = known.get(id(finding)) ?? 0;
    if (left > 0) known.set(id(finding), left - 1);
    return left <= 0;
  });
}

const findingsIn = (path: string, source: string, manifest: SiteManifest) =>
  /\.tsx?$/.test(path)
    ? codeFindings(source)
    : path.endsWith(".css")
      ? styleFindings(source, manifest)
      : [];

function lockedProblem(path: string, access: "duna" | "locked"): SiteProblem {
  return access === "duna"
    ? {
        rule: "duna-area",
        path,
        message: `${path} is part of how the site runs on Duna, so it can't be changed here.`,
      }
    : {
        rule: "not-editable",
        path,
        message: `${path} isn't one of the site's editable files.`,
      };
}

/** Checks one text file as it is written. `after` undefined means removed. */
export function checkSiteFile(input: {
  readonly manifest: SiteManifest;
  readonly path: string;
  readonly before?: string;
  readonly after?: string;
}): readonly SiteProblem[] {
  const { manifest, path, before, after } = input;
  const access = sitePathAccess(manifest, path);
  if (access === "duna" || access === "locked")
    return [lockedProblem(path, access)];
  if (after === undefined) return [];
  if (access === "asset")
    return [
      {
        rule: "not-editable",
        path,
        message: "Images and videos are added from a file, not written.",
      },
    ];
  if (Buffer.byteLength(after) > SITE_LIMITS.textBytes)
    return [{ rule: "size", path, message: `${path} is too long.` }];
  if (path.endsWith(".json")) {
    try {
      JSON.parse(after);
      return [];
    } catch {
      return [{ rule: "syntax", path, message: `${path} isn't valid JSON.` }];
    }
  }
  let next: Finding[];
  try {
    next = findingsIn(path, after, manifest);
  } catch (error) {
    const reason =
      error instanceof Error ? error.message.slice(0, 160) : "unreadable";
    return [
      { rule: "syntax", path, message: `${path} has a mistake: ${reason}` },
    ];
  }
  let base: Finding[] = [];
  if (before !== undefined)
    try {
      base = findingsIn(path, before, manifest);
    } catch {
      base = [];
    }
  return introduced(base, next).map((finding) => ({
    rule: path.endsWith(".css") ? "style" : "code",
    path,
    message: finding.message,
  }));
}

interface CodeFacts {
  readonly imports: readonly string[];
  /** Names used beyond their import. */
  readonly uses: ReadonlySet<string>;
  readonly links: readonly string[];
  /** Pages it links to, without any query, including links built from a template. */
  readonly linkedPages: ReadonlySet<string>;
  readonly prices: readonly string[];
}

/** `/checkout?item=${slug}` leads to `/checkout`; `/coaches/${slug}` names no page. */
function pageOfLink(value: unknown): string | undefined {
  if (!isNode(value)) return undefined;
  if (value.type === "JSXExpressionContainer")
    return pageOfLink(value.expression);
  if (value.type === "StringLiteral")
    return String(value.value).split(/[?#]/)[0];
  if (value.type !== "TemplateLiteral") return undefined;
  const parts = value.quasis as { value: { cooked?: string } }[];
  const start = parts[0]?.value.cooked ?? "";
  return parts.length === 1 || /[?#]/.test(start)
    ? start.split(/[?#]/)[0]
    : undefined;
}

function factsOf(source: string): CodeFacts {
  const imports: string[] = [];
  const imported = new Set<string>();
  const uses = new Set<string>();
  const links: string[] = [];
  const linkedPages = new Set<string>();
  const prices: string[] = [];
  walk(parseCode(source), (node, parent, key) => {
    if (
      (node.type === "ImportDeclaration" ||
        node.type === "ExportNamedDeclaration" ||
        node.type === "ExportAllDeclaration") &&
      node.source
    ) {
      imports.push(text(node.source) ?? "");
      return;
    }
    if (parent?.type.startsWith("Import")) {
      if (key === "local") imported.add(nameOf(node));
      return;
    }
    if (
      (node.type === "Identifier" || node.type === "JSXIdentifier") &&
      !isLabel(node, parent, key) &&
      parent?.type !== "JSXAttribute" &&
      parent?.type !== "JSXClosingElement"
    )
      uses.add(String(node.name));
    const attribute =
      node.type === "JSXAttribute" && nameOf(node.name) === "href";
    const property =
      node.type === "ObjectProperty" && nameOf(node.key) === "href";
    if (attribute || property) {
      const href = isNode(node.value)
        ? node.value.type === "StringLiteral"
          ? String(node.value.value)
          : node.value.type === "JSXExpressionContainer" &&
              isNode(node.value.expression) &&
              node.value.expression.type === "StringLiteral"
            ? String(node.value.expression.value)
            : undefined
        : undefined;
      if (href) links.push(href);
      const page = pageOfLink(node.value);
      if (page) linkedPages.add(page);
    }
    const words =
      node.type === "JSXText" || node.type === "StringLiteral"
        ? String(node.value)
        : "";
    for (const price of words.matchAll(/\$\s?\d[\d,]*(?:\.\d{2})?/g))
      prices.push(price[0]);
  });
  return {
    imports,
    uses: new Set([...uses].filter((name) => imported.has(name))),
    links,
    linkedPages,
    prices,
  };
}

const routeOf = (path: string): string | undefined => {
  const match = /^app\/(?:(.*)\/)?(?:page|route)\.tsx?$/.exec(path);
  if (!match) return undefined;
  const segments = (match[1] ?? "")
    .split("/")
    .filter((part) => part && !/^\(.*\)$/.test(part));
  return `/${segments.join("/")}`;
};

/** Whether an address opens a page, including one made for each name (`[slug]`). */
function opensPage(routes: ReadonlySet<string | undefined>, path: string) {
  if (routes.has(path)) return true;
  const parts = path.split("/");
  return [...routes].some((route) => {
    if (!route?.includes("[")) return false;
    const pattern = route.split("/");
    const rest = pattern.findIndex((part) => /^\[{1,2}\.\.\./.test(part));
    if (rest === -1 && pattern.length !== parts.length) return false;
    if (
      rest !== -1 &&
      parts.length < rest + (pattern[rest]![1] === "[" ? 0 : 1)
    )
      return false;
    return (rest === -1 ? pattern : pattern.slice(0, rest)).every(
      (part, index) =>
        part.startsWith("[") ? Boolean(parts[index]) : part === parts[index],
    );
  });
}

/** What to call a page the manifest doesn't name. */
function plainTitle(path: string): string {
  const parts = path.split("/").filter(Boolean);
  const named = parts.filter((part) => !part.startsWith("[")).at(-1);
  const title = (named ?? "home")
    .replaceAll("-", " ")
    .replace(/^./, (letter) => letter.toUpperCase());
  return parts.at(-1)?.startsWith("[") ? `${title}, one page each` : title;
}

function resolves(from: string, target: string, paths: ReadonlySet<string>) {
  const base = target.startsWith("@/")
    ? target.slice(2)
    : [...from.split("/").slice(0, -1), ...target.split("/")]
        .reduce<string[]>((parts, part) => {
          if (part === "..") parts.pop();
          else if (part !== ".") parts.push(part);
          return parts;
        }, [])
        .join("/");
  return ["", ".ts", ".tsx", ".css", ".json", "/index.ts", "/index.tsx"].some(
    (suffix) => paths.has(base + suffix),
  );
}

/** One changed page, for the review ("Changed", "New", "Removed"). */
export interface ChangedPage {
  readonly path: string;
  readonly title: string;
  readonly kind: "changed" | "new" | "removed";
}
export interface SiteChangeReview {
  readonly problems: readonly SiteProblem[];
  /** Worth a person's look; never blocks. */
  readonly notes: readonly string[];
  readonly pages: readonly ChangedPage[];
}

/**
 * Checks a whole change before it is saved: `before` is the version it is
 * based on, `after` the same site with the change applied. Both hold every
 * text file of the site; `assetPaths` lists the images and videos after it.
 */
export function reviewSiteChange(input: {
  readonly manifest: SiteManifest;
  readonly before: SiteFiles;
  readonly after: SiteFiles;
  readonly assetPaths: ReadonlySet<string>;
  readonly changedAssets: readonly string[];
}): SiteChangeReview {
  const { manifest, before, after, assetPaths, changedAssets } = input;
  const problems: SiteProblem[] = [];
  const notes: string[] = [];
  const changed = [...new Set([...before.keys(), ...after.keys()])]
    .filter((path) => before.get(path) !== after.get(path))
    .sort();
  if (changed.length + changedAssets.length > SITE_LIMITS.files)
    problems.push({
      rule: "size",
      path: "",
      message: `This changes more than ${SITE_LIMITS.files} files. Split it into smaller changes.`,
    });
  for (const path of changed)
    problems.push(
      ...checkSiteFile({
        manifest,
        path,
        before: before.get(path),
        after: after.get(path),
      }),
    );
  for (const path of changedAssets)
    if (!isSafeSitePath(path) || sitePathAccess(manifest, path) !== "asset")
      problems.push(lockedProblem(path, "duna"));
  if (problems.some((problem) => problem.rule === "syntax"))
    return { problems, notes, pages: [] };

  const facts = new Map<string, CodeFacts>();
  for (const [path, source] of after)
    if (/\.tsx?$/.test(path))
      try {
        facts.set(path, factsOf(source));
      } catch {
        // A file the change didn't touch; the build reports it.
      }

  for (const page of manifest.pages)
    if (
      (page.required || page.managedBy === "duna") &&
      before.has(page.file) &&
      !after.has(page.file)
    )
      problems.push({
        rule: "keeps-duna",
        path: page.file,
        message: `The ${page.title} page has to stay.`,
      });
  for (const rule of manifest.keep) {
    const page = manifest.pages.find((entry) => entry.file === rule.file);
    const file = facts.get(rule.file);
    if (!file) {
      // A club may remove its own page; a shared part has to stay.
      if (before.has(rule.file) && (!page || page.required))
        problems.push({
          rule: "keeps-duna",
          path: rule.file,
          message: `${rule.file} has to stay: ${rule.why}`,
        });
      continue;
    }
    const lost = [
      ...rule.uses.filter((name) => !file.uses.has(name)),
      ...rule.links.filter((link) => !file.linkedPages.has(link)),
    ];
    if (lost.length)
      problems.push({
        rule: "keeps-duna",
        path: rule.file,
        message: `${rule.file} has to keep ${lost.join(", ")}: ${rule.why}`,
      });
  }

  const paths = new Set([...after.keys(), ...assetPaths]);
  const routes = new Set(
    [...after.keys()].map(routeOf).filter((route) => route !== undefined),
  );
  const linkWorks = (href: string) => {
    if (!href.startsWith("/") || href.startsWith("//")) return true;
    const path = (href.split(/[?#]/)[0] ?? "/").replace(/(.)\/$/, "$1");
    return opensPage(routes, path) || paths.has(`public${path}`);
  };
  const brokenBefore = new Set<string>();
  const routesBefore = new Set([...before.keys()].map(routeOf));
  for (const [path, source] of before)
    if (/\.tsx?$/.test(path))
      try {
        for (const href of factsOf(source).links)
          if (
            href.startsWith("/") &&
            !opensPage(routesBefore, href.split(/[?#]/)[0]!) &&
            !linkWorks(href)
          )
            brokenBefore.add(href);
      } catch {
        // Same as above.
      }
  for (const [path, file] of facts) {
    for (const target of file.imports)
      if (/^(?:\.{1,2}|@)\//.test(target) && !resolves(path, target, paths))
        problems.push({
          rule: "links",
          path,
          message: `${path} uses “${target}”, which isn't in the site.`,
        });
    for (const href of new Set(file.links))
      if (!linkWorks(href) && !brokenBefore.has(href))
        problems.push({
          rule: "links",
          path,
          message: `${path} links to ${href}, which isn't a page on the site.`,
        });
    // Words that name a file on the site, such as a photo in the content.
    if (!changed.includes(path)) continue;
    const old = before.get(path) ?? "";
    for (const match of after
      .get(path)!
      .matchAll(
        /["'`](\/[A-Za-z0-9._/-]+\.(?:png|jpe?g|webp|avif|gif|mp4|webm))["'`]/g,
      ))
      if (!paths.has(`public${match[1]}`) && !old.includes(match[1]!))
        problems.push({
          rule: "links",
          path,
          message: `${path} shows ${match[1]}, which isn't on the site yet.`,
        });
    let known: readonly string[] = [];
    try {
      known = old ? factsOf(old).prices : [];
    } catch {
      known = [];
    }
    const added = file.prices.filter((price) => !known.includes(price));
    if (added.length)
      notes.push(
        `${path} now says ${[...new Set(added)].join(", ")} in words. Prices set in Duna update by themselves; these won't.`,
      );
  }

  // Which pages the change reaches, through the parts they are built from.
  const reaches = (
    start: string,
    files: SiteFiles,
    seen = new Set<string>(),
  ) => {
    if (seen.has(start)) return seen;
    seen.add(start);
    const source = files.get(start);
    if (source === undefined || !/\.tsx?$/.test(start)) return seen;
    let targets: readonly string[];
    try {
      targets = factsOf(source).imports;
    } catch {
      return seen;
    }
    for (const target of targets)
      for (const candidate of files.keys())
        if (
          /^(?:\.{1,2}|@)\//.test(target) &&
          resolves(start, target, new Set([candidate]))
        )
          reaches(candidate, files, seen);
    return seen;
  };
  const title = (path: string) =>
    manifest.pages.find((page) => page.path === path)?.title ??
    plainTitle(path);
  const pages: ChangedPage[] = [];
  const touched = new Set([...changed, ...changedAssets.map((path) => path)]);
  const everywhere = changed.some(
    (path) => path.endsWith(".css") || path === "app/layout.tsx",
  );
  for (const file of new Set([...before.keys(), ...after.keys()])) {
    if (!/^app\/(?:.*\/)?page\.tsx$/.test(file)) continue;
    const path = routeOf(file)!;
    if (!after.has(file))
      pages.push({ path, title: title(path), kind: "removed" });
    else if (!before.has(file))
      pages.push({ path, title: title(path), kind: "new" });
    else if (everywhere)
      pages.push({ path, title: title(path), kind: "changed" });
    else {
      const parts = reaches(file, after);
      const shows = [...parts].some(
        (part) =>
          touched.has(part) ||
          changedAssets.some((asset) =>
            after.get(part)?.includes(asset.replace(/^public/, "")),
          ),
      );
      if (shows) pages.push({ path, title: title(path), kind: "changed" });
    }
  }
  pages.sort((a, b) => a.path.localeCompare(b.path));
  return { problems, notes, pages };
}

/** The site's pages, from its files, titled by the manifest. */
export function sitePages(manifest: SiteManifest, files: Iterable<string>) {
  const pages = [...files]
    .filter((file) => /^app\/(?:.*\/)?page\.tsx$/.test(file))
    .map((file) => {
      const path = routeOf(file)!;
      const known = manifest.pages.find((page) => page.path === path);
      return {
        path,
        file,
        title: known?.title ?? plainTitle(path),
        managedBy:
          sitePathAccess(manifest, file) === "editable"
            ? ("club" as const)
            : ("duna" as const),
      };
    });
  return pages.sort((a, b) => a.path.localeCompare(b.path));
}
