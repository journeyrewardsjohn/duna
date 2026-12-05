/**
 * The parts a full-screen moment is made of: the medal (the web's own
 * drawing, from `medal-art.ts`), the ground it crosses to, the sun behind a
 * medal and the cap on what a full-screen cloud draws.
 */
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { planPowder } from "../../tideline/outcome/celebration-core";
import {
  MEDAL_GEOMETRY,
  MEDAL_METALS,
  MEDAL_RATIO,
  medalRibbon,
} from "../../tideline/outcome/medal-art";
import { MotionPreference } from "../motion";
import { render } from "../test-support/render";
import { testAnimations } from "../test-support/react-native";
import { nativeTokens } from "../tokens";
import { Medal } from "./Medal";
import {
  deepGround,
  GROUND_MAX_LUMINANCE,
  groundSpec,
  luminance,
  MomentGround,
  MomentSun,
} from "./MomentGround";
import { OutcomeMoment } from "./OutcomeMoment";
import { PlaceMedal } from "./Podium";
import { POWDER_ART_CAP, powderBudget, PowderBurst } from "./PowderBurst";

const count = (tree: ReturnType<typeof render>, testID: string) =>
  tree.root.findAll(
    (node) => node.props.testID === testID && typeof node.type === "string",
  ).length;
const fills = (tree: ReturnType<typeof render>) =>
  tree.root
    .findAll((node) => typeof node.props.stopColor === "string")
    .map((node) => node.props.stopColor as string);
const timings = () =>
  testAnimations
    .filter((item) => item.kind === "timing")
    .map((item) => item.config as { useNativeDriver?: boolean });
const reduced = (child: ReturnType<typeof createElement>) =>
  createElement(MotionPreference, { reduceMotion: true }, child);

