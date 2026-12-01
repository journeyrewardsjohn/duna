/**
 * A small QR Code reader that runs in the page (docs/product/check-in.md,
 * "Camera"). The scan station uses the browser's own `BarcodeDetector` where
 * there is one; this is the reader for browsers without it (Safari on an
 * iPad at the front desk). No image leaves the device and nothing is loaded
 * from anywhere.
 *
 * It reads what a pass shows: one upright-ish code on a bright screen or
 * card, any error-correction level, numeric, alphanumeric and byte modes,
 * with Reed-Solomon correction for glare and blur. It is the mirror of the
 * encoder in `@duna/tideline-core` (`qr.ts`): the same tables, the same
 * layout, read instead of drawn.
 *
 *   decodeQrImage(rgba, width, height)  a camera frame → text | undefined
 *   decodeQrMatrix(modules, size)       a module grid  → text | undefined
 */

// prettier-ignore
const ECC_CODEWORDS_PER_BLOCK: readonly (readonly number[])[] = [
  [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
];

// prettier-ignore
const NUM_ERROR_CORRECTION_BLOCKS: readonly (readonly number[])[] = [
  [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
];

/** Format-info level bits → the row of the tables above (L, M, Q, H). */
const LEVEL_ROW = [1, 0, 3, 2] as const;
const ALPHANUMERIC = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";

/* ------------------------------------------------------- GF(256), RS */

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let value = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = value;
    LOG[value] = i;
    value = (value << 1) ^ (value & 0x80 ? 0x11d : 0);
  }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255]!;
}
const mul = (a: number, b: number) =>
  a === 0 || b === 0 ? 0 : EXP[LOG[a]! + LOG[b]!]!;
const div = (a: number, b: number) =>
  a === 0 ? 0 : EXP[(LOG[a]! + 255 - LOG[b]!) % 255]!;

/** Evaluates a polynomial (lowest power first) at `x`. */
function evaluate(poly: readonly number[], x: number): number {
  let result = 0;
  for (let i = poly.length - 1; i >= 0; i -= 1)
    result = mul(result, x) ^ poly[i]!;
  return result;
}

function syndromes(block: readonly number[], count: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i += 1) {
    let value = 0;
    for (const byte of block) value = mul(value, EXP[i]!) ^ byte;
    out.push(value);
  }
  return out;
}

/** Corrects a Reed-Solomon block in place; false when it cannot. */
function correct(block: number[], eccLength: number): boolean {
  const synd = syndromes(block, eccLength);
  if (synd.every((value) => value === 0)) return true;
  // Berlekamp-Massey: the error locator.
  let locator = [1];
  let previous = [1];
  let length = 0;
  let shift = 1;
  let lastDiscrepancy = 1;
  for (let n = 0; n < eccLength; n += 1) {
    let discrepancy = synd[n]!;
    for (let i = 1; i <= length; i += 1) {
      discrepancy ^= mul(locator[i] ?? 0, synd[n - i]!);
    }
    if (discrepancy === 0) {
      shift += 1;
      continue;
    }
    const factor = div(discrepancy, lastDiscrepancy);
    const next = [...locator];
    for (let i = 0; i < previous.length; i += 1) {
      next[i + shift] = (next[i + shift] ?? 0) ^ mul(factor, previous[i]!);
    }
    if (2 * length <= n) {
      length = n + 1 - length;
      previous = locator;
      lastDiscrepancy = discrepancy;
      shift = 1;
    } else {
      shift += 1;
    }
    locator = next;
  }
  if (length * 2 > eccLength) return false;
  // Chien search: which powers are in error.
  const degrees: number[] = [];
  for (let degree = 0; degree < block.length; degree += 1) {
    if (evaluate(locator, EXP[(255 - degree) % 255]!) === 0) {
      degrees.push(degree);
    }
  }
  if (degrees.length !== length) return false;
  // Forney: how wrong each one is.
  const omega = new Array<number>(eccLength).fill(0);
  for (let i = 0; i < eccLength; i += 1) {
    for (let j = 0; j <= i && j < locator.length; j += 1) {
      omega[i]! ^= mul(synd[i - j]!, locator[j]!);
    }
  }
  const derivative: number[] = [];
  for (let i = 1; i < locator.length; i += 2) {
    derivative[i - 1] = locator[i]!;
    derivative[i] = 0;
  }
  for (const degree of degrees) {
    const inverse = EXP[(255 - degree) % 255]!;
    const denominator = evaluate(derivative, inverse);
    if (denominator === 0) return false;
    const magnitude = mul(
      EXP[degree % 255]!,
      div(evaluate(omega, inverse), denominator),
    );
    block[block.length - 1 - degree]! ^= magnitude;
  }
  return syndromes(block, eccLength).every((value) => value === 0);
}

