/**
 * The logo crop tool's arithmetic: where a logo sits in a shape for a given
 * size and position, and the shapes Duna needs. Pure, so the crop a person
 * sees is the crop that is saved.
 */
import { brandLimits } from "@duna/api/brand-limits";

export type LogoGround = "transparent" | "light" | "dark";

export const logoShapes = {
  square: {
    label: "Square mark",
    hint: "Your mark in the app, on cards and beside your name.",
    width: brandLimits.squareMaster,
    height: brandLimits.squareMaster,
  },
  wide: {
    label: "Wide wordmark",
    hint: "Your full logo where there is room, like the top of your club page.",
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
