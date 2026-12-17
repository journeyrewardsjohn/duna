"use client";

import {
  RATING_RING_GEOMETRY,
  RATING_RING_TIMING,
  ratingChipText,
  ratingRingArcPath,
  ratingRingLabel,
  ratingRingLayout,
  ratingRingModel,
  ratingRingMotion,
  ratingRingTitle,
  type RatingChip,
  type RatingRingRise,
} from "@duna/tideline-core";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { cx } from "../base/cx";
import { useReducedMotion } from "../interactions/kit-hooks";
import { ProBadgeShield } from "../identity/pro-badge";
import { PowderBurst } from "../outcome/powder-burst";

/** Named sizes: profile hero 260, card 120, inline 40 px. Or a number in px. */
export type RatingRingSize = "hero" | "card" | "inline" | number;

const NAMED_SIZES = { hero: 260, card: 120, inline: 40 } as const;

export interface RatingRingProps {
  /** The Duna Rating, or `null` while provisional. */
  value: number | null;
  /** Change since the previous rating (positive is up). */
  delta?: number | null;
  /** Accuracy band, 0 to 3 filled segments. */
  reliability: number;
  /** Matches still needed before the rating shows; > 0 is provisional. */
  matchesLeft?: number;
  /** Confirmed results behind the rating, said with the accuracy. */
  confirmedResults?: number;
  /** The next goal; defaults to the next whole level. */
  goal?: number;
  size?: RatingRingSize;
  /** What the number is. "Duna Rating" is always two words. */
  label?: string;
  locale?: string;
  /** Motion on first view. Default on; reduced motion shows the end state. */
  animate?: boolean;
  /**
   * Where the arc Rises from: the start of the level (default, a first
   * view) or the old value ("change": a result just counted).
   */
  rise?: RatingRingRise;
  /**
   * A whole level this person has not been shown yet, from the server's
   * level-up moment. The ring celebrates it once when it is on screen.
   */
  levelUp?: number | null;
  /** Hold the celebration (a full-screen moment is over the page). */
  paused?: boolean;
  /** The celebration started (or its still was shown): record it as seen. */
  onLevelUpShown?: () => void;
  /** The celebration finished. */
  onLevelUpDone?: () => void;
  /** The accuracy caption under the dial; default where there is room. */
  caption?: boolean;
  className?: string;
}

type Phase = "wait" | "fill" | "rally" | "cross" | "done";

function chipClass(chip: RatingChip): string {
  return `td-ring__chip td-ring__chip--${chip.kind}`;
}

