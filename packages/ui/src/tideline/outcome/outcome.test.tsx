import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OUTCOME_TIMING, OutcomeMoment } from "./outcome-moment";
import { planSand, sandPoint } from "./sand";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const here = import.meta.dirname.replace(
  /([\\/])dist([\\/]tideline)/,
  "$1src$2",
);
const css = readFileSync(join(here, "outcome.css"), "utf8");

function stubMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", () => ({
    matches: reduce,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

function render(element: React.ReactElement): ReactTestRenderer {
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(element, {
      // The sand's canvas has no 2D context here, so it draws nothing.
      createNodeMock: () => ({ getContext: () => null }),
    });
  });
  return renderer!;
}

const classesOf = (renderer: ReactTestRenderer, name: string) =>
  renderer.root.findAll(
    (node) =>
      typeof node.type === "string" &&
      String(node.props.className ?? "")
        .split(" ")
        .includes(name),
  );

afterEach(() => vi.unstubAllGlobals());

describe("OutcomeMoment", () => {
  it("a rally builds the mark with one rally of three rings, staggered from its beat, and a throw of sand", () => {
    stubMotion(false);
    const moment = render(<OutcomeMoment kind="rally" size="lg" />);
    const rings = classesOf(moment, "td-outcome__ring");
    expect(rings).toHaveLength(3);
    expect(
      rings.map((ring) => ring.props.style["--td-outcome-ring-delay"]),
    ).toEqual([
      `${OUTCOME_TIMING.rally}ms`,
      `${OUTCOME_TIMING.rally + 120}ms`,
      `${OUTCOME_TIMING.rally + 240}ms`,
    ]);
    expect(classesOf(moment, "td-outcome__sand")).toHaveLength(1);
    expect(classesOf(moment, "td-outcome__crest")).toHaveLength(3);
    const root = classesOf(moment, "td-outcome")[0]!;
    expect(root.props["aria-hidden"]).toBe(true);
    expect(root.props.style["--td-outcome-h"]).toBe("120px");
  });

  it("the other kinds have no rings and no sand, and sand can be left out of a rally", () => {
    stubMotion(false);
    for (const kind of ["cross", "step-back", "fall-back"] as const) {
      const moment = render(<OutcomeMoment kind={kind} />);
      expect(classesOf(moment, "td-outcome__ring")).toHaveLength(0);
      expect(classesOf(moment, "td-outcome__sand")).toHaveLength(0);
      expect(classesOf(moment, `td-outcome--${kind}`)).toHaveLength(1);
    }
    const quiet = render(<OutcomeMoment kind="rally" sand={false} />);
    expect(classesOf(quiet, "td-outcome__sand")).toHaveLength(0);
  });

  it("names itself only when given a label", () => {
    stubMotion(true);
    const named = render(<OutcomeMoment kind="cross" label="Booked" />);
    const root = classesOf(named, "td-outcome")[0]!;
    expect(root.props.role).toBe("img");
    expect(root.props["aria-label"]).toBe("Booked");
    expect(root.props["aria-hidden"]).toBeUndefined();
  });

  it("the ring is invisible at rest and fills forwards only, so it cannot show before its turn", () => {
    const ring = css.slice(css.indexOf(".td-outcome__ring {"));
    expect(ring.slice(0, ring.indexOf("}"))).toContain("opacity: 0;");
    const animation = css.match(/animation: td-outcome-ring[^;]*;/)?.[0];
    expect(animation).toMatch(/forwards;$/);
    expect(animation).not.toMatch(/\bboth\b/);
  });

  it("each ring starts around the whole mark, clear, fades in over the first fifth, then grows and fades out", () => {
    const ring = css.slice(css.indexOf(".td-outcome__ring {"));
    const rule = ring.slice(0, ring.indexOf("}"));
    const size = (prop: string) =>
      Number(
        rule.match(
          new RegExp(
            `\\n\\s*${prop}: calc\\(var\\(--td-outcome-h\\) \\* ([\\d.]+)\\);`,
          ),
        )?.[1],
      );
    // The mark is 59 by 74: the circle through its corners, in mark heights.
    const diagonal = Math.hypot(59 / 74, 1);
    expect(size("width")).toBeGreaterThanOrEqual(diagonal);
    expect(size("height")).toBe(size("width"));
    expect(rule).toContain("box-sizing: content-box;");
    const frames = css.slice(css.indexOf("@keyframes td-outcome-ring"));
    const body = frames.slice(0, frames.indexOf("\n  }\n"));
    const at = (stop: string) => {
      const from = body.indexOf(`${stop} {`);
      return body.slice(from, body.indexOf("}", from));
    };
    expect(at("0%")).toMatch(/opacity: 0;/);
    expect(at("0%")).toMatch(/transform: scale\(1\);/);
    expect(at("20%")).toMatch(/opacity: 0\.55;/);
    expect(at("100%")).toMatch(/opacity: 0;/);
    expect(at("100%")).toMatch(/transform: scale\([2-9][\d.]*\);/);
    // Never smaller than its start: nothing of it is drawn inside the mark.
    expect(body).not.toMatch(/scale\(0\./);
  });

  it("under reduced motion the finished mark fades in over the token fade, with no rings and no sand", () => {
    const reduced = css.slice(
      css.indexOf("@media (prefers-reduced-motion: reduce)"),
    );
    expect(reduced).toContain(
      "animation: td-outcome-fade var(--td-duration-fade-reduced)",
    );
    expect(reduced).toMatch(
      /\.td-outcome__ring,\s*\.td-outcome__sand\s*\{\s*display: none;/,
    );
    // Every build animation sits behind the no-preference query.
    const beforeReduce = css.slice(0, css.indexOf("@media (prefers-reduced"));
    const outside = beforeReduce.slice(
      0,
      beforeReduce.indexOf("@media (prefers-reduced-motion: no-preference)"),
    );
    expect(outside).not.toMatch(/animation:/);
  });
});

describe("planSand", () => {
  const seeded = () => {
    let seed = 7;
    return () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
  };

  it("throws one volley that goes up first, then falls and fades by the end of its life", () => {
    const plan = planSand({ count: 46, random: seeded() });
    expect(plan.grains).toHaveLength(46);
    for (const grain of plan.grains) {
      expect(grain.startMs).toBeLessThanOrEqual(160);
      expect(grain.lifeMs).toBeGreaterThanOrEqual(1100);
      expect(grain.lifeMs).toBeLessThanOrEqual(2000);
      expect(grain.vy).toBeLessThan(0);
      const early = sandPoint(grain, grain.startMs + 50)!;
      expect(early.y).toBeLessThan(0);
      const late = sandPoint(grain, grain.startMs + grain.lifeMs - 0.01)!;
      expect(late.y).toBeGreaterThan(early.y);
      expect(late.alpha).toBeCloseTo(0, 3);
      expect(sandPoint(grain, grain.startMs + grain.lifeMs + 1)).toBeNull();
      expect(sandPoint(grain, grain.startMs - 1)).toBeNull();
    }
    expect(plan.endsAtMs).toBe(
      Math.max(...plan.grains.map((grain) => grain.startMs + grain.lifeMs)),
    );
  });

  it("cycles the palette and scales with the mark", () => {
    const small = planSand({ count: 8, colours: 4, random: () => 0.5 });
    const large = planSand({
      count: 8,
      colours: 4,
      scale: 2,
      random: () => 0.5,
    });
    expect(small.grains.map((grain) => grain.colour)).toEqual([
      0, 1, 2, 3, 0, 1, 2, 3,
    ]);
    expect(large.grains[0]!.vy).toBeCloseTo(small.grains[0]!.vy * 2, 5);
  });
});