/* ------------------------------------------------------------ matrix */

function rawDataModules(version: number): number {
  let result = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const align = Math.floor(version / 7) + 2;
    result -= (25 * align - 10) * align - 55;
    if (version >= 7) result -= 36;
  }
  return result;
}

function alignmentPositions(version: number): number[] {
  if (version === 1) return [];
  const size = version * 4 + 17;
  const count = Math.floor(version / 7) + 2;
  const step = Math.floor((version * 8 + count * 3 + 5) / (count * 4 - 4)) * 2;
  const out = [6];
  for (let pos = size - 7; out.length < count; pos -= step)
    out.splice(1, 0, pos);
  return out;
}

/** Which modules are patterns, not data (the encoder's `isFunction`). */
function functionModules(version: number): boolean[] {
  const size = version * 4 + 17;
  const is = new Array<boolean>(size * size).fill(false);
  const mark = (x: number, y: number) => {
    if (x >= 0 && x < size && y >= 0 && y < size) is[y * size + x] = true;
  };
  for (let i = 0; i < size; i += 1) {
    mark(6, i);
    mark(i, 6);
  }
  for (const [cx, cy] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ] as const) {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) mark(cx + dx, cy + dy);
    }
  }
  const align = alignmentPositions(version);
  const last = align.length - 1;
  align.forEach((ay, i) => {
    align.forEach((ax, j) => {
      if (
        (i === 0 && j === 0) ||
        (i === 0 && j === last) ||
        (i === last && j === 0)
      ) {
        return;
      }
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) mark(ax + dx, ay + dy);
      }
    });
  });
  for (let i = 0; i <= 8; i += 1) {
    mark(8, i);
    mark(i, 8);
  }
  for (let i = 0; i < 8; i += 1) {
    mark(size - 1 - i, 8);
    mark(8, size - 1 - i);
  }
  if (version >= 7) {
    for (let i = 0; i < 18; i += 1) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      mark(a, b);
      mark(b, a);
    }
  }
  return is;
}

function maskAt(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0:
      return (x + y) % 2 === 0;
    case 1:
      return y % 2 === 0;
    case 2:
      return x % 3 === 0;
    case 3:
      return (x + y) % 3 === 0;
    case 4:
      return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5:
      return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6:
      return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    default:
      return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
  }
}

/** The 32 valid format words, for nearest-match reading. */
const FORMATS: readonly number[] = Array.from({ length: 32 }, (_, value) => {
  let rem = value;
  for (let i = 0; i < 10; i += 1) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((value << 10) | rem) ^ 0x5412;
});

function bitCount(value: number): number {
  let count = 0;
  for (let v = value; v; v &= v - 1) count += 1;
  return count;
}

function readFormat(
  modules: ArrayLike<boolean | number>,
  size: number,
): { level: number; mask: number } | undefined {
  const at = (x: number, y: number) => (modules[y * size + x] ? 1 : 0);
  let first = 0;
  for (let i = 0; i <= 5; i += 1) first |= at(8, i) << i;
  first |= at(8, 7) << 6;
  first |= at(8, 8) << 7;
  first |= at(7, 8) << 8;
  for (let i = 9; i < 15; i += 1) first |= at(14 - i, 8) << i;
  let second = 0;
  for (let i = 0; i < 8; i += 1) second |= at(size - 1 - i, 8) << i;
  for (let i = 8; i < 15; i += 1) second |= at(8, size - 15 + i) << i;
  let best = -1;
  let bestDistance = 4;
  for (const read of [first, second]) {
    FORMATS.forEach((word, value) => {
      const distance = bitCount(word ^ read);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = value;
      }
    });
  }
  return best < 0 ? undefined : { level: best >>> 3, mask: best & 7 };
}

