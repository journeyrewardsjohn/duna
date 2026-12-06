import { describe, expect, it } from "vitest";
import { CREST_LINE, CREST_PATHS } from "../motion/crest";
import { tidelineTokens } from "../tokens/tokens";
import {
  MEDAL_BOX,
  MEDAL_GEOMETRY,
  MEDAL_GRADIENTS,
  MEDAL_METALS,
  MEDAL_RATIO,
  MEDAL_RIBBON_DEFAULT,
  medalArt,
  medalLabel,
  medalMetal,
  medalRibbon,
  medalWords,
} from "./medal-art";

const tokens = tidelineTokens.color.light;

describe("the medal's rules", () => {
  it("gives gold, silver and bronze to 1st, 2nd and 3rd, and nothing below", () => {
    expect([1, 2, 3, 4, 12].map(medalMetal)).toEqual([
      "gold",
      "silver",
      "bronze",
      null,
      null,
    ]);
    expect(medalArt({ place: 4 })).toBeNull();
    expect(medalArt({ place: 2 })).toMatchObject({
      metal: "silver",
      numeral: "2",
    });
  });

  it("says the place in words, shared or not", () => {
    expect(medalWords(1)).toBe("1st place");
    expect(medalWords(3, true)).toBe("3rd place, shared");
    expect(medalLabel(3, true)).toBe("3rd, shared");
    expect(medalLabel(11)).toBe("11th");
  });

  it("hangs from Night court unless the club or event has a colour", () => {
    expect(MEDAL_RIBBON_DEFAULT).toBe(tokens["brand-night-court"]);
    expect(medalRibbon().fill).toBe(tokens["brand-night-court"]);
    expect(medalRibbon("#1F5F5B").fill).toBe("#1f5f5b");
    expect(medalRibbon("teal").fill).toBe(tokens["brand-night-court"]);
  });

  it("refuses Solar: it is for live only", () => {
    expect(medalRibbon(tokens["brand-solar"]).fill).toBe(
      tokens["brand-night-court"],
    );
    expect(medalRibbon("#F2542D").fill).toBe(tokens["brand-night-court"]);
    for (const colours of Object.values(MEDAL_METALS)) {
      expect(Object.values(colours)).not.toContain(tokens["brand-solar"]);
    }
  });

  it("keeps the stripe apart from a sand ribbon", () => {
    expect(medalRibbon(tokens["brand-dune"]).stripe).toBe(tokens["brand-salt"]);
    expect(medalRibbon().stripe).toBe(tokens["brand-dune"]);
  });
});

describe("the medal's drawing", () => {
  it("is drawn from the metal tokens, with Night court ink", () => {
    expect(MEDAL_METALS.gold.face).toBe(tokens["medal-gold"]);
    expect(MEDAL_METALS.silver.face).toBe(tokens["medal-silver"]);
    expect(MEDAL_METALS.bronze.face).toBe(tokens["medal-bronze"]);
    for (const colours of Object.values(MEDAL_METALS)) {
      expect(colours.ink).toBe(tokens["on-medal"]);
    }
  });

  it("carries the brand book's Crest, unchanged", () => {
    expect(MEDAL_GEOMETRY.crest.paths).toEqual([...CREST_PATHS]);
    expect(MEDAL_GEOMETRY.crest.line).toEqual(CREST_LINE);
  });

  it("stays inside its box, with the numeral and the Crest inside the ring", () => {
    const { rim, shadow, ring, numeral } = MEDAL_GEOMETRY;
    expect(MEDAL_RATIO).toBe(MEDAL_BOX.height / MEDAL_BOX.width);
    expect(rim.cx - rim.r).toBeGreaterThanOrEqual(0);
    expect(rim.cx + rim.r).toBeLessThanOrEqual(MEDAL_BOX.width);
    expect(shadow.cy + shadow.r).toBeLessThanOrEqual(MEDAL_BOX.height);
    expect(numeral.cy + numeral.size / 2).toBeLessThan(ring.cy + ring.r);
    // The Crest: 13 units tall from y = 53, above the numeral.
    expect(53).toBeGreaterThan(ring.cy - ring.r);
    expect(53 + 13).toBeLessThanOrEqual(numeral.cy - numeral.size / 2 + 6);
  });

  it("runs every gradient from 0 to 1 in order", () => {
    for (const gradient of Object.values(MEDAL_GRADIENTS)) {
      const at = gradient.stops.map((stop) => stop.at);
      expect(at[0]).toBe(0);
      expect(at.at(-1)).toBe(1);
      expect([...at].sort((a, b) => a - b)).toEqual(at);
    }
  });
});
