/**
 * Pictures found on a club's own website: fetched safely, and drawn into the
 * logo masters the crop tool would have sent (docs/product/club-brand.md,
 * "From the club's website"). Its own entry point, because it is the one
 * brand module that needs an image library.
 */
import { lookup } from "node:dns";
import { get } from "node:https";
import {
  CLUB_LOGO_GROUNDS,
  type ClubLogoShape,
  type ClubLogoSlot,
  logoTone,
  relativeLuminance,
} from "@duna/tideline-core";
import sharp, { type Sharp } from "sharp";
import { isBlockedAddress, normaliseSetupUrl } from "../setup/url-safety";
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

const TIMEOUT_MS = 15_000;
const REDIRECTS = 3;
/** 40 megapixels: more is a mistake or an attack, never a logo. */
const MAX_PIXELS = 40_000_000;

/**
 * Reads one public https file. The address is checked where the connection
 * is made, so a name can't answer differently the second time it is asked.
 */
export const fetchPublicImage: FetchImage = async (address, maxBytes) => {
  let url = address;
  for (let hop = 0; hop <= REDIRECTS; hop += 1) {
    const checked = normaliseSetupUrl(url);
    if (!checked.ok || !checked.url.startsWith("https://"))
      return { ok: false, reason: "gone" };
    const answer = await request(checked.url, maxBytes);
    if (!("redirect" in answer)) return answer;
    url = new URL(answer.redirect, checked.url).toString();
  }
  return { ok: false, reason: "gone" };
};

function request(
  url: string,
  maxBytes: number,
): Promise<FetchedImage | { readonly redirect: string }> {
  return new Promise((resolve) => {
    let blocked = false;
    const call = get(
      url,
      {
        headers: { accept: "image/*", "user-agent": "Duna/1.0" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        lookup: (hostname, options, done) =>
          lookup(hostname, { ...options, all: true }, (error, found) => {
            if (error) return done(error, "", 0);
            if (
              found.length === 0 ||
              found.some((entry) => isBlockedAddress(entry.address))
            ) {
              blocked = true;
              return done(new Error("Address not allowed"), "", 0);
            }
            if (options.all) return done(null, found);
            done(null, found[0]!.address, found[0]!.family);
          }),
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const { location } = response.headers;
        if (status >= 300 && status < 400 && location) {
          response.destroy();
          return resolve({ redirect: location });
        }
        if (status !== 200) {
          response.destroy();
          return resolve({
            ok: false,
            reason: status >= 500 || status === 429 ? "unreachable" : "gone",
          });
        }
        const parts: Buffer[] = [];
        let size = 0;
        response.on("data", (part: Buffer) => {
          size += part.length;
          if (size > maxBytes) {
            resolve({ ok: false, reason: "gone" });
            return response.destroy();
          }
          parts.push(part);
        });
        response.on("end", () =>
          resolve({ ok: true, bytes: new Uint8Array(Buffer.concat(parts)) }),
        );
        response.on("error", () =>
          resolve({ ok: false, reason: "unreachable" }),
        );
      },
    );
    call.on("error", () =>
      resolve({ ok: false, reason: blocked ? "gone" : "unreachable" }),
    );
  });
}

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

/** The logo without the empty space around it, or nothing usable. */
async function inkOf(bytes: Uint8Array): Promise<Ink | undefined> {
  const media = sniffMedia(bytes);
  if (!media || media.kind === "video") return undefined;
  let input = Buffer.from(bytes);
  if (media.kind === "svg") {
    const safe = sanitizeSvg(new TextDecoder().decode(bytes));
    if (!safe.ok) return undefined;
    input = Buffer.from(safe.svg);
  }
  try {
    const whole = await sharp(input, {
      limitInputPixels: MAX_PIXELS,
      ...(media.kind === "svg" ? { density: 288 } : {}),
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
  if (media.width < 800 || media.height < 400) return undefined;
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