function readSegments(
  data: readonly number[],
  version: number,
): string | undefined {
  let position = 0;
  const total = data.length * 8;
  const take = (count: number): number => {
    let value = 0;
    for (let i = 0; i < count; i += 1) {
      const byte = data[position >>> 3] ?? 0;
      value = (value << 1) | ((byte >>> (7 - (position & 7))) & 1);
      position += 1;
    }
    return value;
  };
  const wide = version >= 27 ? 2 : version >= 10 ? 1 : 0;
  const bytes: number[] = [];
  let text = "";
  const flush = () => {
    if (bytes.length === 0) return;
    const chunk = new Uint8Array(bytes);
    bytes.length = 0;
    try {
      text += new TextDecoder("utf-8", { fatal: true }).decode(chunk);
    } catch {
      text += Array.from(chunk, (byte) => String.fromCharCode(byte)).join("");
    }
  };
  while (position + 4 <= total) {
    const mode = take(4);
    if (mode === 0) break;
    if (mode === 7) {
      // An ECI marker: one designator byte in every pass we draw or read.
      take(8);
      continue;
    }
    if (mode === 4) {
      const count = take([8, 16, 16][wide]!);
      if (position + count * 8 > total) return undefined;
      for (let i = 0; i < count; i += 1) bytes.push(take(8));
      continue;
    }
    flush();
    if (mode === 2) {
      let count = take([9, 11, 13][wide]!);
      if (position + Math.floor(count / 2) * 11 + (count % 2) * 6 > total) {
        return undefined;
      }
      for (; count >= 2; count -= 2) {
        const pair = take(11);
        text += ALPHANUMERIC[Math.floor(pair / 45)] ?? "";
        text += ALPHANUMERIC[pair % 45] ?? "";
      }
      if (count === 1) text += ALPHANUMERIC[take(6)] ?? "";
      continue;
    }
    if (mode === 1) {
      let count = take([10, 12, 14][wide]!);
      for (; count >= 3; count -= 3) {
        text += String(take(10)).padStart(3, "0");
      }
      if (count === 2) text += String(take(7)).padStart(2, "0");
      if (count === 1) text += String(take(4));
      continue;
    }
    return undefined;
  }
  flush();
  return text;
}

/** Reads a module grid (`modules[y * size + x]` truthy for dark). */
export function decodeQrMatrix(
  modules: ArrayLike<boolean | number>,
  size: number,
): string | undefined {
  const version = (size - 17) / 4;
  if (!Number.isInteger(version) || version < 1 || version > 40)
    return undefined;
  if (modules.length !== size * size) return undefined;
  const format = readFormat(modules, size);
  if (!format) return undefined;
  const row = LEVEL_ROW[format.level]!;
  const isFunction = functionModules(version);
  const rawCodewords = Math.floor(rawDataModules(version) / 8);
  const codewords = new Array<number>(rawCodewords).fill(0);
  let index = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vertical = 0; vertical < size; vertical += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vertical : vertical;
        if (isFunction[y * size + x] || index >= rawCodewords * 8) continue;
        const dark =
          Boolean(modules[y * size + x]) !== maskAt(format.mask, x, y);
        if (dark) codewords[index >>> 3]! |= 1 << (7 - (index & 7));
        index += 1;
      }
    }
  }
  const numBlocks = NUM_ERROR_CORRECTION_BLOCKS[row]![version]!;
  const eccLength = ECC_CODEWORDS_PER_BLOCK[row]![version]!;
  const numShort = numBlocks - (rawCodewords % numBlocks);
  const shortLength = Math.floor(rawCodewords / numBlocks);
  // Undo the interleave exactly as the encoder made it: every block is
  // `shortLength + 1` long, and a short block skips its last data position.
  const gap = shortLength - eccLength;
  const padded: number[][] = Array.from({ length: numBlocks }, () =>
    new Array<number>(shortLength + 1).fill(0),
  );
  let k = 0;
  for (let i = 0; i <= shortLength; i += 1) {
    for (let j = 0; j < numBlocks; j += 1) {
      if (i === gap && j < numShort) continue;
      padded[j]![i] = codewords[k] ?? 0;
      k += 1;
    }
  }
  const blocks = padded.map((block, j) =>
    j < numShort ? block.filter((_, i) => i !== gap) : block,
  );
  const data: number[] = [];
  for (const block of blocks) {
    if (!correct(block, eccLength)) return undefined;
    data.push(...block.slice(0, block.length - eccLength));
  }
  return readSegments(data, version);
}

/* ------------------------------------------------------------- image */

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Finder extends Point {
  readonly size: number;
  readonly hits: number;
}

