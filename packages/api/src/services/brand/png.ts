/**
 * A small PNG reader and writer on node:zlib, so Duna can make a logo's
 * sizes and read a poster's brightness on the server without an image
 * library. It reads 8-bit, non-interlaced PNGs (grey, RGB, palette, with or
 * without alpha), which is what the crop tool and the demo generator write.
 * Bytes are only ever parsed as pixels; nothing here executes or renders a
 * file.
 */
import { deflateSync, inflateSync } from "node:zlib";

export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  /** width × height × 4, straight (not premultiplied) alpha. */
  readonly data: Uint8Array;
}

export class PngError extends Error {}

const SIGNATURE = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_EDGE = 8_192;
const MAX_PIXELS = 20_000_000;

export function isPng(bytes: Uint8Array): boolean {
  return (
    bytes.length > 24 &&
    SIGNATURE.every((value, index) => bytes[index] === value)
  );
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1)
    c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const paeth = (a: number, b: number, c: number) => {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

export function decodePng(bytes: Uint8Array): RgbaImage {
  if (!isPng(bytes)) throw new PngError("Not a PNG file.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  let width = 0;
  let height = 0;
  let colorType = -1;
  let palette: Uint8Array | undefined;
  let transparency: Uint8Array | undefined;
  const idat: Uint8Array[] = [];
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(
      bytes[offset + 4]!,
      bytes[offset + 5]!,
      bytes[offset + 6]!,
      bytes[offset + 7]!,
    );
    const start = offset + 8;
    const end = start + length;
    if (end + 4 > bytes.length) throw new PngError("The PNG is cut short.");
    const body = bytes.subarray(start, end);
    if (type === "IHDR") {
      width = view.getUint32(start);
      height = view.getUint32(start + 4);
      colorType = body[9]!;
      if (
        body[8] !== 8 ||
        body[12] !== 0 ||
        ![0, 2, 3, 4, 6].includes(colorType)
      )
        throw new PngError("Use an 8-bit PNG that is not interlaced.");
      if (
        width < 1 ||
        height < 1 ||
        width > MAX_EDGE ||
        height > MAX_EDGE ||
        width * height > MAX_PIXELS
      )
        throw new PngError("The PNG is too large.");
    } else if (type === "PLTE") palette = body;
    else if (type === "tRNS") transparency = body;
    else if (type === "IDAT") idat.push(body);
    else if (type === "IEND") break;
    offset = end + 4;
  }
  if (!width || idat.length === 0) throw new PngError("The PNG has no image.");
  const channels = [1, 0, 3, 1, 2, 0, 4][colorType]!;
  const stride = width * channels;
  let raw: Uint8Array;
  try {
    raw = inflateSync(Buffer.concat(idat), {
      maxOutputLength: (stride + 1) * height,
    });
  } catch {
    throw new PngError("The PNG could not be read.");
  }
  if (raw.length !== (stride + 1) * height)
    throw new PngError("The PNG could not be read.");
  const pixels = new Uint8Array(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)]!;
    const row = y * stride;
    const source = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? pixels[row + x - channels]! : 0;
      const up = y > 0 ? pixels[row - stride + x]! : 0;
      const corner =
        y > 0 && x >= channels ? pixels[row - stride + x - channels]! : 0;
      const value = raw[source + x]!;
      const predicted =
        filter === 0
          ? 0
          : filter === 1
            ? left
            : filter === 2
              ? up
              : filter === 3
                ? (left + up) >> 1
                : filter === 4
                  ? paeth(left, up, corner)
                  : -1;
      if (predicted < 0) throw new PngError("The PNG could not be read.");
      pixels[row + x] = (value + predicted) & 0xff;
    }
  }
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const from = i * channels;
    const to = i * 4;
    if (colorType === 6) {
      data.set(pixels.subarray(from, from + 4), to);
    } else if (colorType === 2) {
      data.set(pixels.subarray(from, from + 3), to);
      data[to + 3] = 255;
    } else if (colorType === 0 || colorType === 4) {
      const grey = pixels[from]!;
      data[to] = grey;
      data[to + 1] = grey;
      data[to + 2] = grey;
      data[to + 3] = colorType === 4 ? pixels[from + 1]! : 255;
    } else {
      const index = pixels[from]!;
      if (!palette || index * 3 + 2 >= palette.length)
        throw new PngError("The PNG could not be read.");
      data[to] = palette[index * 3]!;
      data[to + 1] = palette[index * 3 + 1]!;
      data[to + 2] = palette[index * 3 + 2]!;
      data[to + 3] = transparency?.[index] ?? 255;
    }
  }
  return { width, height, data };
}

