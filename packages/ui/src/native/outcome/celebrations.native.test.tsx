/**
 * The native celebrations: the powder blooms on the native driver and is a
 * still under reduced motion, medals only on final results, the podium's
 * rise, the membership number, and the share sheet's card rules.
 */
import { createElement } from "react";
import { act } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { planPowder } from "../../tideline/outcome/celebration-core";
import { MotionPreference } from "../motion";
import { render } from "../test-support/render";
import { testAnimations, testShares } from "../test-support/react-native";
import { nativeTokens } from "../tokens";
import { MembershipMoment } from "./MembershipMoment";
import { OutcomeMoment } from "./OutcomeMoment";
import { PlaceMedal, Podium } from "./Podium";
import {
  POWDER_AMOUNTS,
  POWDER_PARTICLE_CAP,
  powderBudget,
  powderColours,
  PowderBurst,
} from "./PowderBurst";
import { shareCardImageUri, shareContent, ShareSheet } from "./ShareSheet";

const count = (tree: ReturnType<typeof render>, testID: string) =>
  tree.root.findAll(
    (node) => node.props.testID === testID && typeof node.type === "string",
  ).length;

const timings = () =>
  testAnimations
    .filter((item) => item.kind === "timing")
    .map(
      (item) =>
        item.config as {
          duration: number;
          delay?: number;
          useNativeDriver?: boolean;
        },
    );

const reduced = (child: ReturnType<typeof createElement>) =>
  createElement(MotionPreference, { reduceMotion: true }, child);

