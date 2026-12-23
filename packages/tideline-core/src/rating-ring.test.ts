import { describe, expect, it } from "vitest";
import {
  nextRatingLevel,
  RATING_RING_GEOMETRY,
  ratingChipText,
  ratingLevelCrossed,
  ratingRingLabel,
  ratingRingLayout,
  ratingRingModel,
  ratingRingMotion,
  ratingRingTitle,
  reliabilityBand,
} from "./rating-ring";

const base = { locale: "en-US", reliability: 3 };

describe("the goal is the next whole level", () => {
  it("rounds up to the next whole number; a whole number starts its level", () => {
    expect(nextRatingLevel(4.62)).toBe(5);
    expect(nextRatingLevel(5)).toBe(6);
    expect(nextRatingLevel(4.9999999)).toBe(6);
    expect(nextRatingLevel(8)).toBe(8);
  });

  it("4.62 is 62% of the way from level 4 to level 5", () => {
    const m = ratingRingModel({ ...base, value: 4.62, delta: 0.08 });
    expect(m.goal).toBe(5);
    expect(m.level).toBe(4);
    expect(m.progressFraction).toBeCloseTo(0.62, 4);
    expect(m.progress.sweepDeg).toBeCloseTo(223.2, 1);
    expect(m.state).toBe("up");
    expect(m.label.number).toBe("4.62");
    expect(ratingChipText(m.label.chip!)).toBe("0.38 to level 5");
    expect(m.pro).toBe(false);
  });

  it("from 6.0 the ring says Pro and the chip counts to the next level", () => {
    const m = ratingRingModel({ ...base, value: 6.2 });
    expect(m.pro).toBe(true);
    expect(ratingChipText(m.label.chip!)).toBe("0.80 to level 7");
    expect(ratingRingTitle(m, "Duna Rating", { showLabel: true })).toBe(
      "Duna Rating · Pro",
    );
    expect(ratingRingTitle(m, "Duna Rating", { showLabel: false })).toBe("Pro");
  });

  it("8.0 is the top of the scale: a full arc and Top level", () => {
    const m = ratingRingModel({ ...base, value: 8 });
    expect(m.state).toBe("top");
    expect(m.progress.fraction).toBe(1);
    expect(ratingChipText(m.label.chip!)).toBe("Top level");
    expect(m.goal).toBe(8);
  });

  it("an explicit goal still reaches", () => {
    const m = ratingRingModel({ ...base, value: 3.5, goal: 3.5 });
    expect(m.state).toBe("reached");
    expect(ratingChipText(m.label.chip!)).toBe("Reached 3.50");
  });

  it("says what both rings mean", () => {
    const m = ratingRingModel({
      ...base,
      reliability: 2,
      value: 4.62,
      delta: 0.08,
      confirmedResults: 12,
    });
    expect(ratingRingLabel(m, { locale: "en-US" })).toBe(
      "Duna Rating 4.62, up 0.08. Level 4, 62% of the way to level 5: 0.38 to go. Accuracy: settling (2 of 3), 12 confirmed results.",
    );
    expect(m.accuracy.text).toBe("Accuracy: settling, 12 confirmed results");
  });
});

describe("level crossing", () => {
  it("is the previous value below N and the current at or above it", () => {
    expect(ratingLevelCrossed(4.94, 5.03)).toBe(5);
    expect(ratingLevelCrossed(4.94, 5)).toBe(5);
    expect(ratingLevelCrossed(5, 5.2)).toBeNull();
    expect(ratingLevelCrossed(5.03, 4.94)).toBeNull();
    expect(ratingLevelCrossed(3.9, 5.1)).toBe(5);
    expect(ratingLevelCrossed(null, 5.1)).toBeNull();
  });

  it("celebrates only a level the server says is unseen, once the rating is there", () => {
    const crossed = ratingRingModel({
      ...base,
      value: 5.03,
      delta: 0.09,
      levelUp: 5,
    });
    expect(crossed.state).toBe("level-up");
    expect(crossed.celebration).toEqual({
      level: 5,
      pro: false,
      fillFrom: expect.closeTo(0.94, 4),
      countFrom: expect.closeTo(4.94, 4),
    });
    expect(ratingChipText(crossed.label.chip!)).toBe("Level 5 reached");
    // After the Cross the arc starts from 0 of the next level.
    expect(crossed.progressFraction).toBeCloseTo(0.03, 4);
    // Seen already (no unseen level from the server): no celebration.
    const seen = ratingRingModel({ ...base, value: 5.03, delta: 0.09 });
    expect(seen.celebration).toBeNull();
    // Dropped back below it since: nothing to celebrate.
    const below = ratingRingModel({ ...base, value: 4.97, levelUp: 5 });
    expect(below.celebration).toBeNull();
    const pro = ratingRingModel({ ...base, value: 6.01, levelUp: 6 });
    expect(ratingChipText(pro.label.chip!)).toBe("You're a Pro");
  });
});

