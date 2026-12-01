#!/usr/bin/env node
/**
 * Makes the demo's membership card background: a 4 second seamless loop of
 * slowly drifting light, and its first frame as the poster. Everything is
 * computed here (ffmpeg's `geq` evaluates the expressions below per pixel);
 * nothing is downloaded and no model is involved. Every moving term is
 * `sin` or `cos` of `2π·T/4`, so frame 96 would equal frame 0: the loop has
 * no seam.
 *
 *   node scripts/brand/make-demo-card-loop.mjs
 *
 * Needs ffmpeg on the PATH. The outputs are committed
 * (apps/hq/public/media/brand/demo-card-*.{mp4,png}); rerun only to change
 * the look. HQ's demo shows them as a finished result
 * (apps/hq/components/brand/brand-demo.ts).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../apps/hq/public/media/brand",
);
mkdirSync(out, { recursive: true });

const SECONDS = 4;
const phase = `2*PI*T/${SECONDS}`;
// Darker toward the bottom and the top left, where the card's type sits.
const shade = "(1-0.5*Y/H)*(0.72+0.28*X/W)";
const channel = (base, across, a, b) =>
  `clip((${base}+${across}*X/W+${a}+${b})*${shade},0,255)`;
const filter = [
  `nullsrc=s=744x470:r=24:d=${SECONDS}`,
  "format=rgb24",
  [
    "geq=",
    `r='${channel(34, 78, `30*sin(${phase}+X/180)`, `18*sin(${phase}+Y/120+1.3)`)}'`,
    `:g='${channel(104, 66, `30*sin(${phase}+X/220+0.7)`, `22*cos(${phase}+Y/140)`)}'`,
    `:b='${channel(116, 44, `26*cos(${phase}+X/260)`, `20*sin(${phase}+Y/100+2.1)`)}'`,
  ].join(""),
  "gblur=sigma=12",
].join(",");

const ffmpeg = (...args) =>
  execFileSync(
    "ffmpeg",
    ["-hide_banner", "-loglevel", "error", "-y", ...args],
    {
      stdio: "inherit",
    },
  );

const loop = join(out, "demo-card-loop.mp4");
const poster = join(out, "demo-card-poster.png");
ffmpeg(
  "-f",
  "lavfi",
  "-i",
  filter,
  "-c:v",
  "libx264",
  "-preset",
  "slow",
  "-crf",
  "30",
  "-pix_fmt",
  "yuv420p",
  "-profile:v",
  "main",
  "-movflags",
  "+faststart",
  "-an",
  loop,
);
ffmpeg(
  "-f",
  "lavfi",
  "-i",
  filter,
  "-frames:v",
  "1",
  "-vf",
  "scale=372:-2",
  poster,
);

for (const file of [loop, poster])
  console.log(`${file}  ${(statSync(file).size / 1024).toFixed(0)} KB`);
