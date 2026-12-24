/**
 * The site manifest (`duna.site.json`): what a bespoke club site declares
 * about itself so it can be edited by prompt or over MCP and still work on
 * Duna. It says which files are the club's to change, which are Duna's, the
 * site's pages, and what each page must keep using so prices, spots, booking
 * and sign-in stay real.
 *
 * It is always read from the version a change is based on, never from the
 * change itself, and it is one of the files nobody can edit here.
 */
import { z } from "zod";

export const SITE_MANIFEST_FILE = "duna.site.json";

const glob = z
  .string()
  .min(1)
  .max(200)
  .regex(/^(?!\/)(?!.*\.\.)[A-Za-z0-9._\-[\]()*/]+$/);
const route = z.string().regex(/^\/[a-z0-9/_-]*$/);
/** A page's address; `[slug]` stands for a page made for each name. */
const pageRoute = z.string().regex(/^\/[A-Za-z0-9/_.[\]-]*$/);

export const siteManifestSchema = z.object({
  version: z.literal(1),
  name: z.string().min(1).max(120),
  /** Files the club may change. Anything not matched here is locked. */
  editable: z.array(glob).min(1).max(60),
  /** Duna's files. A match here wins over `editable`. */
  locked: z.array(glob).max(120),
  /** Where images and videos may be placed. */
  assets: z.array(glob).min(1).max(20),
  pages: z
    .array(
      z.object({
        path: pageRoute,
        title: z.string().min(1).max(120),
        file: z.string().min(1).max(200),
        /** Duna's pages (sign-in, checkout, account) can't be edited or removed. */
        managedBy: z.enum(["club", "duna"]).default("club"),
        /** A page the site can't lose, such as the home page. */
        required: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(200),
  /** What a file must keep, so the page keeps working on Duna. */
  keep: z
    .array(
      z.object({
        file: z.string().min(1).max(200),
        /** Names it must keep importing and using. */
        uses: z.array(z.string().min(1).max(80)).max(20).default([]),
        /** Links it must keep. */
        links: z.array(route).max(20).default([]),
        why: z.string().min(1).max(240),
      }),
    )
    .max(100)
    .default([]),
  /** Class names that styles may not hide, such as the demo notice. */
  keepVisible: z
    .array(z.string().regex(/^[A-Za-z0-9_-]+$/))
    .max(30)
    .default([]),
  /** Files that explain the site's design; the editor reads them first. */
  guides: z.array(z.string().max(200)).max(10).default([]),
});
export type SiteManifest = z.infer<typeof siteManifestSchema>;

/**
 * Locked on every Duna site, whatever its manifest says: the manifest
 * itself, packages and build settings, server routes, sign-in, environment
 * files and anything hidden.
 */
export const ALWAYS_LOCKED: readonly string[] = [
  SITE_MANIFEST_FILE,
  "package.json",
  "pnpm-lock.yaml",
  "tsconfig.json",
  "next.config.*",
  "next-env.d.ts",
  "vercel.json",
  "proxy.ts",
  "middleware.*",
  "instrumentation*",
  "app/api/**",
  "app/auth/**",
  "**/route.ts",
  "**/route.tsx",
  "**/route.js",
  "app/robots.ts",
  "scripts/**",
  "fixtures/**",
  "node_modules/**",
  "**/AGENTS.md",
  ".*",
  "**/.*",
  ".*/**",
  "**/.*/**",
];

export function parseSiteManifest(text: string): SiteManifest {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("The site's Duna settings file isn't valid.");
  }
  const parsed = siteManifestSchema.safeParse(value);
  if (!parsed.success)
    throw new Error("The site's Duna settings file isn't valid.");
  return parsed.data;
}

const compiled = new Map<string, RegExp>();
/** `*` matches within a folder; `**` matches any depth, including none. */
export function matchesGlob(path: string, pattern: string): boolean {
  let expression = compiled.get(pattern);
  if (!expression) {
    const source = pattern
      .split(/(\*\*\/|\*\*|\*)/)
      .map((part) =>
        part === "**/"
          ? "(?:.*/)?"
          : part === "**"
            ? ".*"
            : part === "*"
              ? "[^/]*"
              : part.replaceAll(/[.+?^${}()|[\]\\]/g, "\\$&"),
      )
      .join("");
    expression = new RegExp(`^${source}$`);
    compiled.set(pattern, expression);
  }
  return expression.test(path);
}

const matchesAny = (path: string, patterns: readonly string[]) =>
  patterns.some((pattern) => matchesGlob(path, pattern));

/** A plain path inside the site's folder: no `..`, no odd characters. */
export function isSafeSitePath(path: string): boolean {
  return (
    path.length > 0 &&
    path.length <= 200 &&
    /^[A-Za-z0-9._\-[\]()/]+$/.test(path) &&
    !path.startsWith("/") &&
    !path.endsWith("/") &&
    path.split("/").every((part) => part && part !== "." && part !== "..")
  );
}

export type SitePathAccess = "editable" | "asset" | "duna" | "locked";

/** Who owns a path: the club ("editable", "asset") or Duna. */
export function sitePathAccess(
  manifest: SiteManifest,
  path: string,
): SitePathAccess {
  if (!isSafeSitePath(path) || matchesAny(path, ALWAYS_LOCKED)) return "duna";
  if (matchesAny(path, manifest.locked)) return "duna";
  if (matchesAny(path, manifest.assets) && ASSET_FILE.test(path))
    return "asset";
  if (matchesAny(path, manifest.editable) && TEXT_FILE.test(path))
    return "editable";
  return "locked";
}

/** Images and videos a site may carry. No SVG files: they can hold scripts. */
export const ASSET_FILE = /\.(?:png|jpe?g|webp|avif|gif|mp4|webm)$/i;
/** Text a change may write. */
export const TEXT_FILE = /\.(?:tsx|ts|css|json|md)$/;