beforeEach(() => {
  testAnimations.length = 0;
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("Medal", () => {
  it("is the shared drawing: the metal's own colours, the ribbon asked for, the numeral", () => {
    for (const [place, metal] of [
      [1, "gold"],
      [2, "silver"],
      [3, "bronze"],
    ] as const) {
      const tree = render(
        createElement(Medal, { place, width: 100, ribbon: "#1f5f5b" }),
      );
      const stops = fills(tree);
      for (const tone of ["light", "face", "deep", "shade"] as const)
        expect(stops).toContain(MEDAL_METALS[metal][tone]);
      const ribbon = tree.root.findAll(
        (node) => node.props.d === MEDAL_GEOMETRY.ribbon.right,
      );
      expect(ribbon.some((node) => node.props.fill === "#1f5f5b")).toBe(true);
      expect(JSON.stringify(tree.toJSON())).toContain(`"${place}"`);
      expect(JSON.stringify(tree.toJSON())).toContain(
        `"height":${100 * MEDAL_RATIO}`,
      );
    }
  });

  it("draws nothing from 4th down, and Solar is never a ribbon", () => {
    expect(
      render(createElement(Medal, { place: 4, width: 44 })).toJSON(),
    ).toBeNull();
    expect(medalRibbon(nativeTokens.brand.solar).fill).toBe(
      nativeTokens.brand["night-court"],
    );
  });

  it("the sheen crosses once on the native driver; reduced motion keeps the still highlight", () => {
    const moving = render(
      createElement(Medal, { place: 1, width: 136, sheen: true, testID: "m" }),
    );
    expect(count(moving, "m-sheen")).toBe(1);
    expect(timings()).toHaveLength(1);
    expect(timings()[0]?.useNativeDriver).toBe(true);
    testAnimations.length = 0;
    const still = render(
      reduced(
        createElement(Medal, {
          place: 1,
          width: 136,
          sheen: true,
          testID: "m",
        }),
      ),
    );
    expect(count(still, "m-sheen")).toBe(0);
    expect(timings()).toHaveLength(0);
    // The highlight is part of the drawing either way.
    expect(
      still.root.findAll(
        (node) => node.props.rx === MEDAL_GEOMETRY.highlight.rx,
      ).length,
    ).toBeGreaterThan(0);
  });

  it("PlaceMedal names the place and draws the medal only when final", () => {
    const final = render(
      createElement(PlaceMedal, { place: 2, final: true, testID: "p" }),
    );
    expect(fills(final)).toContain(MEDAL_METALS.silver.face);
    const open = render(
      createElement(PlaceMedal, { place: 2, final: false, testID: "p" }),
    );
    expect(fills(open)).toHaveLength(0);
  });
});

describe("MomentGround", () => {
  const colors = nativeTokens.color.light as unknown as Record<string, string>;

  it("a club's colour is deepened until white text reads on it", () => {
    const night = nativeTokens.brand["night-court"];
    for (const colour of ["#f4f2ec", "#ffd400", "#1f5f5b", "#d9c3a0"]) {
      const ground = deepGround(colour, night);
      expect(luminance(ground)).toBeLessThanOrEqual(GROUND_MAX_LUMINANCE);
      // White on it: 5.5:1 or more.
      expect(1.05 / (luminance(ground) + 0.05)).toBeGreaterThanOrEqual(5.5);
    }
    // Already deep: kept as it is.
    expect(deepGround("#1f5f5b", night)).toBe("#1f5f5b");
    expect(deepGround("teal", night)).toBe(night);
    expect(deepGround(undefined, night)).toBe(night);
  });

  it("silver and bronze have their own grounds, deep enough for white text", () => {
    for (const tone of ["silver", "bronze"] as const) {
      const spec = groundSpec(tone, nativeTokens, colors);
      expect(spec.lights).toHaveLength(4);
      expect(1.05 / (luminance(spec.base) + 0.05)).toBeGreaterThanOrEqual(5.5);
    }
  });

  it("crosses once on the native driver, and stays on Night court when asked", () => {
    const tree = render(
      createElement(MomentGround, { to: "golden", testID: "g" }),
    );
    expect(count(tree, "g-to-golden")).toBe(1);
    expect(timings()).toHaveLength(1);
    expect(timings()[0]?.useNativeDriver).toBe(true);
    testAnimations.length = 0;
    const night = render(
      createElement(MomentGround, { to: "night", testID: "g" }),
    );
    expect(count(night, "g-to-night")).toBe(0);
    expect(timings()).toHaveLength(0);
  });

  it("reduced motion is the ground it lands on, at once, with the sun up", () => {
    const tree = render(
      reduced(
        createElement(
          MomentGround,
          { to: "silver", testID: "g" },
          createElement(MomentSun, { metal: "silver", testID: "sun" }),
        ),
      ),
    );
    expect(count(tree, "g-to-silver")).toBe(1);
    expect(count(tree, "sun")).toBe(1);
    expect(timings()).toHaveLength(0);
  });

  it("the mark can sit on a ground that is not its own", () => {
    const tree = render(
      createElement(OutcomeMoment, {
        kind: "won",
        ground: "none",
        sand: false,
        testID: "o",
      }),
    );
    expect(count(tree, "o-mark")).toBe(1);
    expect(count(tree, "o-cross")).toBe(0);
  });
});

describe("a full-screen cloud", () => {
  it("draws no puff wider than the cap, however far it is thrown", () => {
    const size = 1280;
    const tree = render(
      createElement(PowderBurst, { amount: "bloom", size, testID: "powder" }),
    );
    const budget = powderBudget("bloom");
    const plan = planPowder({
      puffs: budget.puffs,
      specks: budget.specks,
      scale: size / 300,
      tones: 4,
      seed: 11,
    });
    // The plan really is larger than the cap: the cap is doing the work.
    expect(Math.max(...plan.puffs.map((puff) => puff.to * 2))).toBeGreaterThan(
      POWDER_ART_CAP,
    );
    const widths = tree.root
      .findAll(
        (node) =>
          node.props.testID === "powder-puff" && typeof node.type === "string",
      )
      .map(
        (node) =>
          (
            [node.props.style].flat(3).filter(Boolean) as { width?: number }[]
          ).find((style) => typeof style.width === "number")?.width ?? 0,
      );
    expect(widths).toHaveLength(budget.puffs);
    expect(Math.max(...widths)).toBeLessThanOrEqual(POWDER_ART_CAP);
  });
});
