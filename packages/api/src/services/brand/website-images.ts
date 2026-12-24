/**
 * Pictures found on a club's own website: fetched safely, and drawn into the
 * logo masters the crop tool would have sent (docs/product/club-brand.md,
 * "From the club's website"). Its own entry point, because it is the one
 * brand module that needs an image library.
 */
import {
  CLUB_LOGO_GROUNDS,
  type ClubLogoShape,
  type ClubLogoSlot,
  logoTone,
  relativeLuminance,
} from "@duna/tideline-core";
import sharp, { type Sharp } from "sharp";
import { fetchPublic } from "../setup/public-fetch";
import { brandLimits } from "./limits";
import type { BrandLogoGround } from "../../contracts/brand";
import { decodePng } from "./png";
import { sniffMedia } from "./sniff";
import { sanitizeSvg } from "./svg";

/** `gone`: asking again will not help. `unreachable`: it may. */
export type FetchedImage =
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly reason: "gone" | "unreachable" };
export type FetchImage = (
  url: string,
  maxBytes: number,
) => Promise<FetchedImage>;

/** 40 megapixels: more is a mistake or an attack, never a logo. */
const MAX_PIXELS = 40_000_000;

/** Reads one public https file (../setup/public-fetch.ts). */
export const fetchPublicImage: FetchImage = async (address, maxBytes) => {
  const answer = await fetchPublic(address, {
    accept: "image/*,video/mp4;q=0.9",
    maxBytes,
    // A film takes longer than a picture.
    timeoutMs:
      maxBytes > brandLimits.inspirationImageMaxBytes ? 60_000 : 15_000,
  });
  if (answer.ok && answer.status === 200)
    return { ok: true, bytes: answer.bytes };
  const later = answer.ok
    ? answer.status >= 500 || answer.status === 429
    : answer.reason === "no-response" || answer.reason === "timed-out";
  return { ok: false, reason: later ? "unreachable" : "gone" };
};

export interface DrawnLogo {
  readonly slot: ClubLogoSlot;
  readonly backing: BrandLogoGround;
  readonly master: Uint8Array;
}

interface Ink {
  readonly image: Sharp;
  readonly width: number;
  readonly height: number;
  /** The logo's own ground, for one that is not cut out. */
  readonly ground?: {
    readonly r: number;
    readonly g: number;
    readonly b: number;
  };
}

/** The file as the image library may open it: a vector is cleaned first. */
function openable(
  bytes: Uint8Array,
): { readonly input: Buffer; readonly vector: boolean } | undefined {
  const media = sniffMedia(bytes);
  if (!media || media.kind === "video") return undefined;
  if (media.kind === "image")
    return { input: Buffer.from(bytes), vector: false };
  const safe = sanitizeSvg(new TextDecoder().decode(bytes));
  return safe.ok ? { input: Buffer.from(safe.svg), vector: true } : undefined;
}

/** The logo without the empty space around it, or nothing usable. */
async function inkOf(bytes: Uint8Array): Promise<Ink | undefined> {
  const file = openable(bytes);
  if (!file) return undefined;
  try {
    const whole = await sharp(file.input, {
      limitInputPixels: MAX_PIXELS,
      ...(file.vector ? { density: 288 } : {}),
    })
      .rotate()
      .resize({
        width: 2_400,
        height: 2_400,
        fit: "inside",
        withoutEnlargement: true,
      })
      .toColourspace("srgb")
      .ensureAlpha()
      .png()
      .toBuffer();
    const { data: corner } = await sharp(whole)
      .extract({ left: 0, top: 0, width: 1, height: 1 })
      .raw()
      .toBuffer({ resolveWithObject: true });
    const opaque = (await sharp(whole).stats()).isOpaque;
    const { data, info } = await sharp(whole)
      .trim({ threshold: 12 })
      .png()
      .toBuffer({ resolveWithObject: true });
    if (Math.max(info.width, info.height) < brandLimits.logoMinEdge)
      return undefined;
    return {
      image: sharp(data),
      width: info.width,
      height: info.height,
      ...(opaque
        ? { ground: { r: corner[0]!, g: corner[1]!, b: corner[2]! } }
        : {}),
    };
  } catch {
    // Not an image the library can read, or nothing but one colour.
    return undefined;
  }
}

