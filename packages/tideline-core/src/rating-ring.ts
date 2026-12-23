/**
 * Rating ring geometry (brand book section 4), owner direction 2026-12-08:
 *
 * - The outer arc is progress through the current whole level, toward the
 *   next one: a 4.62 is 62% of the way from level 4 to level 5. At 8.0 the
 *   top of the scale is reached and the arc is full.
 * - The inner band is the rating's accuracy (the engine's confidence) in
 *   three segments.
 * - A level crossed upward (the previous value below N, the current at or
 *   above it) is celebrated in the ring, once per level per person.
 *
 * The returned values are the END state; `ratingRingMotion` says how a
 * renderer gets there (Rise, Rally, Cross) and what reduced motion shows.
 *
 * All angles are degrees clockwise from 12 o'clock.
 */

/** Geometry on the 220-unit square the brand book specifies. */
export const RATING_RING_GEOMETRY = {
  viewBox: 220,
  track: { radius: 96, stroke: 10 },
  band: { radius: 84, stroke: 3, segments: 3, gapUnits: 8 },
  tick: { y1: 2, y2: 20, stroke: 2.5 },
} as const;

/** The top of the scale: the arc is full and the chip says "Top level". */
export const RATING_TOP_LEVEL = 8;
/** Crossing 6 reads "You're a Pro" (`DUNA_RATING_PRO_THRESHOLD`). */
export const RATING_PRO_LEVEL = 6;

export type RatingRingState =
  "up" | "down" | "provisional" | "reached" | "steady" | "top" | "level-up";

/** Where the arc Rises from: the start of the level (first view) or the old value (a change just made). */
export type RatingRingRise = "level" | "change";

export interface RatingRingInput {
  /** The Duna Rating, or `null` while provisional / unknown. */
  readonly value: number | null;
  /** Change from the previous rating (positive is up). */
  readonly delta?: number | null;
  /** The rating to reach next; defaults to the next whole level above `value`. */
  readonly goal?: number;
  /** Accuracy band: 0 to 3 filled segments. */
  readonly reliability: number;
  /** Matches still needed before the rating is shown; > 0 means provisional. */
  readonly matchesLeft?: number;
  /** Confirmed results behind the rating, for the accuracy words. */
  readonly confirmedResults?: number;
  /**
   * A whole level this person has not been shown yet (from the level-up
   * moment the server keeps, never local state alone). Celebrated when the
   * rating is at or above it.
   */
  readonly levelUp?: number | null;
  /** Default "level": the arc Rises from the start of the level. */
  readonly rise?: RatingRingRise;
  readonly locale: string;
}

export interface ArcSpec {
  readonly startDeg: number;
  readonly endDeg: number;
  /** endDeg - startDeg. */
  readonly sweepDeg: number;
  /** 0 to 1 of the full circle. */
  readonly fraction: number;
}

export interface BandSegment extends ArcSpec {
  readonly filled: boolean;
}

/** A level reached, celebrated in the ring. */
export interface RatingLevelCelebration {
  readonly level: number;
  /** 6: "You're a Pro". */
  readonly pro: boolean;
  /** Where the old level's arc starts filling, 0 to 1. */
  readonly fillFrom: number;
  /** The number counts up from here to the rating. */
  readonly countFrom: number;
}

export interface RatingRingModel {
  readonly state: RatingRingState;
  /** The progress arc on the track ring. */
  readonly progress: ArcSpec;
  /** Where the arc Rises from: the start of the level, or the old value. */
  readonly progressFrom: ArcSpec;
  /** Progress through the current level toward the goal, 0 to 1. */
  readonly progressFraction: number;
  /** The level the rating is in (4 for 4.62); null while provisional. */
  readonly level: number | null;
  readonly goal: number | null;
  /** At or above level 6. */
  readonly pro: boolean;
  /** Dotted at 45% opacity while provisional. */
  readonly dotted: boolean;
  readonly opacity: number;
  readonly band: ReadonlyArray<BandSegment>;
  /** The change since the previous rating, said in the text alternative. */
  readonly change: RatingChange | null;
  /** The level just reached, when this view celebrates it. */
  readonly celebration: RatingLevelCelebration | null;
  readonly accuracy: RatingAccuracy;
  readonly label: {
    /** "3.42", or `null` (render an em dash). */
    readonly number: string | null;
    readonly chip: RatingChip | null;
  };
}

