import { createElement } from "react";
import { act } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { devWarnings } from "../dev";
import { HapticsProvider, type HapticsAdapter } from "../motion/haptics";
import {
  FloatingAction,
  FloatingBar,
  Glass,
  GLASS_BLUR_AVAILABLE,
  GLASS_GROUND_WARNING,
  isGlassGround,
  NoticePill,
  splitAlpha,
  Surface,
  withAlpha,
} from "../site";
import { render } from "../test-support/render";
import { testAnimations } from "../test-support/react-native";
import {
  BracketMatch,
  BracketRoundList,
  CourtMap,
  NumberRoll,
  PoolTable,
  ScoreStepper,
  StatusChip,
  SyncStatus,
  UpdatingLine,
  type BracketRoundData,
  type PoolRow,
} from "./index";

const adapter = (): HapticsAdapter => ({
  selection: vi.fn(),
  impact: vi.fn(),
  notification: vi.fn(),
});

const withHaptics = (haptics: HapticsAdapter, child: React.ReactElement) =>
  createElement(HapticsProvider, { adapter: haptics }, child);

/** The host element (not the component that passed it down) with a testID. */
const host = (renderer: ReturnType<typeof render>, testID: string) =>
  renderer.root.findAll(
    (node) => typeof node.type === "string" && node.props.testID === testID,
  )[0]!;

const texts = (renderer: ReturnType<typeof render>) =>
  renderer.root
    .findAll((node) => (node.type as unknown) === "Text")
    .flatMap((node) => [node.props.children].flat())
    .filter((child) => typeof child === "string" || typeof child === "number")
    .map(String);

const rounds: BracketRoundData[] = [
  {
    id: "qf",
    name: "Quarterfinals",
    matches: [
      {
        id: "qf1",
        status: "final",
        teams: [
          { name: "Ortega / Lim", score: 21, winner: true, followed: true },
          { name: "Park / Stone", score: 15 },
        ],
      },
    ],
  },
  {
    id: "sf",
    name: "Semifinals",
    matches: [
      {
        id: "sf1",
        status: "live",
        meta: "Court 1",
        note: "Set 2",
        teams: [
          { name: "Ortega / Lim", score: 18, followed: true },
          { name: "Haas / Brandt", score: 16 },
        ],
      },
    ],
  },
];

describe("native surfaces and glass", () => {
  it("draws the four surfaces from the same tokens; the dark ones are glass grounds", () => {
    expect(isGlassGround("tide")).toBe(true);
    expect(isGlassGround("first-light")).toBe(false);
    expect(splitAlpha("#8fb0cf80")).toEqual({ color: "#8fb0cf", opacity: 0.5 });
    const renderer = render(
      createElement(Surface, { variant: "tide", testID: "surface" }),
    );
    const surface = host(renderer, "surface");
    const style = Object.assign({}, ...[surface.props.style].flat(3));
    expect(style.backgroundColor).toBe("#234a77");
    expect(style.borderRadius).toBe(28);
    expect(
      renderer.root.findAll(
        (node) => (node.type as unknown) === "RadialGradient",
      ),
    ).toHaveLength(4);
  });

  it("glass has no blur module to use, so it is solid: translucent on a surface, opaque and warned off one", () => {
    expect(GLASS_BLUR_AVAILABLE).toBe(false);
    expect(withAlpha("#2e3e4a", 0.62)).toBe("#2e3e4a9e");
    const fill = (renderer: ReturnType<typeof render>) =>
      Object.assign({}, ...[host(renderer, "glass").props.style].flat(3))
        .backgroundColor;
    devWarnings.length = 0;
    const on = render(
      createElement(
        Surface,
        { variant: "night-court" },
        createElement(Glass, { testID: "glass" }),
      ),
    );
    expect(fill(on)).toBe("#2e3e4a9e");
    expect(devWarnings).toEqual([]);
    const off = render(createElement(Glass, { testID: "glass" }));
    expect(fill(off)).toBe("#2e3e4a");
    expect(devWarnings).toContain(GLASS_GROUND_WARNING);
    devWarnings.length = 0;
    const firstLight = render(
      createElement(
        Surface,
        { variant: "first-light" },
        createElement(Glass, { testID: "glass" }),
      ),
    );
    expect(fill(firstLight)).toBe("#2e3e4a");
    expect(devWarnings).toContain(GLASS_GROUND_WARNING);
  });
});

