import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isGlassGround, Surface } from "../surfaces/surfaces";
import { FloatingAction, FloatingBar, NoticePill } from "./floating";
import { Glass, GlassCard } from "./glass";
import { GLASS_GROUND_WARNING, hasGlassGround } from "./glass-check";
import { PhotoWash } from "./photo-wash";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function render(element: React.ReactElement): ReactTestRenderer {
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(element);
  });
  return renderer!;
}

const here = import.meta.dirname.replace(
  /([\\/])dist([\\/]tideline)/,
  "$1src$2",
);
const css = readFileSync(join(here, "site.css"), "utf8");

/** A stand-in window that records scroll listeners. */
function fakeWindow() {
  const listeners = new Set<() => void>();
  const stub = {
    scrollY: 0,
    addEventListener: (_: string, listener: () => void) =>
      listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) =>
      listeners.delete(listener),
  };
  vi.stubGlobal("window", stub);
  return {
    listeners,
    scrollTo(top: number) {
      stub.scrollY = top;
      act(() => listeners.forEach((listener) => listener()));
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("Surface variants", () => {
  it("the three dark surfaces are glass grounds; first light is not", () => {
    expect(
      (["golden-hour", "night-court", "tide", "first-light"] as const).map(
        isGlassGround,
      ),
    ).toEqual([true, true, true, false]);
    const dark = render(
      <Surface variant="tide">x</Surface>,
    ).toJSON() as unknown as {
      props: Record<string, unknown>;
      type: string;
    };
    expect(dark.props["data-glass-ground"]).toBe("");
    expect(dark.props.className).toBe(
      "td-sf td-sf--tide td-sf--mesh td-surface--r-panel",
    );
    const light = render(
      <Surface as="section" radius="card" variant="first-light">
        x
      </Surface>,
    ).toJSON() as unknown as { props: Record<string, unknown>; type: string };
    expect(light.type).toBe("section");
    expect(light.props["data-glass-ground"]).toBeUndefined();
    expect(light.props.className).toBe(
      "td-sf td-sf--first-light td-surface--r-card",
    );
  });

  it("a 4.x mesh surface renders as before", () => {
    const mesh = render(
      <Surface mesh="dune">x</Surface>,
    ).toJSON() as unknown as {
      props: Record<string, unknown>;
    };
    expect(mesh.props.className).toBe("td-surface");
    expect(mesh.props["data-surface"]).toBe("dune");
  });
});

describe("Glass", () => {
  it("has the four forms and a white card for the frame", () => {
    const tree = render(
      <Glass variant="frame">
        <GlassCard>Booked</GlassCard>
      </Glass>,
    );
    const pane = tree.toJSON() as unknown as { props: { className: string } };
    expect(pane.props.className).toBe("td-glass td-glass--frame");
    expect(tree.root.findByProps({ className: "td-glass__card" })).toBeTruthy();
    for (const variant of ["compact", "pill"] as const) {
      const json = render(
        <Glass variant={variant}>x</Glass>,
      ).toJSON() as unknown as {
        props: { className: string };
      };
      expect(json.props.className).toBe(`td-glass td-glass--${variant}`);
    }
  });

  it("only blurs on a glass ground: off one, the stylesheet gives a solid fill", () => {
    const base = css.slice(
      css.indexOf("\n    .td-glass {"),
      css.indexOf("[data-glass-ground] .td-glass {"),
    );
    expect(base).toContain("background: var(--td-glass-solid);");
    expect(base).not.toContain("backdrop-filter");
    const grounded = css.slice(
      css.indexOf("[data-glass-ground] .td-glass {"),
      css.indexOf(".td-glass--frame {"),
    );
    expect(grounded).toContain(
      "backdrop-filter: blur(var(--td-blur-glass-pane))",
    );
    // Nothing else in the sheet turns the glass look on.
    expect(css.match(/var\(--td-glass-fill\)/g)).toHaveLength(1);
  });

  it("warns in development when it is not on a ground, and stays quiet on one", () => {
    const off = { closest: () => null };
    const on = { closest: () => ({}) };
    expect(hasGlassGround(off)).toBe(false);
    expect(hasGlassGround(on)).toBe(true);
    expect(GLASS_GROUND_WARNING).toContain("never on white");
    // The development check is rendered inside the pane (hidden).
    const tree = render(<Glass>x</Glass>);
    expect(
      tree.root.findAllByProps({ "data-td-glass-check": "" }).length,
    ).toBeGreaterThan(0);
  });

  it("a washed photograph is a glass ground; a bare one is not", () => {
    const washed = render(
      <PhotoWash alt="Two players at the net" src="/a.jpg" />,
    ).toJSON() as unknown as { props: Record<string, unknown> };
    expect(washed.props["data-glass-ground"]).toBe("");
    expect(washed.props.className).toContain("td-photowash--foot");
    const bare = render(
      <PhotoWash alt="Two players at the net" src="/a.jpg" wash="none" />,
    ).toJSON() as unknown as { props: Record<string, unknown> };
    expect(bare.props["data-glass-ground"]).toBeUndefined();
  });
});

describe("FloatingAction", () => {
  const button = (tree: ReactTestRenderer) =>
    tree.root.find((node) => node.type === "button" || node.type === "a");

  it("shows its label at the top, collapses once the page scrolls and comes back at the top", () => {
    const page = fakeWindow();
    const tree = render(<FloatingAction icon={<i />} label="Book a court" />);
    expect(page.listeners.size).toBe(1);
    expect(button(tree).props["data-collapsed"]).toBeUndefined();
    page.scrollTo(8);
    expect(button(tree).props["data-collapsed"]).toBeUndefined();
    page.scrollTo(9);
    expect(button(tree).props["data-collapsed"]).toBe("");
    page.scrollTo(0);
    expect(button(tree).props["data-collapsed"]).toBeUndefined();
    act(() => tree.unmount());
    expect(page.listeners.size).toBe(0);
  });

  it("keeps its name when the label is collapsed", () => {
    fakeWindow();
    const tree = render(
      <FloatingAction collapsed icon={<i />} label="Book a court" />,
    );
    expect(button(tree).props["aria-label"]).toBe("Book a court");
    expect(button(tree).props["data-collapsed"]).toBe("");
  });

  it("steps aside when concealed: hidden from pointer, keyboard and screen readers", () => {
    fakeWindow();
    const tree = render(
      <FloatingAction concealed icon={<i />} label="Book a court" />,
    );
    expect(button(tree).props["data-concealed"]).toBe("");
    expect(button(tree).props.inert).toBe(true);
  });

  it("is at least 44 px, sits above the safe area and hides under an open sheet", () => {
    const fab = css.slice(css.indexOf("\n    .td-fab {"));
    expect(fab).toContain("min-width: 58px;");
    expect(fab).toContain("min-height: 58px;");
    expect(fab).toContain("env(safe-area-inset-bottom, 0px)");
    const quiet = css.slice(css.indexOf(".td-fab--quiet,"));
    expect(
      Number(/min-height: (\d+)px/.exec(quiet)![1]),
    ).toBeGreaterThanOrEqual(44);
    expect(css).toContain(
      "&:has(.td-scrim:not([data-hidden], [data-ending-style])) .td-floating",
    );
  });

  it("a quiet action is a round icon button that still has a name", () => {
    const page = fakeWindow();
    const tree = render(
      <FloatingAction icon={<i />} label="Ask Duna" variant="quiet" />,
    );
    expect(button(tree).props["aria-label"]).toBe("Ask Duna");
    expect(button(tree).props["data-collapsed"]).toBe("");
    // It never follows the scroll.
    expect(page.listeners.size).toBe(0);
  });
});

describe("FloatingBar and NoticePill", () => {
  it("the bar is a named region, unreachable until it is open", () => {
    const closed = render(
      <FloatingBar
        action={<button>Book</button>}
        open={false}
        title="7:00 PM"
      />,
    ).toJSON() as unknown as { props: Record<string, unknown> };
    expect(closed.props.role).toBe("region");
    expect(closed.props["aria-label"]).toBe("Your selection");
    expect(closed.props.inert).toBe(true);
    const open = render(
      <FloatingBar action={<button>Book</button>} title="7:00 PM" />,
    ).toJSON() as unknown as { props: Record<string, unknown> };
    expect(open.props.inert).toBeUndefined();
    expect(open.props["data-concealed"]).toBeUndefined();
  });

  it("the pill is a polite status with words; the live dot is for live only", () => {
    const pill = render(<NoticePill>Court changed: 7 to 9</NoticePill>);
    expect(
      (pill.toJSON() as unknown as { props: { role: string } }).props.role,
    ).toBe("status");
    expect(
      pill.root.findAllByProps({ className: "td-npill__live-dot" }),
    ).toEqual([]);
    const live = render(<NoticePill tone="live">Live on Court 4</NoticePill>);
    expect(
      live.root.findAllByProps({ className: "td-npill__live-dot" }),
    ).toHaveLength(1);
  });
});