/** The number counts up, once, ease-out; reduced motion shows the end. */
function useCount(
  from: number,
  to: number,
  run: boolean,
  duration: number,
): number {
  const [shown, setShown] = useState(from);
  useEffect(() => {
    if (!run) {
      setShown(from);
      return;
    }
    let frame = 0;
    let begun = 0;
    const step = (now: number) => {
      if (!begun) begun = now;
      const t = Math.min(1, (now - begun) / duration);
      const eased = 1 - (1 - t) ** 3;
      setShown(from + (to - from) * eased);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [from, to, run, duration]);
  return shown;
}

/**
 * The two-ring Duna Rating (brand book section 4, owner direction
 * 2026-12-08). The outer arc is progress through the current whole level
 * toward the next one (4.62 is 62% of the way to level 5; 8.0 is the top),
 * with the goal tick at the next level. The inner band is the rating's
 * accuracy in three segments. The chip says how far to go ("0.38 to level
 * 5"); from 6.0 the ring says Pro.
 *
 * Motion (Rise, Rally, Cross; nothing bounces): the arc Rises from the start
 * of the level, or from the old value after a match (`rise="change"`), and
 * the accuracy segments fill in sequence. A level this person has not seen
 * (`levelUp`) is celebrated once: the old level fills to complete, the ring
 * Rallies with a Golden hour powder burst, the number counts up, the chip
 * reads "Level N reached" ("You're a Pro" at 6), then the ring Crosses into
 * the new level with the arc from 0. Reduced motion jumps to the end state.
 *
 * The goal tick is a neutral line, not Solar (Solar is for live states).
 * The text alternative says everything the drawing does, from the first
 * frame (words first). A static render never shows 0.00.
 */
export function RatingRing({
  value,
  delta,
  reliability,
  matchesLeft,
  confirmedResults,
  goal,
  size = "card",
  label = "Duna Rating",
  locale = "en-US",
  animate = true,
  rise = "level",
  levelUp,
  paused = false,
  onLevelUpShown,
  onLevelUpDone,
  caption,
  className,
}: RatingRingProps) {
  const px = typeof size === "number" ? size : NAMED_SIZES[size];
  const model = ratingRingModel({
    value,
    delta,
    reliability,
    matchesLeft,
    confirmedResults,
    goal,
    levelUp,
    rise,
    locale,
  });
  const reduced = useReducedMotion();
  const motion = ratingRingMotion(model, { animate, reducedMotion: reduced });
  const layout = ratingRingLayout(px);
  const { track, band, tick, viewBox } = RATING_RING_GEOMETRY;
  const center = viewBox / 2;
  const arcStroke = layout.arcStroke ?? track.stroke;
  const circumference = 2 * Math.PI * track.radius;
  const text = ratingRingLabel(model, { label, locale });
  const celebration = model.celebration;
  const showCaption = caption ?? layout.showCaption;

  // The celebration's beats. "done" is the final state (and reduced motion's).
  const celebrating = motion.kind === "level-up";
  const [phase, setPhase] = useState<Phase>(celebrating ? "wait" : "done");
  const root = useRef<HTMLSpanElement>(null);
  const [inView, setInView] = useState(false);
  const shown = useRef(false);
  const callbacks = useRef({ onLevelUpShown, onLevelUpDone });
  callbacks.current = { onLevelUpShown, onLevelUpDone };

  // Reduced motion can arrive after the first render (hydration): the end state.
  useEffect(() => {
    if (!celebrating) setPhase("done");
  }, [celebrating]);

  // A still celebration is still shown: record it.
  useEffect(() => {
    if (!celebration || celebrating || shown.current) return;
    shown.current = true;
    callbacks.current.onLevelUpShown?.();
    callbacks.current.onLevelUpDone?.();
  }, [celebration, celebrating]);

  // It plays when it is on screen, never behind something else.
  useEffect(() => {
    if (!celebrating) return;
    const element = root.current;
    if (!element || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.intersectionRatio >= 0.6)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { threshold: [0, 0.6, 1] },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [celebrating]);

  const beats = motion.kind === "level-up" ? motion.beats : null;
  const go = celebrating && inView && !paused;
  useEffect(() => {
    if (!go || !beats || phase !== "wait") return;
    if (!shown.current) {
      shown.current = true;
      callbacks.current.onLevelUpShown?.();
    }
    setPhase("fill");
    const timers = [
      setTimeout(() => setPhase("rally"), beats.rally),
      setTimeout(() => setPhase("cross"), beats.cross),
      setTimeout(() => {
        setPhase("done");
        callbacks.current.onLevelUpDone?.();
      }, beats.end),
    ];
    return () => timers.forEach(clearTimeout);
    // The beats are fixed for a ring; phase only gates the first run.
  }, [go]);

  const counting = celebrating && phase !== "wait";
  const count = useCount(
    celebration?.countFrom ?? value ?? 0,
    value ?? 0,
    counting,
    RATING_RING_TIMING.count,
  );
  const numberFormat = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const number =
    celebrating && phase !== "done" && phase !== "cross"
      ? numberFormat.format(count)
      : (model.label.number ?? "—");

  // Before the Cross the arc is in the old level; after it, in the new one.
  const inOldLevel =
    celebrating && (phase === "wait" || phase === "fill" || phase === "rally");
  const arcFraction = inOldLevel
    ? phase === "wait"
      ? (celebration?.fillFrom ?? 0)
      : 1
    : model.progress.fraction;
  const arcFrom =
    motion.kind === "rise"
      ? motion.from
      : phase === "fill"
        ? (celebration?.fillFrom ?? 0)
        : phase === "cross"
          ? 0
          : arcFraction;
  const arcAnimating =
    motion.kind === "rise" || phase === "fill" || phase === "cross";
  const chip =
    celebrating && (phase === "wait" || phase === "fill")
      ? null
      : model.label.chip;
  const bandMoving = motion.kind === "rise";
  // The badge Rises in with the chip when this view makes the player a Pro.
  const badgeEntering = celebration?.pro === true && phase === "rally";
  const showBadge =
    model.pro && !(celebration?.pro && (phase === "wait" || phase === "fill"));
  const title = ratingRingTitle({ pro: showBadge }, label, layout);
  const badgeHeight =
    layout.band === "full" ? 22 : layout.band === "medium" ? 16 : 12;

  const style = {
    "--td-ring-size": `${px}px`,
    "--td-ring-from": `${circumference * (1 - arcFrom)}`,
    "--td-ring-c": `${circumference}`,
    "--td-ring-rise": `${phase === "fill" ? RATING_RING_TIMING.levelFill : RATING_RING_TIMING.rise}ms`,
    "--td-ring-chip-delay": `${motion.kind === "rise" ? RATING_RING_TIMING.chipDelay : 0}ms`,
  } as CSSProperties;

  const chipEntering =
    motion.kind === "rise" || (celebrating && phase === "rally");
  const chipNode = chip ? (
    <span
      className={cx(chipClass(chip), chipEntering && "td-ring__chip--enter")}
    >
      {ratingChipText(chip)}
    </span>
  ) : null;

  return (
    <span
      aria-label={text}
      className={cx(
        "td-ring",
        `td-ring--${layout.band}`,
        motion.kind !== "still" && "td-ring--animate",
        className,
      )}
      data-phase={celebration ? phase : undefined}
      data-state={model.state}
      ref={root}
      role="img"
      style={style}
      title={model.state === "provisional" ? undefined : model.accuracy.text}
    >
      <span aria-hidden="true" className="td-ring__stack">
        <span className="td-ring__dial">
          {celebration && phase !== "wait" && phase !== "fill" ? (
            <PowderBurst
              className="td-ring__powder"
              size={Math.round(px * 2.4)}
              still={!celebrating}
              tone="golden"
            />
          ) : null}
          <svg
            className="td-ring__svg"
            focusable="false"
            viewBox={`0 0 ${viewBox} ${viewBox}`}
          >
            <circle
              className={cx(
                "td-ring__track",
                model.dotted && "td-ring__track--dotted",
              )}
              cx={center}
              cy={center}
              r={track.radius}
              strokeWidth={arcStroke}
            />
            {phase === "cross" ? (
              // Cross: the completed level gives way to the new one.
              <circle
                className="td-ring__arc td-ring__arc--leaving"
                cx={center}
                cy={center}
                r={track.radius}
                strokeWidth={arcStroke}
              />
            ) : null}
            {arcFraction > 0 ? (
              <circle
                className={cx(
                  "td-ring__arc",
                  arcAnimating && "td-ring__arc--rise",
                )}
                cx={center}
                cy={center}
                key={phase === "cross" ? "new" : "old"}
                r={track.radius}
                strokeDasharray={circumference}
                strokeDashoffset={circumference * (1 - arcFraction)}
                strokeWidth={arcStroke}
                transform={`rotate(-90 ${center} ${center})`}
              />
            ) : null}
            {celebration && phase === "rally" ? (
              <circle
                className="td-ring__halo"
                cx={center}
                cy={center}
                r={track.radius}
                strokeWidth={arcStroke}
              />
            ) : null}
            {layout.showBand
              ? model.band.map((segment, index) => {
                  const d = ratingRingArcPath(
                    segment.startDeg,
                    segment.endDeg,
                    band.radius,
                  );
                  return (
                    <g key={index}>
                      <path
                        className="td-ring__band"
                        d={d}
                        strokeWidth={band.stroke}
                      />
                      {segment.filled ? (
                        <path
                          className={cx(
                            "td-ring__band td-ring__band--filled",
                            bandMoving && "td-ring__band--fill",
                          )}
                          d={d}
                          pathLength={1}
                          strokeWidth={band.stroke}
                          style={{ "--td-ring-i": index } as CSSProperties}
                        />
                      ) : null}
                    </g>
                  );
                })
              : null}
            {layout.showTick && model.goal !== null ? (
              <line
                className="td-ring__tick"
                strokeWidth={tick.stroke}
                x1={center}
                x2={center}
                y1={tick.y1}
                y2={tick.y2}
              />
            ) : null}
          </svg>
          {layout.showNumber ? (
            <span className="td-ring__inside">
              {/* One order at every size: badge, label, number, chip. */}
              {showBadge ? (
                <span
                  className={cx(
                    "td-ring__badge",
                    badgeEntering && "td-ring__badge--enter",
                  )}
                >
                  <ProBadgeShield height={badgeHeight} />
                </span>
              ) : null}
              {title ? <span className="td-ring__label">{title}</span> : null}
              <span
                className="td-ring__number"
                style={{ fontSize: `${(layout.numberScale ?? 0.25) * px}px` }}
              >
                {number}
              </span>
              {layout.showChip && !layout.chipBelow ? chipNode : null}
            </span>
          ) : null}
        </span>
        {layout.showNumber && layout.showChip && layout.chipBelow && chip ? (
          <span className="td-ring__below">{chipNode}</span>
        ) : null}
        {showCaption && model.state !== "provisional" ? (
          <span className="td-ring__caption">{model.accuracy.text}</span>
        ) : null}
      </span>
      {!layout.showNumber ? (
        <span aria-hidden="true" className="td-ring__beside">
          <span className="td-ring__beside-number">{number}</span>
          {chipNode}
        </span>
      ) : null}
    </span>
  );
}
