/**
 * OutcomeMoment: the mark builds on the board's timeline, one rally of
 * rings and one throw of sand only when asked, the cross to a second ground,
 * the reduced-motion fade, the resting form, and sand that never bounces.
 * The team colours carry white text.
 */
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MARK_RATIO } from "../brand/marks";
import { teamColour, TEAM_COLOUR_KEYS } from "../identity/team-colour";
import { MotionPreference } from "../motion";
import { render } from "../test-support/render";
import { testAnimations } from "../test-support/react-native";
import { nativeTokens } from "../tokens";
import {
  OUTCOME_TIMING,
  OutcomeMoment,
  RING_MOTION,
  ringStartDiameter,
} from "./OutcomeMoment";
import { sandThrow } from "./sand";

const timings = () =>
  testAnimations
    .filter((item) => item.kind === "timing")
    .map((item) => item.config as { duration: number; delay?: number });

const count = (tree: ReturnType<typeof render>, testID: string) =>
  tree.root.findAll(
    (node) => node.props.testID === testID && typeof node.type === "string",
  ).length;

beforeEach(() => {
  testAnimations.length = 0;
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("OutcomeMoment", () => {
  it("builds the mark, crosses to the second ground, one rally of rings and one throw of sand", () => {
    const built = vi.fn();
    const tree = render(
      createElement(OutcomeMoment, {
        kind: "won",
        crossTo: "#15304f",
        onMarkBuilt: built,
        testID: "moment",
      }),
    );
    const all = timings();
    // The net stands up (Rise), the crests cross out inner first.
    expect(all[0]).toMatchObject({ duration: 600, delay: 0 });
    expect(all.slice(1, 4).map((item) => item.delay)).toEqual([440, 320, 200]);
    expect(all.slice(1, 4).every((item) => item.duration === 320)).toBe(true);
    // The second ground fades in.
    expect(all[4]).toMatchObject({ duration: 1100, delay: 260 });
    // One rally: three rings, 120 ms apart.
    expect(all.slice(5, 8)).toEqual([
      expect.objectContaining({ duration: 1300, delay: 620 }),
      expect.objectContaining({ duration: 1300, delay: 740 }),
      expect.objectContaining({ duration: 1300, delay: 860 }),
    ]);
    expect(all).toHaveLength(8 + 46);
    expect(count(tree, "moment-ring")).toBe(3);
    expect(count(tree, "moment-grain")).toBe(46);
    expect(count(tree, "moment-cross")).toBe(1);
    // The haptic hook fires when the last crest lands, once.
    expect(built).not.toHaveBeenCalled();
    vi.advanceTimersByTime(OUTCOME_TIMING.markBuilt);
    expect(built).toHaveBeenCalledTimes(1);
  });

  it("draws every ring around the mark, never inside it, and clear until its own start", () => {
    const tree = render(
      createElement(OutcomeMoment, { kind: "won", testID: "moment" }),
    );
    const rings = tree.root.findAll(
      (node) =>
        node.props.testID === "moment-ring" && typeof node.type === "string",
    );
    expect(rings).toHaveLength(3);
    // The hero mark is 96 tall: its corners sit on a circle this wide.
    const diagonal = Math.hypot(96 * MARK_RATIO, 96);
    expect(ringStartDiameter(96)).toBeGreaterThan(diagonal);
    for (const ring of rings) {
      const style = Object.assign(
        {},
        ...([ring.props.style].flat(2) as object[]),
      ) as {
        width: number;
        height: number;
        opacity: {
          interpolate: { inputRange: number[]; outputRange: number[] };
        };
        transform: {
          scale: {
            interpolate: { inputRange: number[]; outputRange: number[] };
          };
        }[];
      };
      // Its starting size encloses the whole mark.
      expect(style.width).toBe(ringStartDiameter(96));
      expect(style.height).toBe(style.width);
      const scale = style.transform[0]!.scale.interpolate;
      expect(scale.outputRange[0]).toBe(1);
      expect(scale.outputRange.at(-1)).toBe(RING_MOTION.endScale);
      // Clear at rest and through its delay; to about 0.55 in the first
      // fifth of its run; gone at the end.
      const opacity = style.opacity.interpolate;
      expect(opacity.inputRange).toEqual([0, 0.2, 1]);
      expect(opacity.outputRange).toEqual([0, 0.55, 0]);
    }
  });

  it("a done moment only builds the mark", () => {
    const tree = render(
      createElement(OutcomeMoment, { kind: "done", testID: "moment" }),
    );
    expect(timings()).toHaveLength(4);
    expect(count(tree, "moment-ring")).toBe(0);
    expect(count(tree, "moment-grain")).toBe(0);
    expect(count(tree, "moment-cross")).toBe(0);
  });

  it("rings and sand are separate choices", () => {
    const tree = render(
      createElement(OutcomeMoment, {
        kind: "won",
        sand: false,
        testID: "moment",
      }),
    );
    expect(count(tree, "moment-ring")).toBe(3);
    expect(count(tree, "moment-grain")).toBe(0);
  });

  it("reduced motion is the finished moment with a 200 ms fade: no rings, no sand", () => {
    const built = vi.fn();
    const tree = render(
      createElement(
        MotionPreference,
        { reduceMotion: true },
        createElement(OutcomeMoment, {
          kind: "won",
          crossTo: "#15304f",
          onMarkBuilt: built,
          testID: "moment",
        }),
      ),
    );
    expect(timings()).toEqual([expect.objectContaining({ duration: 200 })]);
    expect(count(tree, "moment-ring")).toBe(0);
    expect(count(tree, "moment-grain")).toBe(0);
    expect(count(tree, "moment-mark")).toBe(1);
    expect(built).toHaveBeenCalledTimes(1);
  });

  it("at rest nothing moves and the second ground is already there", () => {
    const tree = render(
      createElement(OutcomeMoment, {
        kind: "won",
        crossTo: "#15304f",
        play: false,
        size: "band",
        testID: "moment",
      }),
    );
    expect(testAnimations).toHaveLength(0);
    const cross = tree.root.find(
      (node) =>
        node.props.testID === "moment-cross" && typeof node.type === "string",
    );
    const style = [cross.props.style].flat(2) as {
      opacity?: { value: number };
    }[];
    expect(style.find((item) => item?.opacity)?.opacity?.value).toBe(1);
  });
});

describe("sand", () => {
  it("is seeded: the same throw draws the same way", () => {
    expect(sandThrow(12)).toEqual(sandThrow(12));
    expect(sandThrow(12, { seed: 3 })).not.toEqual(sandThrow(12));
  });

  it("falls and fades and never bounces", () => {
    for (const grain of sandThrow(46)) {
      // Fading only: opacity never rises, and it ends at zero.
      for (let i = 1; i < grain.opacity.length; i += 1)
        expect(grain.opacity[i]!).toBeLessThanOrEqual(grain.opacity[i - 1]!);
      expect(grain.opacity.at(-1)).toBe(0);
      // Gravity only: the downward speed keeps growing (no bounce).
      for (let i = 2; i < grain.y.length; i += 1) {
        const before = grain.y[i - 1]! - grain.y[i - 2]!;
        const after = grain.y[i]! - grain.y[i - 1]!;
        expect(after).toBeGreaterThan(before - 0.05);
      }
    }
  });
});

describe("team colours", () => {
  const luminance = (hex: string) => {
    const channel = (value: number) => {
      const c = value / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const [r, g, b] = [1, 3, 5].map((i) =>
      channel(Number.parseInt(hex.slice(i, i + 2), 16)),
    ) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  it("every team ground carries white text (4.5:1 or better)", () => {
    for (const key of TEAM_COLOUR_KEYS) {
      const { ground } = teamColour(key, nativeTokens);
      const ratio = 1.05 / (luminance(ground) + 0.05);
      expect(ratio, key).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("an unknown key reads as Night", () => {
    expect(teamColour("solar", nativeTokens).key).toBe("night");
  });
});
