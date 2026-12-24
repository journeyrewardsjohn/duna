import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/** The config is plain JavaScript with no types, so name the part used here. */
interface HeaderRule {
  readonly source: string;
  readonly headers: readonly { readonly key: string; readonly value: string }[];
}
const configPath: string = "../next.config.mjs";
const { default: nextConfig } = (await import(configPath)) as {
  default: { headers?: () => Promise<readonly HeaderRule[]> };
};

const publicDir = resolve(import.meta.dirname, "../public");
const page = readFileSync(
  resolve(publicDir, "pres/clubs-overview/index.html"),
  "utf8",
);

describe("the clubs overview presentation", () => {
  it("stays out of search, by header and by meta tag", async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const rule = rules.find(({ source }) => source === "/pres/:path*");
    expect(rule?.headers).toContainEqual({
      key: "X-Robots-Tag",
      value: "noindex, nofollow",
    });
    expect(page).toContain('name="robots" content="noindex, nofollow"');
  });

  it("carries no speaker notes", () => {
    expect(page).not.toMatch(/data-notes|talking points/i);
  });

  it("points only at files that exist", () => {
    const files = [...page.matchAll(/"(\/pres\/[^"#]+)"/g)].map(([, path]) =>
      resolve(publicDir, `.${path}`),
    );
    expect(files.length).toBeGreaterThan(30);
    expect(files.filter((file) => !existsSync(file))).toEqual([]);
  });
});