export interface RatingChange {
  readonly direction: "up" | "down";
  /** "+0.08" / "−0.04". */
  readonly text: string;
  /** "0.08". */
  readonly amount: string;
}

export type RatingChip =
  | {
      readonly kind: "to-level";
      /** "0.38". */
      readonly amount: string;
      /** The next level, 5. */
      readonly level: number;
    }
  | { readonly kind: "top" }
  | { readonly kind: "level-up"; readonly level: number; readonly pro: boolean }
  | { readonly kind: "reached"; readonly goalText: string }
  | { readonly kind: "matches-left"; readonly count: number };

/** The chip's words, the same on web and native. */
export function ratingChipText(chip: RatingChip): string {
  switch (chip.kind) {
    case "to-level":
      return `${chip.amount} to level ${chip.level}`;
    case "top":
      return "Top level";
    case "level-up":
      return chip.pro ? "You're a Pro" : `Level ${chip.level} reached`;
    case "reached":
      return `Reached ${chip.goalText}`;
    case "matches-left":
      return `${chip.count} more ${chip.count === 1 ? "match" : "matches"}`;
  }
}

/** What the inner band means, in words: "Accuracy: settling, 12 confirmed results". */
export interface RatingAccuracy {
  /** "early" (one segment), "settling" (two), "settled" (three). */
  readonly word: "early" | "settling" | "settled";
  readonly filled: number;
  /** "Accuracy: settling, 12 confirmed results" or "Accuracy: settling". */
  readonly text: string;
}