describe("motion", () => {
  const crossed = ratingRingModel({
    ...base,
    value: 5.03,
    delta: 0.09,
    levelUp: 5,
  });

  it("reduced motion jumps straight to the final state", () => {
    expect(
      ratingRingMotion(crossed, { animate: true, reducedMotion: true }),
    ).toEqual({ kind: "still" });
    expect(
      ratingRingMotion(ratingRingModel({ ...base, value: 4.62 }), {
        animate: true,
        reducedMotion: true,
      }),
    ).toEqual({ kind: "still" });
  });

  it("first view Rises from the start of the level; a change from the old value", () => {
    const first = ratingRingModel({ ...base, value: 4.62, delta: 0.08 });
    expect(
      ratingRingMotion(first, { animate: true, reducedMotion: false }),
    ).toEqual({ kind: "rise", from: 0 });
    const change = ratingRingModel({
      ...base,
      value: 4.62,
      delta: 0.08,
      rise: "change",
    });
    const motion = ratingRingMotion(change, {
      animate: true,
      reducedMotion: false,
    });
    expect(motion.kind === "rise" && motion.from).toBeCloseTo(0.54, 4);
  });

  it("a level-up fills, Rallies, then Crosses into the new level", () => {
    const motion = ratingRingMotion(crossed, {
      animate: true,
      reducedMotion: false,
    });
    expect(motion.kind).toBe("level-up");
    if (motion.kind !== "level-up") return;
    expect(motion.beats.rally).toBeLessThan(motion.beats.cross);
    expect(motion.beats.cross).toBeLessThan(motion.beats.settle);
  });
});

describe("reliabilityBand", () => {
  it("makes three segments with an 8-unit gap on r 84", () => {
    const band = reliabilityBand(2);
    expect(band).toHaveLength(3);
    expect(band.map((s) => s.filled)).toEqual([true, true, false]);
    const gapDeg = (8 / 84) * (180 / Math.PI);
    expect(band[0]?.sweepDeg).toBeCloseTo(120 - gapDeg, 6);
    expect(RATING_RING_GEOMETRY.band.radius).toBe(84);
  });
});

describe("ratingRingModel", () => {
  it("provisional: em dash, dotted, 45%, one segment, matches left", () => {
    const m = ratingRingModel({ ...base, value: 3.4, matchesLeft: 3 });
    expect(m.state).toBe("provisional");
    expect(m.label.number).toBeNull();
    expect(m.label.chip).toEqual({ kind: "matches-left", count: 3 });
    expect(m.dotted).toBe(true);
    expect(m.opacity).toBe(0.45);
    expect(m.goal).toBeNull();
  });

  it("formats numbers for the locale", () => {
    const m = ratingRingModel({ ...base, locale: "de-DE", value: 3.42 });
    expect(m.label.number).toBe("3,42");
  });
});

describe("ratingRingLayout", () => {
  it("follows the four size bands", () => {
    expect(ratingRingLayout(240).band).toBe("full");
    expect(ratingRingLayout(240).showLabel).toBe(true);
    expect(ratingRingLayout(239).band).toBe("medium");
    expect(ratingRingLayout(120).numberScale).toBe(0.25);
    expect(ratingRingLayout(119).band).toBe("compact");
    expect(ratingRingLayout(60)).toMatchObject({
      showChip: false,
      arcStroke: 14,
      numberScale: 0.3,
    });
    const tiny = ratingRingLayout(59);
    expect(tiny.band).toBe("arc-only");
    expect(tiny.showNumber).toBe(false);
    expect(tiny.numberScale).toBeNull();
    // The chip's words go under the dial where the band is too narrow.
    expect(ratingRingLayout(120).chipBelow).toBe(true);
    expect(ratingRingLayout(200)).toMatchObject({
      chipBelow: false,
      showCaption: true,
    });
  });
});
