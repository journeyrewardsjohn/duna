"use client";

import { type CSSProperties, useEffect, useRef } from "react";
import { cx } from "../base/cx";
import { useReducedMotion } from "../interactions/kit-hooks";
import {
  planPowder,
  POWDER_TIMING,
  POWDER_TONES,
  type PowderPlan,
  type PowderTone,
  puffAt,
  puffAtProgress,
  speckAt,
} from "./celebration-core";

/** The size the burst is planned at: a cloud about 440 px across at scale 1. */
const PLANNED = 440;

export interface PowderBurstProps {
  /** Which gradient the powder is thrown in. Default Golden hour. */
  tone?: PowderTone;
  /**
   * CSS colours that replace the tone (a club's own colours on its
   * membership moment). Solar is refused: it is for live only.
   */
  colours?: readonly string[];
  /** The square the cloud fills, px. Default 440. */
  size?: number;
  /** Wait this long before the burst (to land on a beat), ms. */
  delayMs?: number;
  /** Change it to throw again. */
  replayKey?: string | number;
  /** The same seed draws the same cloud. */
  seed?: number;
  /** Draw the reduced-motion still even when motion is allowed (galleries). */
  still?: boolean;
  className?: string;
  style?: CSSProperties;
}

/**
 * A celebration: a coloured powder cloud, like the colour dust thrown at the
 * end of a colour run, in Duna's gradients. Soft puffs bloom out of the
 * centre, drift, lift a little and dissipate; fine dust specks fly with
 * them and settle. Once, never looped, never blocking: it is decorative
 * (`aria-hidden`), sits behind or around what it celebrates, and the words
 * are readable from the first frame. Under reduced motion it draws one still
 * frame of the cloud at its fullest, softened, and nothing moves.
 *
 * It waits until it is on screen before it throws. Place it inside a
 * positioned parent; it centres itself on that parent.
 */
export function PowderBurst({
  tone = "golden",
  colours,
  size = PLANNED,
  delayMs = 0,
  replayKey,
  seed = 11,
  still = false,
  className,
  style,
}: PowderBurstProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const quiet = still || reduced;
  const colourKey = (colours ?? []).join(",");

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const context = element.getContext?.("2d");
    if (!context) return;
    const box = element.getBoundingClientRect();
    // Soft puffs need no more than about 2000 px of canvas: a cloud that
    // covers a large screen is drawn at a lower density, not a larger bitmap.
    const ratio = Math.min(
      2,
      window.devicePixelRatio || 1,
      Math.max(0.5, 2048 / Math.max(1, box.width)),
    );
    element.width = Math.round(box.width * ratio);
    element.height = Math.round(box.height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);

    const palette = powderPalette(element, tone, colourKey);
    const scale = box.width / PLANNED;
    const plan = planPowder({ scale, tones: palette.length, seed });
    const cx0 = box.width / 2;
    const cy0 = box.height / 2;

    if (quiet) {
      drawStill(context, plan, palette, cx0, cy0);
      return () => context.clearRect(0, 0, box.width, box.height);
    }

    let frame = 0;
    let begun = 0;
    const draw = (now: number) => {
      if (!begun) begun = now;
      const elapsed = now - begun;
      context.clearRect(0, 0, box.width, box.height);
      for (const puff of plan.puffs) {
        const point = puffAt(puff, elapsed);
        if (point)
          drawPuff(
            context,
            cx0 + point.x,
            cy0 + point.y,
            point.radius,
            palette[puff.tone]!,
            point.alpha,
          );
      }
      for (const speck of plan.specks) {
        const point = speckAt(speck, elapsed, scale);
        if (!point) continue;
        context.globalAlpha = point.alpha;
        context.fillStyle = palette[speck.tone]!;
        context.beginPath();
        context.arc(cx0 + point.x, cy0 + point.y, point.radius, 0, Math.PI * 2);
        context.fill();
      }
      context.globalAlpha = 1;
      if (elapsed < plan.endsAtMs) frame = requestAnimationFrame(draw);
      else context.clearRect(0, 0, box.width, box.height);
    };
    // A celebration nobody sees is not thrown: the burst waits until the
    // canvas is on screen (and then for its beat), so a moment below the
    // fold, or many on one page, costs nothing until it is in view.
    let start: ReturnType<typeof setTimeout> | undefined;
    const throwIt = () => {
      start = setTimeout(() => {
        frame = requestAnimationFrame(draw);
      }, delayMs);
    };
    let watch: IntersectionObserver | undefined;
    if (typeof IntersectionObserver === "function") {
      watch = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        watch?.disconnect();
        throwIt();
      });
      watch.observe(element);
    } else {
      throwIt();
    }
    return () => {
      watch?.disconnect();
      if (start !== undefined) clearTimeout(start);
      cancelAnimationFrame(frame);
      context.clearRect(0, 0, box.width, box.height);
    };
  }, [tone, colourKey, delayMs, quiet, replayKey, seed]);

  return (
    <canvas
      aria-hidden
      className={cx("td-powder", quiet && "td-powder--still", className)}
      data-tone={colours ? "custom" : tone}
      key={replayKey}
      ref={canvas}
      style={{ ...style, "--td-powder-size": `${size}px` } as CSSProperties}
    />
  );
}

/** The tone's colours read from the tokens, or the caller's, never Solar. */
function powderPalette(
  element: HTMLElement,
  tone: PowderTone,
  colourKey: string,
): string[] {
  const custom = colourKey
    .split(",")
    .map((colour) => colour.trim())
    .filter((colour) => colour && !/f2542d|solar|--td-live/i.test(colour));
  if (custom.length > 0) return custom;
  const styles = getComputedStyle(element);
  return POWDER_TONES[tone].map(
    (token) => styles.getPropertyValue(`--td-${token}`).trim() || "#d9c3a0",
  );
}

/** One soft puff: a radial gradient from its colour to clear. */
function drawPuff(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  colour: string,
  alpha: number,
) {
  const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, colour);
  gradient.addColorStop(0.22, colour);
  // Fade to the same colour at zero alpha, so the edge never greys.
  gradient.addColorStop(1, clearOf(colour));
  context.globalAlpha = alpha;
  context.fillStyle = gradient;
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fill();
  context.globalAlpha = 1;
}

/** `#rrggbb` (or `#rgb`) at zero alpha; other colours fade to clear white. */
export function clearOf(colour: string): string {
  const hex = colour.trim().replace(/^#/, "");
  const full =
    hex.length === 3
      ? hex
          .split("")
          .map((digit) => digit + digit)
          .join("")
      : hex.slice(0, 6);
  if (!/^[0-9a-f]{6}$/i.test(full)) return "rgba(255,255,255,0)";
  const [r, g, b] = [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16));
  return `rgba(${r},${g},${b},0)`;
}

/** The reduced-motion frame: every puff at its fullest, softened; no dust. */
function drawStill(
  context: CanvasRenderingContext2D,
  plan: PowderPlan,
  palette: readonly string[],
  x: number,
  y: number,
) {
  for (const puff of plan.puffs) {
    const point = puffAtProgress(puff, POWDER_TIMING.stillAt);
    drawPuff(
      context,
      x + point.x,
      y + point.y,
      point.radius,
      palette[puff.tone]!,
      point.alpha * 0.7,
    );
  }
}
