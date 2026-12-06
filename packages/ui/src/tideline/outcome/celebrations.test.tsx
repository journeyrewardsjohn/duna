import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { tidelineTokens } from "../tokens/tokens";
import { toShareCard } from "./celebration-core";
import { MembershipMoment } from "./membership-moment";
import { OutcomeMoment } from "./outcome-moment";
import { PlaceMedal, Podium } from "./podium";
import { clearOf, PowderBurst } from "./powder-burst";
import { ShareCardArt } from "./share-card-art";
import { shareCardImageUrl } from "./share-sheet";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const here = import.meta.dirname.replace(
  /([\\/])dist([\\/]tideline)/,
  "$1src$2",
);
// The celebrations' half of the outcome sheet.
const sheet = readFileSync(join(here, "outcome.css"), "utf8");
const css = sheet.slice(sheet.indexOf("/* --- Celebrations ---"));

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
      // Canvases have no 2D context here, so nothing is drawn.
      createNodeMock: () => ({ getContext: () => null }),
    });
  });
  return renderer!;
}

const byClass = (renderer: ReactTestRenderer, name: string) =>
  renderer.root.findAll(
    (node) =>
      typeof node.type === "string" &&
      String(node.props.className ?? "")
        .split(" ")
        .includes(name),
  );

const text = (renderer: ReactTestRenderer) => JSON.stringify(renderer.toJSON());

afterEach(() => vi.unstubAllGlobals());

describe("PowderBurst", () => {
  it("is decorative, sized by its prop, and a still under reduced motion", () => {
    stubMotion(false);
    const moving = render(<PowderBurst size={300} />);
    const canvas = byClass(moving, "td-powder")[0]!;
    expect(canvas.props["aria-hidden"]).toBe(true);
    expect(canvas.props.style["--td-powder-size"]).toBe("300px");
    expect(byClass(moving, "td-powder--still")).toHaveLength(0);
    stubMotion(true);
    expect(byClass(render(<PowderBurst />), "td-powder--still")).toHaveLength(
      1,
    );
  });

  it("fades each puff to its own colour, so edges never grey", () => {
    expect(clearOf("#d9c3a0")).toBe("rgba(217,195,160,0)");
    expect(clearOf("#abc")).toBe("rgba(170,187,204,0)");
    expect(clearOf("tomato")).toBe("rgba(255,255,255,0)");
  });

  it("joins a rally only when asked, never another kind", () => {
    stubMotion(false);
    expect(
      byClass(render(<OutcomeMoment kind="rally" />), "td-powder"),
    ).toHaveLength(0);
    expect(
      byClass(render(<OutcomeMoment kind="rally" powder />), "td-powder"),
    ).toHaveLength(1);
    const tide = byClass(
      render(<OutcomeMoment kind="rally" powder="tide" />),
      "td-powder",
    )[0]!;
    expect(tide.props["data-tone"]).toBe("tide");
    expect(
      byClass(render(<OutcomeMoment kind="cross" powder />), "td-powder"),
    ).toHaveLength(0);
  });
});