describe("native floating layer", () => {
  it("the action keeps its name when collapsed, is at least 44 pt and gives a haptic", () => {
    const haptics = adapter();
    const onPress = vi.fn();
    const props = { label: "Book a court", icon: null, onPress, testID: "fab" };
    const open = render(
      withHaptics(haptics, createElement(FloatingAction, props)),
    );
    expect(texts(open)).toEqual(["Book a court"]);
    const collapsed = render(
      withHaptics(
        haptics,
        createElement(FloatingAction, {
          ...props,
          collapsed: true,
          bottomInset: 34,
        }),
      ),
    );
    expect(texts(collapsed)).toEqual([]);
    const button = host(collapsed, "fab");
    expect(button.props.accessibilityLabel).toBe("Book a court");
    const style = button.props.style({ pressed: false });
    expect(style.minWidth).toBeGreaterThanOrEqual(44);
    expect(style.minHeight).toBeGreaterThanOrEqual(44);
    act(() => button.props.onPress());
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(haptics.selection).toHaveBeenCalledTimes(1);
  });

  it("concealing runs through the watchdog and makes the action unreachable at once", () => {
    const props = {
      label: "Book a court",
      icon: null,
      onPress: () => undefined,
      testID: "fab",
    };
    const renderer = render(createElement(FloatingAction, props));
    testAnimations.length = 0;
    act(() =>
      renderer.update(
        createElement(FloatingAction, { ...props, concealed: true }),
      ),
    );
    expect(testAnimations.map((animation) => animation.kind)).toEqual([
      "timing",
    ]);
    expect(testAnimations[0]!.config).toMatchObject({
      toValue: 0,
      duration: 320,
    });
    const button = host(renderer, "fab");
    expect(button.props.accessibilityElementsHidden).toBe(true);
  });

  it("the bar's action commits with a medium haptic; the pill shows the live dot only for live", () => {
    const haptics = adapter();
    const onPress = vi.fn();
    const bar = render(
      withHaptics(
        haptics,
        createElement(FloatingBar, {
          title: "Sat, Nov 30 · 7:00 PM",
          detail: "Court 3 · 60 min",
          action: { label: "Book", onPress },
        }),
      ),
    );
    act(() =>
      bar.root.findByProps({ accessibilityLabel: "Book" }).props.onPress(),
    );
    expect(onPress).toHaveBeenCalled();
    expect(haptics.impact).toHaveBeenCalledWith("medium");
    const pill = render(
      createElement(NoticePill, { children: "Court changed: 7 to 9" }),
    );
    expect(pill.root.findAllByProps({ testID: "notice-live-dot" })).toEqual([]);
    const live = render(
      createElement(NoticePill, { tone: "live", children: "Live on Court 4" }),
    );
    expect(
      live.root.findAllByProps({ testID: "notice-live-dot" }).length,
    ).toBeGreaterThan(0);
  });
});

