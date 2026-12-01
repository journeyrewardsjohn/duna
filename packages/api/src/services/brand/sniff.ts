/**
 * What a file is, read from its own bytes (never from its name or the type
 * the browser claimed), and how large its picture is. Files are parsed,
 * never executed or rendered on the server.
 */
import { isPng } from "./png";

export type SniffedMedia =
  | {
      readonly kind: "image";
      readonly contentType: "image/png" | "image/jpeg" | "image/webp";
      readonly extension: "png" | "jpg" | "webp";
      readonly width: number;
      readonly height: number;
    }
  | {
      readonly kind: "svg";
      readonly contentType: "image/svg+xml";
      readonly extension: "svg";
    }
  | {
      readonly kind: "video";
      readonly contentType: "video/mp4";
      readonly extension: "mp4";
    };

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length));

function jpegSize(bytes: Uint8Array) {
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) return undefined;
    const marker = bytes[offset + 1]!;
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const length = (bytes[offset + 2]! << 8) | bytes[offset + 3]!;
    // SOF0–SOF15 hold the frame size, except DHT (C4), JPG (C8) and DAC (CC).
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    ) {
      return {
        height: (bytes[offset + 5]! << 8) | bytes[offset + 6]!,
        width: (bytes[offset + 7]! << 8) | bytes[offset + 8]!,
      };
    }
    if (length < 2) return undefined;
    offset += 2 + length;
  }
  return undefined;
}

function webpSize(bytes: Uint8Array) {
  if (bytes.length < 30) return undefined;
  const format = ascii(bytes, 12, 4);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (format === "VP8X") {
    return {
      width: 1 + (bytes[24]! | (bytes[25]! << 8) | (bytes[26]! << 16)),
      height: 1 + (bytes[27]! | (bytes[28]! << 8) | (bytes[29]! << 16)),
    };
  }
  if (format === "VP8 ") {
    return {
      width: view.getUint16(26, true) & 0x3fff,
      height: view.getUint16(28, true) & 0x3fff,
    };
  }
  if (format === "VP8L" && bytes[20] === 0x2f) {
    const bits = view.getUint32(21, true);
    return {
      width: 1 + (bits & 0x3fff),
      height: 1 + ((bits >> 14) & 0x3fff),
    };
  }
  return undefined;
}

/** An SVG document: text whose first element is `<svg`. */
export function looksLikeSvg(bytes: Uint8Array): boolean {
  const head = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.subarray(0, 2_048))
    .replace(/^\uFEFF/, "")
    .replace(/<\?xml[\s\S]*?\?>/i, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<!DOCTYPE[^>]*>/i, "")
    .trimStart();
  return /^<svg[\s>]/i.test(head);
}

export function sniffMedia(bytes: Uint8Array): SniffedMedia | undefined {
  if (isPng(bytes)) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return {
      kind: "image",
      contentType: "image/png",
      extension: "png",
      width: view.getUint32(16),
      height: view.getUint32(20),
    };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    const size = jpegSize(bytes);
    return size
      ? { kind: "image", contentType: "image/jpeg", extension: "jpg", ...size }
      : undefined;
  }
  if (
    bytes.length > 16 &&
    ascii(bytes, 0, 4) === "RIFF" &&
    ascii(bytes, 8, 4) === "WEBP"
  ) {
    const size = webpSize(bytes);
    return size
      ? { kind: "image", contentType: "image/webp", extension: "webp", ...size }
      : undefined;
  }
  if (bytes.length > 12 && ascii(bytes, 4, 4) === "ftyp") {
    const brand = ascii(bytes, 8, 4);
    // ISO base media brands a browser plays as MP4; not QuickTime, not HEIC.
    if (
      ["isom", "iso2", "iso5", "iso6", "mp41", "mp42", "avc1", "M4V "].includes(
        brand,
      )
    )
      return { kind: "video", contentType: "video/mp4", extension: "mp4" };
    return undefined;
  }
  if (looksLikeSvg(bytes))
    return { kind: "svg", contentType: "image/svg+xml", extension: "svg" };
  return undefined;
}