/** Dark pixels, by comparing each to the mean of its neighbourhood. */
function binarize(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
): Uint8Array {
  const luminance = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < luminance.length; i += 1, p += 4) {
    luminance[i] =
      (rgba[p]! * 77 + rgba[p + 1]! * 150 + rgba[p + 2]! * 29) >> 8;
  }
  const stride = width + 1;
  const integral = new Uint32Array(stride * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let rowSum = 0;
    for (let x = 0; x < width; x += 1) {
      rowSum += luminance[y * width + x]!;
      integral[(y + 1) * stride + x + 1] =
        integral[y * stride + x + 1]! + rowSum;
    }
  }
  const radius = Math.max(8, Math.floor(Math.min(width, height) / 8));
  const dark = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width, x + radius + 1);
      const sum =
        integral[y1 * stride + x1]! -
        integral[y0 * stride + x1]! -
        integral[y1 * stride + x0]! +
        integral[y0 * stride + x0]!;
      const area = (x1 - x0) * (y1 - y0);
      dark[y * width + x] =
        luminance[y * width + x]! * area * 10 < sum * 9 ? 1 : 0;
    }
  }
  return dark;
}

/** Whether five runs are dark-light-dark-light-dark at 1:1:3:1:1. */
function finderRatio(runs: readonly number[]): number {
  const total = runs[0]! + runs[1]! + runs[2]! + runs[3]! + runs[4]!;
  if (total < 7) return 0;
  const unit = total / 7;
  const slack = unit * 0.75;
  return Math.abs(runs[0]! - unit) < slack &&
    Math.abs(runs[1]! - unit) < slack &&
    Math.abs(runs[2]! - 3 * unit) < slack * 1.6 &&
    Math.abs(runs[3]! - unit) < slack &&
    Math.abs(runs[4]! - unit) < slack
    ? unit
    : 0;
}

/** The five runs through (x, y) along one axis, and the refined centre. */
function crossRuns(
  dark: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
  vertical: boolean,
): { readonly centre: number; readonly unit: number } | undefined {
  const limit = vertical ? height : width;
  const at = (position: number) =>
    vertical ? dark[position * width + x]! : dark[y * width + position]!;
  const start = vertical ? y : x;
  if (!at(start)) return undefined;
  const runs = [0, 0, 0, 0, 0];
  let low = start;
  while (low >= 0 && at(low)) {
    runs[2]! += 1;
    low -= 1;
  }
  while (low >= 0 && !at(low)) {
    runs[1]! += 1;
    low -= 1;
  }
  while (low >= 0 && at(low)) {
    runs[0]! += 1;
    low -= 1;
  }
  let high = start + 1;
  while (high < limit && at(high)) {
    runs[2]! += 1;
    high += 1;
  }
  const coreEnd = high;
  while (high < limit && !at(high)) {
    runs[3]! += 1;
    high += 1;
  }
  while (high < limit && at(high)) {
    runs[4]! += 1;
    high += 1;
  }
  const unit = finderRatio(runs);
  return unit ? { centre: coreEnd - runs[2]! / 2, unit } : undefined;
}

function findFinders(
  dark: Uint8Array,
  width: number,
  height: number,
): Finder[] {
  const found: { x: number; y: number; size: number; hits: number }[] = [];
  const starts: number[] = [];
  const lengths: number[] = [];
  for (let y = 1; y < height; y += 2) {
    const row = y * width;
    starts.length = 0;
    lengths.length = 0;
    // Runs of one colour along the row; even indexes are dark.
    let x = 0;
    while (x < width && dark[row + x] === 0) x += 1;
    while (x < width) {
      const start = x;
      const value = dark[row + x]!;
      while (x < width && dark[row + x] === value) x += 1;
      starts.push(start);
      lengths.push(x - start);
    }
    for (let i = 0; i + 4 < lengths.length; i += 2) {
      const unit = finderRatio(lengths.slice(i, i + 5));
      if (!unit) continue;
      const centreX = Math.floor(starts[i + 2]! + lengths[i + 2]! / 2);
      const upright = crossRuns(dark, width, height, centreX, y, true);
      const across =
        upright &&
        crossRuns(
          dark,
          width,
          height,
          centreX,
          Math.floor(upright.centre),
          false,
        );
      if (!upright || !across) continue;
      const candidate = {
        x: across.centre,
        y: upright.centre,
        size: (upright.unit + across.unit) / 2,
      };
      const same = found.find(
        (other) =>
          Math.hypot(other.x - candidate.x, other.y - candidate.y) <
          Math.max(other.size, candidate.size) * 3,
      );
      if (same) {
        same.x = (same.x * same.hits + candidate.x) / (same.hits + 1);
        same.y = (same.y * same.hits + candidate.y) / (same.hits + 1);
        same.size = (same.size * same.hits + candidate.size) / (same.hits + 1);
        same.hits += 1;
      } else {
        found.push({ ...candidate, hits: 1 });
      }
    }
  }
  return found
    .filter((finder) => finder.hits >= 2)
    .sort((left, right) => right.hits - left.hits)
    .slice(0, 6);
}

