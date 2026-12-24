#!/usr/bin/env node
/**
 * Draws the flag sheet behind `PhoneInput`: one small picture with every
 * country that has a calling code, so the list opens with all its flags at
 * once and Windows, which has no flag emoji, shows them too.
 *
 *   npm pack country-flag-icons@1.6.20 && tar xzf country-flag-icons-1.6.20.tgz
 *   node scripts/generate-phone-flags.mjs ./package/3x2
 *
 * Run it again only when `phoneCountries` in @duna/core gains a country (the
 * unit test in phone-core.test.ts says which one is missing).
 */
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const sharp = createRequire(join(root, "apps/web/package.json"))("sharp");
const { getCountries } = createRequire(
  join(root, "packages/core/package.json"),
)("libphonenumber-js/min");

const source = process.argv[2];
if (!source) throw new Error("Pass the folder with the flag SVGs.");

// Drawn at three times the 21 by 14 it shows at. Each flag's edge is repeated
// into a one pixel gutter, so browser zoom never shows its neighbour.
const scale = 3;
const width = 21 * scale;
const height = 14 * scale;
const gutter = scale;
const columns = 16;

const codes = [...getCountries()].sort();
const flags = await Promise.all(
  codes.map(async (code, index) => ({
    input: await sharp(await readFile(join(source, `${code}.svg`)), {
      density: 300,
    })
      .resize(width, height, { fit: "fill" })
      .extend({
        top: gutter,
        bottom: gutter,
        left: gutter,
        right: gutter,
        extendWith: "copy",
      })
      .png()
      .toBuffer(),
    left: (index % columns) * (width + gutter * 2),
    top: Math.floor(index / columns) * (height + gutter * 2),
  })),
);

const out = join(root, "packages/ui/src/tideline/field");
const sheet = await sharp({
  create: {
    width: columns * (width + gutter * 2),
    height: Math.ceil(codes.length / columns) * (height + gutter * 2),
    channels: 4,
    background: { r: 0, g: 0, b: 0, alpha: 0 },
  },
})
  .composite(flags)
  .webp({ lossless: true, effort: 6 })
  .toFile(join(out, "phone-flags.webp"));

const lines = [];
for (let at = 0; at < codes.length; at += columns)
  lines.push(`  "${codes.slice(at, at + columns).join(" ")}",`);
await writeFile(
  join(out, "phone-flags.ts"),
  `/**
 * Where each flag sits on \`phone-flags.webp\`, one string per row. Generated
 * by \`scripts/generate-phone-flags.mjs\`; do not edit. The drawings are from
 * country-flag-icons (MIT, copyright 2020 @catamphetamine).
 */
const rows = [
${lines.join("\n")}
];

const cells = new Map(
  rows.flatMap((row, y) =>
    row.split(" ").map((code, x) => [code, { x, y }] as const),
  ),
);

/** The flag's column and row, or undefined for a country without a drawing. */
export function flagCell(
  country: string,
): { readonly x: number; readonly y: number } | undefined {
  return cells.get(country);
}
`,
);
console.log(`${codes.length} flags, ${Math.round(sheet.size / 1024)} KB`);