describe("PlaceMedal and Podium", () => {
  it("a medal for 1st to 3rd on a final result, quiet below and before final", () => {
    stubMotion(true);
    const gold = byClass(
      render(<PlaceMedal final place={1} />),
      "td-medal",
    )[0]!;
    expect(gold.props["data-medal"]).toBe("gold");
    expect(gold.props["aria-label"]).toBe("1st place, gold medal");
    expect(
      byClass(render(<PlaceMedal final place={4} />), "td-medal"),
    ).toHaveLength(0);
    const early = render(<PlaceMedal final={false} place={1} />);
    expect(byClass(early, "td-medal")).toHaveLength(0);
    expect(
      byClass(early, "td-place--provisional")[0]!.props["aria-label"],
    ).toBe("1st place, not final yet");
  });

  it("stands silver, gold, bronze across, lists the rest below, and throws powder over 1st", () => {
    stubMotion(false);
    const podium = render(
      <Podium
        final
        label="Coed AA"
        placings={[
          { place: 1, name: "Ortega / Lim" },
          { place: 2, name: "Park / Stone" },
          { place: 3, name: "Haas / Brandt" },
          { place: 4, name: "Rivera / Cruz" },
          { place: 5, name: "Gomez / Cole" },
          { place: 5, name: "Brooks / Moreno", yours: true },
        ]}
      />,
    );
    const steps = byClass(podium, "td-podium__step");
    // In the DOM in place order (screen readers), placed 2, 1, 3 by CSS order.
    expect(
      steps.map((step) => step.props.className.match(/--(\d)/)?.[1]),
    ).toEqual(["1", "2", "3"]);
    expect(css).toMatch(/\.td-podium__step--1 \{\s*order: 2;/);
    expect(css).toMatch(/\.td-podium__step--2 \{\s*order: 1;/);
    expect(byClass(podium, "td-medal")).toHaveLength(3);
    expect(byClass(podium, "td-podium__row")).toHaveLength(3);
    expect(text(podium)).toContain("T-5th");
    expect(byClass(podium, "td-powder")).toHaveLength(1);
  });

  it("not final: no podium, no medal, the note", () => {
    stubMotion(false);
    const podium = render(
      <Podium
        final={false}
        label="Coed AA"
        placings={[
          { place: 1, name: "Ortega / Lim" },
          { place: 2, name: "Park / Stone" },
        ]}
      />,
    );
    expect(byClass(podium, "td-podium__step")).toHaveLength(0);
    expect(byClass(podium, "td-medal")).toHaveLength(0);
    expect(byClass(podium, "td-powder")).toHaveLength(0);
    expect(text(podium)).toContain("Places are not final yet.");
  });
});

describe("MembershipMoment", () => {
  it("reads the whole name and the final number from the first frame", () => {
    stubMotion(false);
    const moment = render(
      <MembershipMoment
        clubName="Hermosa Beach VC"
        memberName="Ana Ortega"
        memberNumber={142}
      />,
    );
    const hidden = byClass(moment, "td-sr").map((node) => node.props.children);
    expect(hidden).toEqual(["Ana Ortega", "No. 0142"]);
    expect(byClass(moment, "td-membership__letter")).toHaveLength(
      "Ana Ortega".length,
    );
    expect(byClass(moment, "td-powder")).toHaveLength(1);
  });

  it("under reduced motion the number is final at once", () => {
    stubMotion(true);
    const moment = render(
      <MembershipMoment
        clubName="Club"
        memberName="Ana"
        memberNumber={142}
        powder={false}
      />,
    );
    expect(text(moment)).toContain("No. 0142");
    expect(byClass(moment, "td-powder")).toHaveLength(0);
  });
});

describe("celebration CSS", () => {
  it("every animation sits behind the no-preference query: reduced motion is a still", () => {
    const before = css.slice(
      0,
      css.indexOf("@media (prefers-reduced-motion: no-preference)"),
    );
    expect(before).not.toMatch(/animation:/);
    const after = css.slice(
      css.indexOf("@media (prefers-reduced-motion: no-preference)"),
    );
    const block = after.slice(0, after.indexOf("\n    }\n  }\n"));
    expect((css.match(/animation:/g) ?? []).length).toBe(
      (block.match(/animation:/g) ?? []).length,
    );
  });

  it("nothing loops and nothing uses the live colour", () => {
    expect(css).not.toMatch(/infinite/);
    expect(css).not.toMatch(/solar|--td-live|f2542d/i);
  });

  it("the medal ink reads on every metal (4.5:1 or more)", () => {
    const colours = tidelineTokens.color.light as Record<string, string>;
    const ink = colours["on-medal"]!;
    for (const metal of ["medal-gold", "medal-silver", "medal-bronze"]) {
      expect(contrast(ink, colours[metal]!), metal).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("share card", () => {
  it("draws what the rules let through, and the image URL carries only that", () => {
    const card = toShareCard({
      moment: "match-won",
      title: "Won the final",
      club: "Hermosa Beach VC",
      score: "21-17, 21-19",
      sides: [
        { people: [{ name: "Maya Ortega", junior: true }, { name: "Jo Lim" }] },
        { people: [{ name: "Sam Park" }, { name: "Lee Stone" }] },
      ],
    });
    const art = text(render(<ShareCardArt card={card} scale={0.25} />));
    expect(art).toContain("Hermosa Beach VC");
    expect(art).toContain("Maya O.");
    expect(art).not.toContain("Ortega");
    expect(art).toContain("Meet you at the net.");
    const url = shareCardImageUrl(card);
    expect(url.startsWith("/api/og/share?")).toBe(true);
    expect(url).not.toContain("Ortega");
    expect(
      shareCardImageUrl(card, {
        base: "https://duna.coach/api/og/share",
        format: "link",
      }),
    ).toContain("f=link");
  });

  it("draws a medal for a podium card and the member number for a membership", () => {
    const placed = text(
      render(
        <ShareCardArt
          card={toShareCard({ moment: "placed", title: "Silver", place: 2 })}
        />,
      ),
    );
    expect(placed).toContain(tidelineTokens.color.dark["medal-silver"]);
    const member = text(
      render(
        <ShareCardArt
          card={toShareCard({
            moment: "membership",
            title: "Member",
            memberNumber: 42,
          })}
        />,
      ),
    );
    expect(member).toContain("No. 0042");
  });

  it("reads as Duna: the club, the place in words, the team, the lock-up", () => {
    const card = toShareCard({
      moment: "placed",
      title: "Mara Lewis won",
      club: "South Bay Volleyball Club",
      place: 3,
      detail: "Sunset Open · Mixed Open · Dec 5, 2026",
    });
    const art = text(
      render(
        <ShareCardArt
          card={card}
          format="link"
          look={{
            clubColour: "#1F5F5B",
            team: "Mara Lewis / Jo Park",
            shared: true,
          }}
        />,
      ),
    );
    // The club leads, as its monogram on its own colour.
    expect(art).toContain('"SB"');
    expect(art).toContain("#1f5f5b");
    expect(art).toContain("3rd place, shared");
    // The team, not one name.
    expect(art).toContain("Mara Lewis / Jo Park");
    expect(art).not.toContain("Mara Lewis won");
    expect(art).toContain("Sunset Open · Mixed Open · Dec 5, 2026");
    // The Duna mark and the wordmark, and the same medal as everywhere else.
    expect(art).toContain("M55.5 0V100");
    expect(art).toContain("td-medal-bronze-face");
    // The ribbon takes the club's colour; Solar never does.
    const solar = text(
      render(<ShareCardArt card={card} look={{ clubColour: "#F2542D" }} />),
    );
    expect(solar.toLowerCase()).not.toContain("#f2542d");
  });

  it("sets a name with a numeral in Geist, never Jost", () => {
    const fontOf = (title: string) =>
      render(
        <ShareCardArt
          card={toShareCard({ moment: "team-made", title })}
          format="link"
        />,
      ).root.find(
        (node) =>
          node.type === "div" &&
          node.children.length === 1 &&
          node.children[0] === title,
      ).props.style.fontFamily as string;
    expect(fontOf("Sand Sharks")).toMatch(/^Jost/);
    expect(fontOf("16 Gold")).toMatch(/^Geist/);
  });
});

describe("the one medal drawing", () => {
  it("is the same in a row, on the podium and at full size, with a Geist numeral", () => {
    for (const size of ["sm", "md", "lg", "xl"] as const) {
      const medal = render(<PlaceMedal final place={2} size={size} />);
      expect(byClass(medal, "td-medal-art")).toHaveLength(1);
      expect(text(medal)).toContain("td-medal-silver-face");
      expect(byClass(medal, "td-medal-art__numeral")[0]!.children).toEqual([
        "2",
      ]);
    }
    expect(css).toMatch(
      /\.td-medal-art__numeral\s*{[^}]*font-family: var\(--td-font-ui\)/,
    );
  });

  it("says a shared place in words and hangs from the asked colour", () => {
    const shared = render(
      <PlaceMedal final place={3} ribbon="#1F5F5B" size="lg" tied />,
    );
    const medal = byClass(shared, "td-medal")[0]!;
    expect(medal.props["aria-label"]).toBe("3rd place, bronze medal, shared");
    expect(byClass(shared, "td-medal__shared")[0]!.children).toEqual([
      "3rd, shared",
    ]);
    expect(text(shared)).toContain("#1f5f5b");
    // Solar is for live only.
    expect(
      text(render(<PlaceMedal final place={1} ribbon="#F2542D" />)),
    ).not.toMatch(/f2542d/i);
  });

  it("crosses its sheen once on arrival, and holds still under reduced motion", () => {
    expect(
      byClass(render(<PlaceMedal final place={1} />), "td-medal-art__sheen"),
    ).toHaveLength(0);
    expect(
      byClass(
        render(<PlaceMedal arrive final place={1} />),
        "td-medal-art__sheen",
      ),
    ).toHaveLength(1);
    // At rest the band is out of sight; it moves only when motion is allowed.
    expect(css).toMatch(/\.td-medal-art__sheen\s*{\s*opacity: 0;/);
    const moving = css.slice(
      css.indexOf("@media (prefers-reduced-motion: no-preference)"),
    );
    expect(moving).toContain("animation: td-medal-sheen");
    expect(css.split("animation: td-medal-sheen")).toHaveLength(2);
  });

  it("never draws a medal before the result is final", () => {
    const early = render(<PlaceMedal arrive final={false} place={1} />);
    expect(byClass(early, "td-medal-art")).toHaveLength(0);
  });
});

function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, b2] = [1, 3, 5].map((at) => {
      const value = parseInt(hex.slice(at, at + 2), 16) / 255;
      return value <= 0.03928
        ? value / 12.92
        : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b2!;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}