function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(body.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
}

export function encodePng(image: RgbaImage): Uint8Array {
  const { width, height, data } = image;
  if (data.length !== width * height * 4)
    throw new PngError("The image is not width × height × 4.");
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 6, 0, 0, 0], 8);
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    // Filter 1 (Sub): flat grounds and soft edges compress well with it.
    const row = y * (stride + 1);
    raw[row] = 1;
    for (let x = 0; x < stride; x += 1) {
      const value = data[y * stride + x]!;
      const left = x >= 4 ? data[y * stride + x - 4]! : 0;
      raw[row + 1 + x] = (value - left) & 0xff;
    }
  }
  return Buffer.concat([
    SIGNATURE,
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", new Uint8Array(0)),
  ]);
}

/** The middle of an image in the given shape (width over height), unscaled. */
export function cropRgba(image: RgbaImage, ratio: number): RgbaImage {
  const width = Math.max(
    1,
    Math.min(image.width, Math.round(image.height * ratio)),
  );
  const height = Math.max(
    1,
    Math.min(image.height, Math.round(image.width / ratio)),
  );
  if (width === image.width && height === image.height) return image;
  const left = Math.floor((image.width - width) / 2);
  const top = Math.floor((image.height - height) / 2);
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const from = ((top + y) * image.width + left) * 4;
    data.set(image.data.subarray(from, from + width * 4), y * width * 4);
  }
  return { width, height, data };
}

/**
 * A smaller copy, by averaging the source pixels under each target pixel
 * with alpha weighting (so a transparent edge does not darken). Only makes
 * images smaller or the same size.
 */
export function resizeRgba(
  image: RgbaImage,
  width: number,
  height: number,
): RgbaImage {
  if (width > image.width || height > image.height || width < 1 || height < 1)
    throw new PngError("A size can only be made smaller than its master.");
  if (width === image.width && height === image.height) return image;
  const data = new Uint8Array(width * height * 4);
  const scaleX = image.width / width;
  const scaleY = image.height / height;
  for (let y = 0; y < height; y += 1) {
    const y0 = y * scaleY;
    const y1 = (y + 1) * scaleY;
    for (let x = 0; x < width; x += 1) {
      const x0 = x * scaleX;
      const x1 = (x + 1) * scaleX;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let area = 0;
      for (let sy = Math.floor(y0); sy < Math.ceil(y1); sy += 1) {
        const wy = Math.min(sy + 1, y1) - Math.max(sy, y0);
        for (let sx = Math.floor(x0); sx < Math.ceil(x1); sx += 1) {
          const wx = Math.min(sx + 1, x1) - Math.max(sx, x0);
          const weight = wx * wy;
          const at = (sy * image.width + sx) * 4;
          const alpha = image.data[at + 3]! * weight;
          r += image.data[at]! * alpha;
          g += image.data[at + 1]! * alpha;
          b += image.data[at + 2]! * alpha;
          a += alpha;
          area += weight;
        }
      }
      const to = (y * width + x) * 4;
      if (a > 0) {
        data[to] = Math.round(r / a);
        data[to + 1] = Math.round(g / a);
        data[to + 2] = Math.round(b / a);
      }
      data[to + 3] = Math.round(a / area);
    }
  }
  return { width, height, data };
}
