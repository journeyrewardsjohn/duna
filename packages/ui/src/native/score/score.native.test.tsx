import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { MotionPreference } from "../motion/reduced-motion";
import { render } from "../test-support/render";
import { testAnimations } from "../test-support/react-native";
import {
  RATING_RING_RISE_MS,
  RatingRing,
  ratingChipText,
  ratingRingView,
} from "./RatingRing";

describe("native RatingRing", () => {
  it("speaks everything the drawing says", () => {
    const { accessibilityLabel, model } = ratingRingView({
      value: 4.62,
      delta: 0.08,
      reliability: 2,
      confirmedResults: 12,
      px: 96,
      locale: "en-US",
    });
    expect(model.state).toBe("up");
    expect(accessibilityLabel).toBe(
      "Duna Rating 4.62, up 0.08. Level 4, 62% of the way to level 5: 0.38 to go. Accuracy: settling (2 of 3), 12 confirmed results.",
    );
  });

  it("is one image to VoiceOver and shows the number inside at card size", () => {
    const renderer = render(
      createElement(RatingRing, {
        value: 3.42,
        delta: 0.08,
        reliability: 2,
        size: "card",
      }),
    );
    const image = renderer.root.findByProps({ accessibilityRole: "image" });
    expect(image.props.accessible).toBe(true);
    expect(image.props.accessibilityLabel).toContain("Accuracy: settling");
    const texts = renderer.root
      .findAll((node) => (node.type as unknown) === "Text")
      .map((node) => node.props.children);
    expect(texts).toContain("3.42");
    // The chip keeps the distance to the next level, under the dial at 120.
    expect(texts).toContain("0.58 to level 4");
    // Three band segments (two filled over them) and the tick at 120 pt.
    expect(
      renderer.root.findAll((node) => (node.type as unknown) === "Path"),
    ).toHaveLength(5);
    expect(
      renderer.root.findAll((node) => (node.type as unknown) === "Line"),
    ).toHaveLength(1);
  });

  it("a provisional ring is dotted, faded and never shows 0.00", () => {
    const renderer = render(
      createElement(RatingRing, {
        value: null,
        matchesLeft: 3,
        reliability: 1,
        size: "card",
      }),
    );
    const texts = renderer.root
      .findAll((node) => (node.type as unknown) === "Text")
      .map((node) => node.props.children);
    expect(texts).toContain("—");
    expect(texts).toContain("3 more matches");
    const track = renderer.root.findAll(
      (node) => (node.type as unknown) === "Circle",
    )[0]!;
    expect(track.props.strokeDasharray).toBe("1 9");
  });

  it("Rises the arc for 900 ms, and not at all under reduced motion", () => {
    testAnimations.length = 0;
    render(
      createElement(RatingRing, { value: 3.3, delta: 0.1, reliability: 3 }),
    );
    expect(testAnimations).toContainEqual(
      expect.objectContaining({
        kind: "timing",
        config: expect.objectContaining({ duration: RATING_RING_RISE_MS }),
      }),
    );
    testAnimations.length = 0;
    render(
      createElement(
        MotionPreference,
        { reduceMotion: true },
        createElement(RatingRing, { value: 3.3, delta: 0.1, reliability: 3 }),
      ),
    );
    expect(testAnimations.filter((a) => a.kind === "timing")).toHaveLength(0);
  });

  it("chip words match the web ring", () => {
    expect(ratingChipText({ kind: "to-level", amount: "0.38", level: 5 })).toBe(
      "0.38 to level 5",
    );
    expect(ratingChipText({ kind: "matches-left", count: 1 })).toBe(
      "1 more match",
    );
  });

  it("a Pro ring shows the badge above the label", () => {
    const renderer = render(
      createElement(RatingRing, { value: 6.2, reliability: 3, size: "hero" }),
    );
    const texts = renderer.root
      .findAll((node) => (node.type as unknown) === "Text")
      .map((node) => node.props.children);
    expect(texts).toContain("Duna Rating · Pro");
    expect(texts).toContain("0.80 to level 7");
  });

  it("a level-up shows its end state at once under reduced motion, and is recorded", () => {
    testAnimations.length = 0;
    let shown = 0;
    const renderer = render(
      createElement(
        MotionPreference,
        { reduceMotion: true },
        createElement(RatingRing, {
          value: 5.03,
          delta: 0.09,
          reliability: 3,
          size: "hero",
          levelUp: 5,
          onLevelUpShown: () => (shown += 1),
        }),
      ),
    );
    const texts = renderer.root
      .findAll((node) => (node.type as unknown) === "Text")
      .map((node) => node.props.children);
    expect(texts).toContain("5.03");
    expect(texts).toContain("Level 5 reached");
    expect(shown).toBe(1);
    expect(testAnimations.filter((a) => a.kind === "timing")).toHaveLength(0);
  });
});