beforeEach(() => {
  testAnimations.length = 0;
  testShares.length = 0;
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("PowderBurst", () => {
  it("every puff and speck runs once on the native driver, after the delay", () => {
    const plan = planPowder();
    const tree = render(
      createElement(PowderBurst, { delay: 620, testID: "powder" }),
    );
    expect(count(tree, "powder-puff")).toBe(plan.puffs.length);
    expect(count(tree, "powder-speck")).toBe(plan.specks.length);
    const all = timings();
    expect(all).toHaveLength(plan.puffs.length + plan.specks.length);
    expect(all.every((item) => item.useNativeDriver === true)).toBe(true);
    expect(all.every((item) => (item.delay ?? 0) >= 620)).toBe(true);
  });

  it("reduced motion is one still cloud: no dust, nothing animated", () => {
    const tree = render(
      reduced(createElement(PowderBurst, { testID: "powder" })),
    );
    expect(count(tree, "powder-puff")).toBe(planPowder().puffs.length);
    expect(count(tree, "powder-speck")).toBe(0);
    expect(timings()).toHaveLength(0);
  });

  it("draws nothing when not playing, and never in Solar", () => {
    const tree = render(
      createElement(PowderBurst, { play: false, testID: "powder" }),
    );
    expect(count(tree, "powder-puff")).toBe(0);
    expect(powderColours(nativeTokens, "golden")).toEqual([
      nativeTokens.brand.dune,
      nativeTokens.brand.hardwood,
      nativeTokens.ramp["dune-200"],
      nativeTokens.brand.salt,
    ]);
    for (const tone of ["golden", "tide", "salt"] as const) {
      for (const colour of powderColours(nativeTokens, tone))
        expect(colour.toLowerCase()).not.toBe("#f2542d");
    }
    expect(
      powderColours(nativeTokens, "golden", ["#F2542D", "#123456"]),
    ).toEqual(["#123456"]);
  });

  it("a puff, a burst and a bloom each throw their own amount, never over the cap", () => {
    const thrown: number[] = [];
    for (const amount of ["puff", "burst", "bloom"] as const) {
      for (const lift of [false, true]) {
        const budget = powderBudget(amount, lift);
        expect(budget.puffs + budget.specks).toBeLessThanOrEqual(
          POWDER_PARTICLE_CAP,
        );
        testAnimations.length = 0;
        const tree = render(
          createElement(PowderBurst, { amount, lift, testID: "powder" }),
        );
        expect(count(tree, "powder-puff")).toBe(budget.puffs);
        expect(count(tree, "powder-speck")).toBe(budget.specks);
        // One native-driver timing a particle, and nothing else.
        expect(timings()).toHaveLength(budget.puffs + budget.specks);
        expect(timings().every((item) => item.useNativeDriver)).toBe(true);
        thrown.push(budget.puffs + budget.specks);
      }
    }
    expect(thrown).toEqual([13, 19, 46, 54, 60, 64]);
    expect(POWDER_AMOUNTS.puff.size).toBeLessThan(POWDER_AMOUNTS.burst.size);
    expect(POWDER_AMOUNTS.burst.size).toBeLessThan(POWDER_AMOUNTS.bloom.size);
    // The default is the burst it always was.
    expect(powderBudget()).toEqual({ puffs: 12, specks: 34, size: 300 });
  });

  it("a club's colours replace the tone, and the still keeps the amount", () => {
    const tree = render(
      reduced(
        createElement(PowderBurst, {
          amount: "puff",
          colours: ["#1F6F78", "#F4EFE6"],
          testID: "powder",
        }),
      ),
    );
    expect(count(tree, "powder-puff")).toBe(5);
    expect(count(tree, "powder-speck")).toBe(0);
    expect(JSON.stringify(tree.toJSON())).toContain("#1F6F78");
    expect(timings()).toHaveLength(0);
  });

  it("joins the won moment only when asked", () => {
    const plain = render(
      createElement(OutcomeMoment, { kind: "won", testID: "moment" }),
    );
    expect(count(plain, "moment-powder")).toBe(0);
    const powdered = render(
      createElement(OutcomeMoment, {
        kind: "won",
        powder: "tide",
        testID: "moment",
      }),
    );
    expect(count(powdered, "moment-powder")).toBe(1);
  });
});

describe("PlaceMedal and Podium", () => {
  it("a medal only for 1st to 3rd on a final result", () => {
    const label = (place: number, final: boolean) =>
      render(
        createElement(PlaceMedal, { place, final, testID: "m" }),
      ).root.find(
        (node) => node.props.testID === "m" && typeof node.type === "string",
      ).props.accessibilityLabel;
    expect(label(2, true)).toBe("2nd place, silver medal");
    expect(label(2, false)).toBe("2nd place, not final yet");
    expect(label(7, true)).toBe("7th place");
  });

  it("the steps rise 3rd, 2nd, 1st with powder over 1st; not final shows no step", () => {
    const placings = [
      { place: 1, name: "Ortega / Lim" },
      { place: 2, name: "Park / Stone" },
      { place: 3, name: "Haas / Brandt" },
      { place: 4, name: "Rivera / Cruz" },
    ];
    const landed = vi.fn();
    const tree = render(
      createElement(Podium, {
        placings,
        final: true,
        label: "Coed AA",
        onLanded: landed,
        testID: "podium",
      }),
    );
    expect(
      count(tree, "podium-step-1") +
        count(tree, "podium-step-2") +
        count(tree, "podium-step-3"),
    ).toBe(3);
    expect(count(tree, "podium-powder")).toBe(1);
    // The powder over 1st records its own puffs; the steps are the Rise ones.
    const steps = timings().filter((item) => item.duration === 600);
    expect(steps.map((item) => item.delay)).toEqual([240, 120, 0]);
    vi.advanceTimersByTime(800);
    expect(landed).toHaveBeenCalledOnce();

    testAnimations.length = 0;
    const early = render(
      createElement(Podium, {
        placings,
        final: false,
        label: "Coed AA",
        testID: "podium",
      }),
    );
    expect(count(early, "podium-step-1")).toBe(0);
    expect(count(early, "podium-powder")).toBe(0);
    expect(JSON.stringify(early.toJSON())).toContain(
      "Places are not final yet.",
    );
  });

  it("the ink reads on every metal", () => {
    const colours = nativeTokens.color.light;
    expect(colours["on-medal"]).toBe("#0e1a22");
    for (const metal of ["medal-gold", "medal-silver", "medal-bronze"] as const)
      expect(colours[metal]).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe("MembershipMoment", () => {
  it("VoiceOver reads the whole card at once; the number counts up and lands", () => {
    const tree = render(
      createElement(MembershipMoment, {
        clubName: "Hermosa Beach VC",
        memberName: "Ana Ortega",
        memberNumber: 142,
        testID: "member",
      }),
    );
    const card = tree.root.find(
      (node) =>
        node.props.testID === "member-card" && typeof node.type === "string",
    );
    expect(card.props.accessibilityLabel).toBe(
      "Hermosa Beach VC. Ana Ortega. No. 0142",
    );
    const number = () =>
      tree.root.find(
        (node) =>
          node.props.testID === "member-number" &&
          typeof node.type === "string",
      ).props.children;
    expect(number()).toBe("No. 0102");
    act(() => {
      vi.advanceTimersByTime(640 + 1500);
    });
    expect(number()).toBe("No. 0142");
  });

  it("reduced motion: the finished card, number final, still powder", () => {
    const tree = render(
      reduced(
        createElement(MembershipMoment, {
          clubName: "Club",
          memberName: "Ana",
          memberNumber: 142,
          testID: "member",
        }),
      ),
    );
    expect(JSON.stringify(tree.toJSON())).toContain("No. 0142");
    expect(count(tree, "member-powder")).toBe(1);
    expect(timings()).toHaveLength(0);
  });
});

describe("MembershipMoment without a member number", () => {
  it("draws no number and reads the club and the name", () => {
    const tree = render(
      createElement(MembershipMoment, {
        clubName: "Hermosa Beach VC",
        memberName: "Ana Ortega",
        powderAmount: "burst",
        testID: "member",
      }),
    );
    expect(count(tree, "member-number")).toBe(0);
    const card = tree.root.find(
      (node) =>
        node.props.testID === "member-card" && typeof node.type === "string",
    );
    expect(card.props.accessibilityLabel).toBe("Hermosa Beach VC. Ana Ortega");
  });
});

describe("ShareSheet", () => {
  const input = {
    moment: "match-won" as const,
    title: "Won the final",
    sides: [{ people: [{ name: "Maya Ortega", junior: true }] }],
  };

  it("draws the card from the web route with the junior cut", () => {
    const uri = shareCardImageUri("https://duna.coach/", input);
    expect(uri.startsWith("https://duna.coach/api/og/share?")).toBe(true);
    expect(uri).toContain("Maya+O.");
    expect(uri).not.toContain("Ortega");
  });

  it("gives the system sheet the link: as url on iOS, in the words on Android", async () => {
    expect(
      shareContent(input, "https://duna.coach/m/1", undefined, "ios"),
    ).toEqual({
      title: "Won the final",
      message: "Won the final",
      url: "https://duna.coach/m/1",
    });
    expect(
      shareContent(input, "https://duna.coach/m/1", "We won", "android")
        .message,
    ).toBe("We won https://duna.coach/m/1");
    const shared = vi.fn();
    const tree = render(
      createElement(ShareSheet, {
        visible: true,
        onClose: () => {},
        input,
        url: "https://duna.coach/m/1",
        imageOrigin: "https://duna.coach",
        onShared: shared,
      }),
    );
    const share = tree.root.find(
      (node) =>
        node.props.accessibilityLabel === "Share" &&
        typeof node.props.onPress === "function",
    );
    vi.useRealTimers();
    share.props.onPress();
    await Promise.resolve();
    await Promise.resolve();
    expect(testShares).toHaveLength(1);
    expect(shared).toHaveBeenCalledOnce();
  });
});
