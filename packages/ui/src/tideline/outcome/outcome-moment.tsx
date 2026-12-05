"use client";

import { type CSSProperties, useEffect, useRef } from "react";
import { cx } from "../base/cx";
import { useReducedMotion } from "../interactions/kit-hooks";
import { CrestMark } from "../motion/crest";
import type { PowderTone } from "./celebration-core";
import { PowderBurst } from "./powder-burst";
import { planSand, sandPoint } from "./sand";

/**
 * How an outcome ended, as the mark tells it:
 * - `cross`: done (a booking, a check-in). The mark builds.
 * - `rally`: won or made (a match, a medal, a team). The mark builds, one
 *   rally of rings leaves it and one throw of sand falls and fades.
 * - `step-back`: lost. The mark builds, then the outer crests step back.
 * - `fall-back`: failed. One crest reaches the line and falls back.
 */
export type OutcomeKind = "cross" | "rally" | "step-back" | "fall-back";

/** 48, 76 or 120 px tall. */
export type OutcomeSize = "sm" | "md" | "lg";

/** The moment's beats in ms from the start, for screens that follow it. */
export const OUTCOME_TIMING = {
  /** The line grows (Rise). */
  line: 0,
  /** The crests cross out of the line, inner first, 120 ms apart. */
  crests: [200, 320, 440] as const,
  /** The rally of rings and the throw of sand leave the mark. */
  rally: 620,
  /** Each ring after the first. */
  ringStagger: 120,
  ringDuration: 1300,
  /** When the mark itself is complete. */
  built: 760,
} as const;

const HEIGHT: Record<OutcomeSize, number> = { sm: 48, md: 76, lg: 120 };

/** Rings in one rally. */
const RINGS = 3;

/** Sand colours: Dune, Salt, Hardwood and white, read from the tokens. */
const SAND_TOKENS = [
  "--td-brand-dune",
  "--td-brand-salt",
  "--td-brand-hardwood",
  "--td-on-sf",
] as const;

export interface OutcomeMomentProps {
  kind: OutcomeKind;
  size?: OutcomeSize;
  /** Change it to play the moment again (a replay). */
  replayKey?: string | number;
  /** Whether a `rally` throws sand. Default true. */
  sand?: boolean;
  /**
   * A `rally` may also bloom a powder burst behind the mark, on the rally's
   * beat (`true` is Golden hour). Celebrations only: a win, a medal, a
   * team made, a membership. Default none.
   */
  powder?: boolean | PowderTone;
  /** Names the moment for assistive technology; without it the mark is decorative. */
  label?: string;
  className?: string;
}

/**
 * The Duna mark building to tell how something ended. It plays once when it
 * first renders (and again when `replayKey` changes); nothing loops and
 * nothing blocks input. The rings are drawn around the mark, never inside
 * it: each starts as a circle that holds the whole mark and only appears on
 * its turn (its resting state is invisible and its animation fills
 * forwards, never backwards), fades in over the first fifth of its run,
 * then grows and fades out. Under
 * reduced motion the finished mark fades in over 200 ms with no rings and no
 * sand. It knows nothing about what the outcome was about; the screen around
 * it says that in words.
 */
export function OutcomeMoment({
  kind,
  size = "md",
  replayKey,
  sand = true,
  powder = false,
  label,
  className,
}: OutcomeMomentProps) {
  const height = HEIGHT[size];
  return (
    <div
      aria-hidden={label ? undefined : true}
      aria-label={label}
      className={cx(
        "td-outcome",
        `td-outcome--${kind}`,
        `td-outcome--${size}`,
        className,
      )}
      data-kind={kind}
      key={replayKey}
      role={label ? "img" : undefined}
      style={{ "--td-outcome-h": `${height}px` } as CSSProperties}
    >
      {kind === "rally" && powder ? (
        <PowderBurst
          className="td-outcome__powder"
          delayMs={OUTCOME_TIMING.rally}
          size={Math.round(height * 5.5)}
          tone={powder === true ? "golden" : powder}
        />
      ) : null}
      {kind === "rally"
        ? Array.from({ length: RINGS }, (_, index) => (
            <span
              className="td-outcome__ring"
              key={index}
              style={
                {
                  "--td-outcome-ring-delay": `${OUTCOME_TIMING.rally + index * OUTCOME_TIMING.ringStagger}ms`,
                } as CSSProperties
              }
            />
          ))
        : null}
      <CrestMark
        className="td-outcome__mark"
        crestClassName="td-outcome__crest"
        lineClassName="td-outcome__line"
      />
      {kind === "rally" && sand ? <SandThrow height={height} /> : null}
    </div>
  );
}

/** The canvas the sand is drawn on: larger than the mark, below and around it. */
function SandThrow({ height }: { height: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    const element = canvas.current;
    if (reduced || !element) return;
    const context = element.getContext?.("2d");
    if (!context) return;
    const box = element.getBoundingClientRect();
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    element.width = Math.round(box.width * ratio);
    element.height = Math.round(box.height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);

    const styles = getComputedStyle(element);
    const palette = SAND_TOKENS.map(
      (token) => styles.getPropertyValue(token).trim() || "currentColor",
    );
    const scale = height / 76;
    const plan = planSand({ scale, colours: palette.length });
    // The grains leave the upper middle of the mark: the canvas is centred
    // on the mark horizontally and starts 1.5 mark heights above it.
    const originX = box.width / 2 + height * 0.1;
    const originY = height * 1.5 + height * 0.2;

    let frame = 0;
    let begun = 0;
    const draw = (now: number) => {
      if (!begun) begun = now;
      const elapsed = now - begun;
      context.clearRect(0, 0, box.width, box.height);
      for (const grain of plan.grains) {
        const point = sandPoint(grain, elapsed, scale);
        if (!point) continue;
        context.globalAlpha = point.alpha;
        context.fillStyle = palette[grain.colour] ?? palette[0]!;
        context.beginPath();
        context.arc(
          originX + point.x,
          originY + point.y,
          grain.radius,
          0,
          Math.PI * 2,
        );
        context.fill();
      }
      if (elapsed < plan.endsAtMs) frame = requestAnimationFrame(draw);
      else context.clearRect(0, 0, box.width, box.height);
    };
    const start = window.setTimeout(() => {
      frame = requestAnimationFrame(draw);
    }, OUTCOME_TIMING.rally);
    return () => {
      window.clearTimeout(start);
      cancelAnimationFrame(frame);
      context.clearRect(0, 0, box.width, box.height);
    };
  }, [height, reduced]);

  return <canvas className="td-outcome__sand" ref={canvas} />;
}