/** The best three finders as top-left, top-right, bottom-left. */
function orderFinders(
  finders: readonly Finder[],
): [Finder, Finder, Finder] | undefined {
  let best: [Finder, Finder, Finder] | undefined;
  let bestScore = 0.35;
  for (let a = 0; a < finders.length; a += 1) {
    for (let b = a + 1; b < finders.length; b += 1) {
      for (let c = b + 1; c < finders.length; c += 1) {
        const trio = [finders[a]!, finders[b]!, finders[c]!];
        const sizes = trio.map((finder) => finder.size);
        if (Math.max(...sizes) > Math.min(...sizes) * 1.6) continue;
        // The corner is the one whose two sides are most equal and square.
        for (let corner = 0; corner < 3; corner += 1) {
          const origin = trio[corner]!;
          const one = trio[(corner + 1) % 3]!;
          const two = trio[(corner + 2) % 3]!;
          const d1 = Math.hypot(one.x - origin.x, one.y - origin.y);
          const d2 = Math.hypot(two.x - origin.x, two.y - origin.y);
          const hyp = Math.hypot(one.x - two.x, one.y - two.y);
          const score =
            Math.abs(d1 - d2) / Math.max(d1, d2) +
            Math.abs(hyp - Math.SQRT2 * ((d1 + d2) / 2)) / hyp;
          if (score < bestScore) {
            bestScore = score;
            const cross =
              (one.x - origin.x) * (two.y - origin.y) -
              (one.y - origin.y) * (two.x - origin.x);
            best = cross > 0 ? [origin, one, two] : [origin, two, one];
          }
        }
      }
    }
  }
  return best;
}

/** The projective map taking four grid points to four image points. */
function homography(
  from: readonly Point[],
  to: readonly Point[],
): ((x: number, y: number) => Point) | undefined {
  const rows: number[][] = [];
  for (let i = 0; i < 4; i += 1) {
    const { x, y } = from[i]!;
    const { x: u, y: v } = to[i]!;
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    rows.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let column = 0; column < 8; column += 1) {
    let pivot = column;
    for (let r = column + 1; r < 8; r += 1) {
      if (Math.abs(rows[r]![column]!) > Math.abs(rows[pivot]![column]!))
        pivot = r;
    }
    if (Math.abs(rows[pivot]![column]!) < 1e-9) return undefined;
    [rows[column], rows[pivot]] = [rows[pivot]!, rows[column]!];
    for (let r = 0; r < 8; r += 1) {
      if (r === column) continue;
      const factor = rows[r]![column]! / rows[column]![column]!;
      for (let c = column; c < 9; c += 1)
        rows[r]![c]! -= factor * rows[column]![c]!;
    }
  }
  const h = rows.map((row, i) => row[8]! / row[i]!);
  return (x, y) => {
    const w = h[6]! * x + h[7]! * y + 1;
    return {
      x: (h[0]! * x + h[1]! * y + h[2]!) / w,
      y: (h[3]! * x + h[4]! * y + h[5]!) / w,
    };
  };
}

