import { readFile } from "node:fs/promises";
import path from "node:path";

/** The brand's own font files (OFL), shared with the site's social card. */
const directory = path.join(process.cwd(), "app/api/og/site");

let fonts: Promise<
  { name: string; data: Buffer; weight: 500; style: "normal" }[]
> | null = null;

export function momentCardFonts() {
  fonts ??= Promise.all([
    readFile(path.join(directory, "Jost-Medium.ttf")),
    readFile(path.join(directory, "Geist-Medium.ttf")),
  ]).then(([jost, geist]) => [
    {
      name: "Jost",
      data: jost,
      weight: 500 as const,
      style: "normal" as const,
    },
    {
      name: "Geist",
      data: geist,
      weight: 500 as const,
      style: "normal" as const,
    },
    {
      name: "Geist Mono",
      data: geist,
      weight: 500 as const,
      style: "normal" as const,
    },
  ]);
  return fonts;
}
