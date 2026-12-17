/**
 * Guards both directions of the native boundary:
 * - `packages/ui/src/native/**` never imports DOM code: the package root, the
 *   web library (`tideline/`, except the pure interaction core and the token
 *   builder in tests), `web.tsx`, the web `Icon` component, `react-dom` or
 *   `@ui-sdk/*`;
 * - web code (`apps/web`, `apps/hq`, and `packages/ui` outside `native/`)
 *   never imports `@duna/ui/native*` or the native folder.
 * It also keeps the retired orange out of the native layer and Solar inside
 * live states.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const here = import.meta.dirname;
const repo = join(here, "../../../..");
const skip = new Set([
  "node_modules",
  ".next",
  "dist",
  ".expo",
  "ios",
  "android",
  "build",
  ".turbo",
]);

function files(root: string): string[] {
  return readdirSync(root).flatMap((name) => {
    if (skip.has(name)) return [];
    const path = join(root, name);
    return statSync(path).isDirectory()
      ? files(path)
      : /\.(tsx?|mts)$/.test(name)
        ? [path]
        : [];
  });
}

const importsOf = (source: string) =>
  [...source.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map(
    (m) => m[1]!,
  );

/** Pure, DOM-free files outside `native/` that native code may import. */
const ALLOWED_OUTSIDE = [
  "icons/glyph-index",
  "icons/glyphs",
  "brand/geometry",
  "tideline/interactions/interaction-core",
  // Tideline 5 live parts: states, court map, bracket and pool logic.
  "tideline/event-day/event-day-core",
  // Celebrations: powder, places, share card rules, count-up (no DOM).
  "tideline/outcome/celebration-core",
  // The medal's drawing as data, shared with the web and the share card.
  "tideline/outcome/medal-art",
  // The Pro badge's shield as data, shared with the web.
  "tideline/identity/pro-badge-art",
  // SurfaceSwitch's key model and CrestSteps' states (Brand Book 2.0).
  "tideline/segmented/surface-switch-core",
  "tideline/progress/crest-steps-core",
  // Instagram's glyph as data: the one third-party colour logo.
  "brand/instagram-glyph",
  // The legacy native palette the layout primitives default to (no DOM).
  "mobile",
];

/**
 * What a shared pure file may import from outside its own folder: only
 * generated data. The medal reads its metals from the token table (plain
 * hex values, no imports of its own; checked below).
 */
const PURE_IMPORTS: Record<string, readonly string[]> = {
  "tideline/outcome/medal-art": ["../tokens/tokens"],
  "tideline/identity/pro-badge-art": [
    "../../brand/geometry",
    "../tokens/tokens",
  ],
};

describe("native boundary", () => {
  it("native code never imports DOM code", () => {
    const offenders: string[] = [];
    for (const file of files(here)) {
      const test = /\.test\.tsx?$/.test(file) || file.includes("test-support");
      for (const spec of importsOf(readFileSync(file, "utf8"))) {
        const bad =
          spec === "@duna/ui" ||
          spec.startsWith("@duna/ui/tideline") ||
          spec === "@duna/ui/icons" ||
          spec === "react-dom" ||
          spec.startsWith("@ui-sdk/") ||
          /(^|\/)web(\.tsx)?$/.test(spec) ||
          (spec.startsWith("../") &&
            /\.\.\/(\.\.\/)+/.test(spec) &&
            !spec.startsWith("../layout") &&
            !ALLOWED_OUTSIDE.some((allowed) => spec.endsWith(allowed)) &&
            !(
              test &&
              (spec.endsWith("tideline/tokens/token-build") ||
                spec.endsWith("icons/index"))
            ));
        if (bad) offenders.push(`${relative(repo, file)} imports ${spec}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("the shared pure files really are DOM-free", () => {
    for (const allowed of ALLOWED_OUTSIDE) {
      const source = readFileSync(join(here, "..", `${allowed}.ts`), "utf8");
      expect(
        importsOf(source).filter(
          (spec) =>
            !spec.startsWith("./") &&
            !(PURE_IMPORTS[allowed] ?? []).includes(spec),
        ),
        allowed,
      ).toEqual([]);
      expect(source, allowed).not.toMatch(
        /document\.|window\.|react-dom|<(?:div|span|svg|path|button)\b/,
      );
    }
  });

  it("the data a shared pure file reads is data: no imports, no DOM", () => {
    const table = readFileSync(
      join(here, "..", "tideline/tokens/tokens.ts"),
      "utf8",
    );
    expect(importsOf(table)).toEqual([]);
    expect(table).not.toMatch(/document\.|window\.|react-dom/);
  });

  it("web never imports the native layer", () => {
    const roots = [
      join(repo, "apps/web"),
      join(repo, "apps/hq"),
      join(here, ".."),
    ];
    const offenders: string[] = [];
    for (const root of roots) {
      for (const file of files(root)) {
        if (file.startsWith(here)) continue;
        for (const spec of importsOf(readFileSync(file, "utf8"))) {
          // The generated token data is pure (no React Native); the legacy
          // palettes in mobile.ts and tokens.ts read it.
          if (spec.endsWith("native/tokens/tokens.native")) continue;
          if (
            spec.startsWith("@duna/ui/native") ||
            /(^|\/)native(\/|$)/.test(spec)
          ) {
            offenders.push(`${relative(repo, file)} imports ${spec}`);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("no retired orange, and Solar only in the live states", () => {
    const retired =
      /#(?:e8683a|b84a20|f28a64|f4794c|e0602f|a8431c|e5532d|ff6a3d|ff8a5c)(?![0-9a-f])/i;
    for (const file of files(here)) {
      const source = readFileSync(file, "utf8");
      expect(source, relative(repo, file)).not.toMatch(retired);
      if (/\.test\.|test-support|tokens\.native\.ts$/.test(file)) continue;
      const solar =
        /brand\.solar|colors\.live\b|colors\["live(?:-ink|-wash)?"\]|tone="live(?:-ink|-wash)?"/;
      if (solar.test(source)) {
        expect(relative(here, file), "Solar outside a live state").toMatch(
          /loaders\/loaders\.tsx$|foundations\/|participation\/Participation\.tsx$|map\/Map\.tsx$|site\/Floating\.tsx$|event-day\//,
        );
      }
    }
  });
});