/** Looks near `guess` for the small square-in-square alignment pattern. */
function findAlignment(
  dark: Uint8Array,
  width: number,
  height: number,
  guess: Point,
  ux: Point,
  uy: Point,
): Point | undefined {
  const sample = (x: number, y: number) => {
    const px = Math.floor(x);
    const py = Math.floor(y);
    return px >= 0 && px < width && py >= 0 && py < height
      ? dark[py * width + px]!
      : 0;
  };
  const unit = Math.max(1, Math.hypot(ux.x, ux.y));
  const step = Math.max(1, unit / 4);
  // Several nearby positions see the whole pattern; its centre is their
  // middle, so keep every position that ties for the best score.
  let sumX = 0;
  let sumY = 0;
  let ties = 0;
  let bestScore = 22;
  for (let dy = -5 * unit; dy <= 5 * unit; dy += step) {
    for (let dx = -5 * unit; dx <= 5 * unit; dx += step) {
      const cx = guess.x + dx;
      const cy = guess.y + dy;
      let score = 0;
      for (let j = -2; j <= 2; j += 1) {
        for (let i = -2; i <= 2; i += 1) {
          const ring = Math.max(Math.abs(i), Math.abs(j));
          const isDark = sample(
            cx + i * ux.x + j * uy.x,
            cy + i * ux.y + j * uy.y,
          );
          if ((ring === 1) !== (isDark === 1)) score += 1;
        }
      }
      if (score < bestScore) continue;
      if (score > bestScore) {
        bestScore = score;
        sumX = 0;
        sumY = 0;
        ties = 0;
      }
      sumX += cx;
      sumY += cy;
      ties += 1;
    }
  }
  return ties > 0 ? { x: sumX / ties, y: sumY / ties } : undefined;
}

function sampleGrid(
  dark: Uint8Array,
  width: number,
  height: number,
  size: number,
  project: (x: number, y: number) => Point,
): Uint8Array | undefined {
  const modules = new Uint8Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const point = project(x + 0.5, y + 0.5);
      const px = Math.floor(point.x);
      const py = Math.floor(point.y);
      if (px < -2 || py < -2 || px > width + 1 || py > height + 1)
        return undefined;
      const cx = Math.min(width - 1, Math.max(0, px));
      const cy = Math.min(height - 1, Math.max(0, py));
      modules[y * size + x] = dark[cy * width + cx]!;
    }
  }
  return modules;
}

function transpose(modules: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(modules.length);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1)
      out[x * size + y] = modules[y * size + x]!;
  }
  return out;
}

/** Reads the QR Code in an RGBA frame (`ImageData.data`), if there is one. */
export function decodeQrImage(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
): string | undefined {
  if (width < 21 || height < 21 || rgba.length < width * height * 4) {
    return undefined;
  }
  const dark = binarize(rgba, width, height);
  const ordered = orderFinders(findFinders(dark, width, height));
  if (!ordered) return undefined;
  const [topLeft, topRight, bottomLeft] = ordered;
  const unit = (topLeft.size + topRight.size + bottomLeft.size) / 3;
  const across = Math.hypot(topRight.x - topLeft.x, topRight.y - topLeft.y);
  const down = Math.hypot(bottomLeft.x - topLeft.x, bottomLeft.y - topLeft.y);
  const estimate = (across + down) / 2 / unit + 7;
  const version = Math.round((estimate - 17) / 4);
  for (const candidate of [version, version - 1, version + 1]) {
    if (candidate < 1 || candidate > 40) continue;
    const size = candidate * 4 + 17;
    const span = size - 7;
    const grid = [
      { x: 3.5, y: 3.5 },
      { x: size - 3.5, y: 3.5 },
      { x: 3.5, y: size - 3.5 },
    ];
    const ux = {
      x: (topRight.x - topLeft.x) / span,
      y: (topRight.y - topLeft.y) / span,
    };
    const uy = {
      x: (bottomLeft.x - topLeft.x) / span,
      y: (bottomLeft.y - topLeft.y) / span,
    };
    const corner = {
      x: topRight.x + bottomLeft.x - topLeft.x,
      y: topRight.y + bottomLeft.y - topLeft.y,
    };
    const projections: ((x: number, y: number) => Point)[] = [];
    if (candidate >= 2) {
      const aligned = findAlignment(
        dark,
        width,
        height,
        { x: corner.x - 3 * (ux.x + uy.x), y: corner.y - 3 * (ux.y + uy.y) },
        ux,
        uy,
      );
      const projective =
        aligned &&
        homography(
          [...grid, { x: size - 6.5, y: size - 6.5 }],
          [topLeft, topRight, bottomLeft, aligned],
        );
      if (projective) projections.push(projective);
    }
    const flat = homography(
      [...grid, { x: size - 3.5, y: size - 3.5 }],
      [topLeft, topRight, bottomLeft, corner],
    );
    if (flat) projections.push(flat);
    for (const project of projections) {
      const modules = sampleGrid(dark, width, height, size, project);
      if (!modules) continue;
      const text =
        decodeQrMatrix(modules, size) ??
        // A mirrored picture (a selfie camera) is the same grid transposed.
        decodeQrMatrix(transpose(modules, size), size);
      if (text !== undefined) return text;
    }
  }
  return undefined;
}