describe("native live parts", () => {
  it("status and sync notes are words", () => {
    expect(
      texts(
        render(
          createElement(StatusChip, { tone: "ok", children: "Won 21, 17" }),
        ),
      ),
    ).toEqual(["Won 21, 17"]);
    expect(
      texts(
        render(
          createElement(SyncStatus, { state: "offline", asOf: "10:32 AM" }),
        ),
      ),
    ).toEqual(["Offline. Showing 10:32 AM"]);
    expect(
      render(createElement(SyncStatus, { state: "ready" })).toJSON(),
    ).toBeNull();
  });

  it("the number roll is one accessible element with its words", () => {
    const renderer = render(
      createElement(NumberRoll, { value: 7, label: "Court", announce: true }),
    );
    expect(
      renderer.root.findAllByProps({ accessibilityLabel: "Court 7" }).length,
    ).toBeGreaterThan(0);
  });

  it("the updating line keeps its height and rests under no activity", () => {
    const idle = render(createElement(UpdatingLine, { active: false }));
    const line = host(idle, "updating-line");
    expect(Object.assign({}, ...[line.props.style].flat(3)).height).toBe(2);
    expect(line.props.accessible).toBe(false);
    const active = render(createElement(UpdatingLine, {}));
    expect(host(active, "updating-line").props.accessibilityLabel).toBe(
      "Updating",
    );
    act(() => active.unmount());
  });

  it("the court map is one image with the shared sentence", () => {
    const renderer = render(
      createElement(CourtMap, { courts: 16, mine: 7, live: [4, 9, 12] }),
    );
    const map = renderer.root.findByProps({ accessibilityRole: "image" });
    expect(map.props.accessibilityLabel).toBe(
      "16 courts. Your court is 7. Courts 4, 9 and 12 are in play.",
    );
    expect(
      renderer.root.findAllByProps({ testID: "court-mine" }).length,
    ).toBeGreaterThan(0);
  });

  it("the round list opens on the round in play and switches with a selection haptic", () => {
    const haptics = adapter();
    const renderer = render(
      withHaptics(
        haptics,
        createElement(BracketRoundList, { rounds, label: "Coed AA bracket" }),
      ),
    );
    expect(
      renderer.root.findAllByProps({ testID: "match-sf1" }).length,
    ).toBeGreaterThan(0);
    expect(renderer.root.findAllByProps({ testID: "match-qf1" })).toEqual([]);
    const tab = renderer.root.findByProps({
      accessibilityRole: "tab",
      accessibilityLabel: "Quarterfinals",
    });
    act(() => tab.props.onPress());
    expect(haptics.selection).toHaveBeenCalledTimes(1);
    expect(
      renderer.root.findAllByProps({ testID: "match-qf1" }).length,
    ).toBeGreaterThan(0);
  });

  it("a match is one sentence; live is ringed, followed is outlined", () => {
    const style = (id: string, match: BracketRoundData["matches"][number]) => {
      const renderer = render(createElement(BracketMatch, { match }));
      const node = host(renderer, `match-${id}`);
      return {
        label: node.props.accessibilityLabel as string,
        ...(Object.assign({}, ...[node.props.style].flat(3)) as {
          borderColor: string;
          borderWidth: number;
        }),
      };
    };
    const live = style("sf1", rounds[1]!.matches[0]!);
    expect(live.label).toContain("Live, Set 2");
    expect(live.borderColor).toBe("#f2542d8c");
    const followed = style("qf1", rounds[0]!.matches[0]!);
    expect(followed.borderWidth).toBe(1.5);
    expect(followed.borderColor).toBe("#0e1a22");
  });

  it("the pool re-sorts in place and only the changed rows play", () => {
    const pool: PoolRow[] = [
      { id: "a", team: "Ortega / Lim", wins: 1, losses: 1, diff: 2 },
      { id: "b", team: "Haas / Brandt", wins: 2, losses: 0, diff: 9 },
      { id: "c", team: "Park / Stone", wins: 1, losses: 1, diff: 2 },
    ];
    const renderer = render(
      createElement(PoolTable, { rows: pool, caption: "Pool B", advance: 2 }),
    );
    const labels = () =>
      renderer.root
        .findAll(
          (node) =>
            (node.type as unknown) === "View" &&
            typeof node.props.accessibilityLabel === "string" &&
            /place/i.test(node.props.accessibilityLabel),
        )
        .map((node) => (node.props.accessibilityLabel as string).split(",")[0]);
    expect(labels()).toEqual([
      "Place 1: Haas / Brandt",
      "Tied for place 2: Ortega / Lim",
      "Tied for place 2: Park / Stone",
    ]);
    act(() =>
      renderer.update(
        createElement(PoolTable, {
          rows: [
            { ...pool[0]!, wins: 2, diff: 12 },
            { ...pool[1]!, losses: 1, diff: 5 },
            pool[2]!,
          ],
          caption: "Pool B",
          advance: 2,
        }),
      ),
    );
    expect(labels()).toEqual([
      "Place 1: Ortega / Lim",
      "Place 2: Haas / Brandt",
      "Place 3: Park / Stone",
    ]);
    expect(
      renderer.root.findAllByProps({ testID: "pool-changed-a" }).length,
    ).toBeGreaterThan(0);
  });

  it("the stepper gives the point haptic for a point, none for an undo, and stops at its limits", () => {
    const haptics = adapter();
    const onChange = vi.fn();
    const renderer = render(
      withHaptics(
        haptics,
        createElement(ScoreStepper, {
          team: "Ortega / Lim",
          value: 1,
          onChange,
        }),
      ),
    );
    const press = (label: string) =>
      act(() =>
        renderer.root
          .findByProps({ accessibilityLabel: label })
          .props.onPress(),
      );
    press("Add a point for Ortega / Lim");
    expect(onChange).toHaveBeenLastCalledWith(2, 1);
    expect(haptics.impact).toHaveBeenCalledWith("light");
    press("Remove a point from Ortega / Lim");
    expect(onChange).toHaveBeenLastCalledWith(0, -1);
    expect(haptics.impact).toHaveBeenCalledTimes(1);
    const atZero = render(
      createElement(ScoreStepper, { team: "Ortega / Lim", value: 0, onChange }),
    );
    expect(
      atZero.root.findByProps({
        accessibilityLabel: "Remove a point from Ortega / Lim",
      }).props.disabled,
    ).toBe(true);
  });
});