async function place(
  ink: Ink,
  shape: ClubLogoShape,
  background: string | { r: number; g: number; b: number } | undefined,
): Promise<Uint8Array | undefined> {
  const box =
    shape === "square"
      ? { width: brandLimits.squareMaster, height: brandLimits.squareMaster }
      : brandLimits.wideMaster;
  // Room to breathe on a ground; edge to edge where the page is the ground.
  const margin = background ? 0.12 : 0.02;
  const inner = {
    width: Math.round(box.width - box.height * margin * 2),
    height: Math.round(box.height * (1 - margin * 2)),
  };
  const mark = await ink.image
    .clone()
    .resize({ ...inner, fit: "inside" })
    .png()
    .toBuffer();
  const master = await sharp({
    create: {
      ...box,
      channels: 4,
      background: background ?? { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: mark, gravity: "centre" }])
    .png({ compressionLevel: 9 })
    .toBuffer();
  return master.length > brandLimits.masterMaxBytes
    ? undefined
    : new Uint8Array(master);
}

/** Twice as wide as high reads as a wordmark, not a mark. */
const WIDE = 2;

/**
 * The slots one logo can honestly fill. A light logo is given a dark ground
 * where the page is light, and the other way round; every other slot stays
 * automatic. Empty: Duna can't use this file.
 */
export async function drawWebsiteLogo(
  bytes: Uint8Array,
  only?: ClubLogoShape,
): Promise<readonly DrawnLogo[]> {
  const ink = await inkOf(bytes);
  if (!ink) return [];
  const shape: ClubLogoShape =
    ink.width / ink.height >= WIDE ? "wide" : "square";
  if (only && shape !== only) return [];
  if (ink.ground) {
    const master = await place(ink, shape, ink.ground);
    return master
      ? [
          {
            slot: `${shape}-light`,
            backing: relativeLuminance(ink.ground) > 0.3 ? "light" : "dark",
            master,
          },
        ]
      : [];
  }
  const clear = await place(ink, shape, undefined);
  if (!clear) return [];
  const tone = logoTone(decodePng(clear));
  const own = tone === "light" ? "dark" : "light";
  const drawn: DrawnLogo[] = [
    { slot: `${shape}-${own}`, backing: "transparent", master: clear },
  ];
  if (tone !== "mixed") {
    const other = own === "light" ? "dark" : "light";
    const backed = await place(ink, shape, CLUB_LOGO_GROUNDS[own]);
    if (backed)
      drawn.push({ slot: `${shape}-${other}`, backing: own, master: backed });
  }
  return drawn;
}

/** Smaller than this at the top of a club page looks broken. */
const PHOTO_MIN = { width: 800, height: 400 };

/** The colours a logo is drawn in, the largest area first; greys are not. */
async function inkColors(picture: Sharp): Promise<string[]> {
  const { data } = await picture
    .clone()
    .resize({ width: 64, height: 64, fit: "inside" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const areas = new Map<string, { count: number; sum: number[] }>();
  for (let at = 0; at < data.length; at += 4) {
    const rgb = [data[at]!, data[at + 1]!, data[at + 2]!];
    if (data[at + 3]! < 200) continue;
    if (Math.max(...rgb) - Math.min(...rgb) < 32) continue;
    const key = rgb.map((part) => part >> 5).join();
    const area = areas.get(key) ?? { count: 0, sum: [0, 0, 0] };
    area.count += 1;
    rgb.forEach((part, index) => (area.sum[index]! += part));
    areas.set(key, area);
  }
  return [...areas.values()]
    .filter((area) => area.count >= 12)
    .sort((left, right) => right.count - left.count)
    .slice(0, 4)
    .map(({ count, sum }) =>
      `#${sum
        .map((part) =>
          Math.round(part / count)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")}`.toUpperCase(),
    );
}

/** A small copy of a picture on a website, to choose from (../setup/look). */
export async function drawSmallCopy(
  url: string,
  as: "logo" | "photo",
  fetchImage: FetchImage = fetchPublicImage,
) {
  const found = await fetchImage(url, brandLimits.inspirationImageMaxBytes);
  const file = found.ok ? openable(found.bytes) : undefined;
  if (!file || (as === "photo" && file.vector)) return undefined;
  try {
    const picture = sharp(file.input, {
      limitInputPixels: MAX_PIXELS,
      ...(file.vector ? { density: 144 } : {}),
    }).rotate();
    const { width = 0, height = 0 } = await picture.metadata();
    if (
      as === "photo"
        ? width < PHOTO_MIN.width || height < PHOTO_MIN.height
        : !file.vector && Math.max(width, height) < brandLimits.logoMinEdge
    )
      return undefined;
    const small = await picture
      .clone()
      .resize({ width: 384, height: 384, fit: "inside" })
      // Mid grey: a white logo and a black one both show on it.
      .flatten({ background: "#8c8c8c" })
      .toColourspace("srgb")
      .jpeg({ quality: 72 })
      .toBuffer();
    return {
      dataUrl: `data:image/jpeg;base64,${small.toString("base64")}`,
      width,
      height,
      colors: as === "logo" ? await inkColors(picture) : [],
    };
  } catch {
    return undefined;
  }
}

/** A photo wide enough for the top of a club page. */
export async function readWebsitePhoto(bytes: Uint8Array): Promise<
  | {
      readonly bytes: Uint8Array;
      readonly contentType: "image/jpeg";
    }
  | undefined
> {
  const media = sniffMedia(bytes);
  if (!media || media.kind !== "image") return undefined;
  if (media.width < PHOTO_MIN.width || media.height < PHOTO_MIN.height)
    return undefined;
  try {
    const photo = await sharp(Buffer.from(bytes), {
      limitInputPixels: MAX_PIXELS,
    })
      .rotate()
      .resize({ width: 2_400, withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      // Written again without the original's EXIF, place included.
      .toColourspace("srgb")
      .jpeg({ quality: 84, mozjpeg: true })
      .toBuffer();
    return { bytes: new Uint8Array(photo), contentType: "image/jpeg" };
  } catch {
    return undefined;
  }
}
