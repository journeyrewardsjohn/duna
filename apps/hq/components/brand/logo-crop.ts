/**
 * The logo crop tool's arithmetic: where a logo sits in a shape for a given
 * size and position, and the shapes Duna needs. Pure, so the crop a person
 * sees is the crop that is saved.
 */
import { brandLimits } from "@duna/api/brand-limits";
import {
  CLUB_LOGO_SLOTS,
  type ClubLogoEntry,
  type ClubLogoSet,
  type ClubLogoSlot,
  type ClubLogoTone,
} from "@duna/tideline-core";

export type LogoGround = "transparent" | "light" | "dark";

export const logoShapes = {
  square: {
    label: "Square logo",
    width: brandLimits.squareMaster,
    height: brandLimits.squareMaster,
  },
  wide: {
    label: "Horizontal logo",
    width: brandLimits.wideMaster.width,
    height: brandLimits.wideMaster.height,
  },
} as const;

export type LogoShape = keyof typeof logoShapes;

/** Salt and Night Court: the two grounds a logo can be given. */
export const groundColour: Record<
  Exclude<LogoGround, "transparent">,
  string
> = {
  light: "#F4F2EC",
  dark: "#0E1A22",
};

export interface LogoCrop {
  /** 1 fits the whole logo inside the padded shape; larger crops in. */
  readonly zoom: number;
  /** The logo's centre, as a fraction of the shape from its centre (−0.5 to 0.5). */
  readonly x: number;
  readonly y: number;
}

export const ZOOM_MIN = 0.4;
export const ZOOM_MAX = 3;
/** Clear space kept around a logo at zoom 1, as a fraction of the shape. */
export const LOGO_PADDING = 0.12;

export const defaultCrop: LogoCrop = { zoom: 1, x: 0, y: 0 };

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, Number.isFinite(value) ? value : low));

export function clampCrop(crop: LogoCrop): LogoCrop {
  return {
    zoom: clamp(crop.zoom, ZOOM_MIN, ZOOM_MAX),
    x: clamp(crop.x, -0.5, 0.5),
    y: clamp(crop.y, -0.5, 0.5),
  };
}

/** Where the logo is drawn in the shape, in the shape's own pixels. */
export function logoPlacement(
  image: { readonly width: number; readonly height: number },
  shape: { readonly width: number; readonly height: number },
  crop: LogoCrop,
): { x: number; y: number; width: number; height: number } {
  const safe = clampCrop(crop);
  const fit = Math.min(
    (shape.width * (1 - 2 * LOGO_PADDING)) / image.width,
    (shape.height * (1 - 2 * LOGO_PADDING)) / image.height,
  );
  const width = image.width * fit * safe.zoom;
  const height = image.height * fit * safe.zoom;
  return {
    x: shape.width / 2 + safe.x * shape.width - width / 2,
    y: shape.height / 2 + safe.y * shape.height - height / 2,
    width,
    height,
  };
}

/** Draws one shape: its ground, then the logo where the crop puts it. */
export function drawLogoShape(
  context: CanvasRenderingContext2D,
  image: CanvasImageSource,
  /** The logo's own size (an SVG's comes from its viewBox). */
  size: { readonly width: number; readonly height: number },
  shape: { readonly width: number; readonly height: number },
  crop: LogoCrop,
  ground: LogoGround,
): void {
  context.clearRect(0, 0, shape.width, shape.height);
  if (ground !== "transparent") {
    context.fillStyle = groundColour[ground];
    context.fillRect(0, 0, shape.width, shape.height);
  }
  const at = logoPlacement(size, shape, crop);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, at.x, at.y, at.width, at.height);
}

export const LOGO_ACCEPT = ".png,.jpg,.jpeg,.svg,.webp";
const TYPES = ["image/png", "image/jpeg", "image/svg+xml", "image/webp"];

/** What is wrong with a chosen file, before anything is sent. */
export function logoFileProblem(file: {
  readonly type: string;
  readonly size: number;
  readonly name: string;
}): string | undefined {
  const byName = /\.(png|jpe?g|svg|webp)$/i.test(file.name);
  if (!TYPES.includes(file.type) && !byName)
    return "Use a PNG, JPG, SVG or WebP image for your logo.";
  if (file.size > brandLimits.logoMaxBytes)
    return "That file is too large. Use a logo under 4 MB.";
  if (file.type === "image/svg+xml" && file.size > brandLimits.svgMaxBytes)
    return "That SVG is too large. Use one under 500 KB.";
  if (file.size === 0) return "That file is empty.";
  return undefined;
}

/** "7 of 10 left this month". */
export function allowanceLine(allowance: {
  readonly left: number;
  readonly limit: number;
}): string {
  return `${allowance.left} of ${allowance.limit} left this month`;
}

/** The four slots as the screen names them. */
export const slotLabels = {
  "square-light": "Square, for light backgrounds",
  "square-dark": "Square, for dark backgrounds",
  "wide-light": "Horizontal, for light backgrounds",
  "wide-dark": "Horizontal, for dark backgrounds",
} as const;

/** Whether a crop still shows the logo exactly as it came (nothing to rasterise by hand). */
export const isUntouched = (crop: LogoCrop): boolean =>
  crop.zoom === 1 && crop.x === 0 && crop.y === 0;

/** A slot as the screen holds it before saving: what is saved, or a new logo placed. */
export type SlotDraftLike =
  | {
      readonly kind: "saved";
      readonly entry: ClubLogoEntry;
    }
  | {
      readonly kind: "new";
      /** The slot as it will look (a preview of the placed logo). */
      readonly url: string;
      readonly backing: LogoGround;
      readonly tone?: ClubLogoTone;
    };

/**
 * The logo set the previews resolve from while editing: exactly what would
 * be saved, so the screen and every real surface use one rule.
 */
export function draftLogoSet(
  drafts: Partial<Record<ClubLogoSlot, SlotDraftLike>>,
): ClubLogoSet {
  const set: { -readonly [K in ClubLogoSlot]?: ClubLogoEntry } = {};
  for (const slot of CLUB_LOGO_SLOTS) {
    const draft = drafts[slot];
    if (!draft) continue;
    set[slot] =
      draft.kind === "saved"
        ? draft.entry
        : {
            url: draft.url,
            backing: draft.backing,
            ...(draft.tone && draft.backing === "transparent"
              ? { tone: draft.tone }
              : {}),
          };
  }
  return set;
}

/** The ground to put behind a logo that cannot be seen on a slot's ground. */
export const rescueGround = (slotGround: "light" | "dark"): LogoGround =>
  slotGround === "light" ? "dark" : "light";