export function ratingAccuracy(
  reliability: number,
  confirmedResults?: number,
): RatingAccuracy {
  const filled = clamp(
    Math.round(reliability),
    0,
    RATING_RING_GEOMETRY.band.segments,
  );
  const word = filled >= 3 ? "settled" : filled === 2 ? "settling" : "early";
  const count =
    confirmedResults === undefined
      ? ""
      : `, ${confirmedResults} confirmed ${confirmedResults === 1 ? "result" : "results"}`;
  return { word, filled, text: `Accuracy: ${word}${count}` };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Float noise such as 4.999999 is 5. */
const tidy = (value: number) => Math.round(value * 1e6) / 1e6;

function arc(fraction: number): ArcSpec {
  const f = clamp(fraction, 0, 1);
  return { startDeg: 0, endDeg: f * 360, sweepDeg: f * 360, fraction: f };
}

/** Progress through the whole level that ends at `goal`. */
function progressTo(value: number, goal: number): number {
  const start = goal - 1;
  return clamp(Math.round((value - start) * 1e4) / 1e4, 0, 1);
}

/** The whole level a rating is in: 4.62 is level 4, 5.00 is level 5, 8 is the top. */
export function ratingLevel(value: number): number {
  return clamp(Math.floor(tidy(value)), 1, RATING_TOP_LEVEL);
}

/** The next whole level above a rating: 4.62 gives 5, 5.00 gives 6; 8 at the top. */
export function nextRatingLevel(value: number): number {
  return Math.min(RATING_TOP_LEVEL, Math.floor(tidy(value)) + 1);
}

/**
 * The highest whole level crossed upward from `previous` to `value`: the
 * previous value below N and the current at or above it. Null for none, a
 * drop, or a level below 2 (there is nothing to reach under 1).
 */
export function ratingLevelCrossed(
  previous: number | null | undefined,
  value: number | null | undefined,
): number | null {
  if (
    previous === null ||
    previous === undefined ||
    value === null ||
    value === undefined
  )
    return null;
  const before = tidy(previous);
  const after = tidy(Math.min(value, RATING_TOP_LEVEL));
  if (!(after > before)) return null;
  const level = Math.floor(after);
  return level > before && level >= 2 ? level : null;
}

/** The three band segments, each 120 degrees less a gap of 8 units on r 84. */
export function reliabilityBand(filledCount: number): BandSegment[] {
  const { radius, segments, gapUnits } = RATING_RING_GEOMETRY.band;
  const filledSegments = clamp(Math.round(filledCount), 0, segments);
  const gapDeg = (gapUnits / radius) * (180 / Math.PI);
  const slot = 360 / segments;
  return Array.from({ length: segments }, (_, index) => {
    // Centre the gap on the 12 o'clock boundary between segments.
    const startDeg = index * slot + gapDeg / 2;
    const endDeg = (index + 1) * slot - gapDeg / 2;
    return {
      startDeg,
      endDeg,
      sweepDeg: endDeg - startDeg,
      fraction: (endDeg - startDeg) / 360,
      filled: index < filledSegments,
    };
  });
}

export function ratingRingModel(input: RatingRingInput): RatingRingModel {
  const provisional = (input.matchesLeft ?? 0) > 0 || input.value === null;
  const number = new Intl.NumberFormat(input.locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  if (provisional || input.value === null) {
    return {
      state: "provisional",
      progress: arc(0),
      progressFrom: arc(0),
      progressFraction: 0,
      level: null,
      goal: null,
      pro: false,
      dotted: true,
      opacity: 0.45,
      band: reliabilityBand(1),
      change: null,
      celebration: null,
      accuracy: ratingAccuracy(1, input.confirmedResults),
      label: {
        number: null,
        chip:
          input.matchesLeft && input.matchesLeft > 0
            ? { kind: "matches-left", count: input.matchesLeft }
            : null,
      },
    };
  }

  const value = clamp(input.value, 0, RATING_TOP_LEVEL);
  const top = tidy(value) >= RATING_TOP_LEVEL;
  const goal = input.goal ?? nextRatingLevel(value);
  const delta = input.delta ?? 0;
  const progressFraction = top ? 1 : progressTo(value, goal);
  const reached = top || tidy(value) >= tidy(goal);
  const previous = value - delta;
  const pro = tidy(value) >= RATING_PRO_LEVEL;

  const change: RatingChange | null =
    delta === 0
      ? null
      : {
          direction: delta > 0 ? "up" : "down",
          text: `${delta > 0 ? "+" : "−"}${number.format(Math.abs(delta))}`,
          amount: number.format(Math.abs(delta)),
        };

  // A level this person has not been shown yet, and the rating is there.
  const levelUp =
    input.levelUp !== null &&
    input.levelUp !== undefined &&
    Number.isInteger(input.levelUp) &&
    input.levelUp >= 2 &&
    input.levelUp <= RATING_TOP_LEVEL &&
    tidy(value) >= input.levelUp
      ? input.levelUp
      : null;
  const celebration: RatingLevelCelebration | null =
    levelUp === null
      ? null
      : {
          level: levelUp,
          pro: levelUp === RATING_PRO_LEVEL,
          fillFrom:
            previous < levelUp && previous >= levelUp - 1
              ? progressTo(previous, levelUp)
              : 0,
          countFrom: previous < levelUp && delta > 0 ? previous : levelUp,
        };

  // A change just made Rises from the old value, unless it crossed a level
  // (the old arc began a ring ago): then, like a first view, from the start.
  const sameLevel = !(previous < goal - 1) && !(previous > goal);
  const progressFrom = arc(
    input.rise === "change" && delta !== 0 && sameLevel
      ? progressTo(previous, goal)
      : 0,
  );

  let state: RatingRingState = "steady";
  let chip: RatingChip | null;
  if (celebration) {
    state = "level-up";
    chip = { kind: "level-up", level: celebration.level, pro: celebration.pro };
  } else if (top) {
    state = "top";
    chip = { kind: "top" };
  } else if (reached) {
    state = "reached";
    chip = { kind: "reached", goalText: number.format(goal) };
  } else {
    if (delta !== 0) state = delta > 0 ? "up" : "down";
    chip = {
      kind: "to-level",
      amount: number.format(Math.max(0, goal - value)),
      level: goal,
    };
  }

  return {
    state,
    progress: arc(progressFraction),
    progressFrom,
    progressFraction,
    level: ratingLevel(value),
    goal,
    pro,
    dotted: false,
    opacity: 1,
    band: reliabilityBand(input.reliability),
    change,
    celebration,
    accuracy: ratingAccuracy(input.reliability, input.confirmedResults),
    label: { number: number.format(value), chip },
  };
}

/** The ring's motion timeline, ms. Tideline's verbs only: Rise, Rally, Cross. */
export const RATING_RING_TIMING = {
  /** The arc Rises to its value. */
  rise: 900,
  /** The accuracy segments fill one after another. */
  bandDelay: 240,
  bandStep: 260,
  bandDraw: 360,
  /** The chip lands once the arc is in. */
  chipDelay: 1020,
  /** Level-up: the old level fills to complete. */
  levelFill: 800,
  /** Then the Rally: the halo, the powder and the chip. */
  rally: 600,
  /** The number counts up across the fill and the Rally. */
  count: 1400,
  /** The ring Crosses into the new level this long after the Rally. */
  hold: 1500,
  cross: 320,
} as const;

export type RatingRingMotion =
  /** Draw the final state at once (reduced motion, or motion off). */
  | { readonly kind: "still" }
  /** The arc Rises from `from`; the band fills in sequence. */
  | { readonly kind: "rise"; readonly from: number }
  /** Fill the old level, Rally with powder, count up, Cross into the new level. */
  | {
      readonly kind: "level-up";
      readonly celebration: RatingLevelCelebration;
      /** When each beat starts, ms from the start. */
      readonly beats: {
        readonly rally: number;
        readonly cross: number;
        readonly settle: number;
        readonly end: number;
      };
    };

/**
 * How a ring gets to its model. Reduced motion jumps straight to the final
 * state (a celebration's still: the new level, its chip, the powder at rest).
 */
export function ratingRingMotion(
  model: Pick<RatingRingModel, "progressFrom" | "celebration" | "state">,
  options: { readonly animate: boolean; readonly reducedMotion: boolean },
): RatingRingMotion {
  if (!options.animate || options.reducedMotion) return { kind: "still" };
  if (model.celebration) {
    const t = RATING_RING_TIMING;
    const rally = t.levelFill;
    const cross = rally + t.hold;
    const settle = cross + t.cross;
    return {
      kind: "level-up",
      celebration: model.celebration,
      beats: { rally, cross, settle, end: settle + t.rise },
    };
  }
  if (model.state === "provisional") return { kind: "still" };
  return { kind: "rise", from: model.progressFrom.fraction };
}

export type RatingRingSizeBand = "full" | "medium" | "compact" | "arc-only";

export interface RatingRingLayout {
  readonly band: RatingRingSizeBand;
  readonly showLabel: boolean;
  readonly showNumber: boolean;
  readonly showChip: boolean;
  /**
   * The chip sits under the dial rather than inside it: below 180 the words
   * ("0.38 to level 5") are wider than the inside of the band.
   */
  readonly chipBelow: boolean;
  /** The accuracy caption under the dial, where there is room (180 and up). */
  readonly showCaption: boolean;
  readonly showBand: boolean;
  readonly showTick: boolean;
  /** Number size as a fraction of the ring size; `null` when not shown inside. */
  readonly numberScale: number | null;
  /** Arc stroke override in units of the 220 box; `null` keeps the default. */
  readonly arcStroke: number | null;
}

/** What shows at each size: >= 240, 120-239, 60-119, < 60 (brand book). */
export function ratingRingLayout(size: number): RatingRingLayout {
  if (size >= 240) {
    return {
      band: "full",
      showLabel: true,
      showNumber: true,
      showChip: true,
      chipBelow: false,
      showCaption: true,
      showBand: true,
      showTick: true,
      numberScale: 0.235,
      arcStroke: null,
    };
  }
  if (size >= 120) {
    return {
      band: "medium",
      showLabel: false,
      showNumber: true,
      showChip: true,
      chipBelow: size < 180,
      showCaption: size >= 180,
      showBand: true,
      showTick: true,
      numberScale: 0.25,
      arcStroke: null,
    };
  }
  if (size >= 60) {
    return {
      band: "compact",
      showLabel: false,
      showNumber: true,
      showChip: false,
      chipBelow: false,
      showCaption: false,
      showBand: false,
      showTick: false,
      numberScale: 0.3,
      arcStroke: 14,
    };
  }
  return {
    band: "arc-only",
    showLabel: false,
    showNumber: false,
    showChip: false,
    chipBelow: false,
    showCaption: false,
    showBand: false,
    showTick: false,
    numberScale: null,
    arcStroke: 14,
  };
}

/** The words above the number: "Duna Rating", with "Pro" from level 6. */
export function ratingRingTitle(
  model: Pick<RatingRingModel, "pro">,
  label: string,
  layout: Pick<RatingRingLayout, "showLabel">,
): string | null {
  if (layout.showLabel) return model.pro ? `${label} · Pro` : label;
  return model.pro ? "Pro" : null;
}

/** A point on a circle, `deg` clockwise from 12 o'clock, in the 220-unit box. */
function pointAt(deg: number, radius: number, center: number): string {
  const rad = (deg * Math.PI) / 180;
  const x = center + radius * Math.sin(rad);
  const y = center - radius * Math.cos(rad);
  return `${Math.round(x * 100) / 100} ${Math.round(y * 100) / 100}`;
}

/**
 * The SVG path for an arc of the ring, clockwise from `startDeg` to
 * `endDeg` (degrees from 12 o'clock) on a circle of `radius` centred in the
 * 220-unit box. An empty arc gives an empty string; a full turn is drawn as
 * two half arcs so it closes. Web and native draw the same path.
 */
export function ratingRingArcPath(
  startDeg: number,
  endDeg: number,
  radius: number,
  center: number = RATING_RING_GEOMETRY.viewBox / 2,
): string {
  const sweep = clamp(endDeg - startDeg, 0, 360);
  if (sweep <= 0) return "";
  if (sweep >= 360) {
    const mid = startDeg + 180;
    return `M ${pointAt(startDeg, radius, center)} A ${radius} ${radius} 0 1 1 ${pointAt(mid, radius, center)} A ${radius} ${radius} 0 1 1 ${pointAt(startDeg, radius, center)}`;
  }
  const large = sweep > 180 ? 1 : 0;
  return `M ${pointAt(startDeg, radius, center)} A ${radius} ${radius} 0 ${large} 1 ${pointAt(startDeg + sweep, radius, center)}`;
}

export interface RatingRingLabelOptions {
  /** What the number is; "Duna Rating" (always two words). */
  readonly label?: string;
  readonly locale: string;
}

/**
 * The ring's text alternative: everything the drawing says, in words, so
 * neither ring carries meaning alone (the Dune band is 1.5:1 on Salt).
 * "Duna Rating 4.62, up 0.08. Level 4, 62% of the way to level 5: 0.38 to
 * go. Accuracy: settling (2 of 3), 12 confirmed results."
 */
export function ratingRingLabel(
  model: RatingRingModel,
  options: RatingRingLabelOptions,
): string {
  const label = options.label ?? "Duna Rating";
  const filled = model.band.filter((s) => s.filled).length;
  const [accuracyHead, ...count] = model.accuracy.text.split(", ");
  const accuracy = `${accuracyHead} (${filled} of ${model.band.length})${count.length ? `, ${count.join(", ")}` : ""}.`;
  if (model.state === "provisional") {
    const chip = model.label.chip;
    const left =
      chip?.kind === "matches-left"
        ? ` ${chip.count} more ${chip.count === 1 ? "match" : "matches"} to a rating.`
        : "";
    return `${label} provisional.${left} ${accuracy}`;
  }
  const change = model.change
    ? `, ${model.change.direction} ${model.change.amount}`
    : "";
  const chip = model.label.chip;
  let where = "";
  if (chip?.kind === "level-up") {
    where = chip.pro
      ? ` You're a Pro: level ${chip.level} reached.`
      : ` Level ${chip.level} reached.`;
  } else if (chip?.kind === "top") {
    where = " Top level: the top of the scale.";
  } else if (chip?.kind === "reached") {
    where = ` Reached ${chip.goalText}.`;
  } else if (chip?.kind === "to-level" && model.level !== null) {
    const percent = new Intl.NumberFormat(options.locale, {
      style: "percent",
      maximumFractionDigits: 0,
    }).format(model.progressFraction);
    where = ` ${model.pro ? "Pro, level" : "Level"} ${model.level}, ${percent} of the way to level ${chip.level}: ${chip.amount} to go.`;
  }
  return `${label} ${model.label.number}${change}.${where} ${accuracy}`;
}
