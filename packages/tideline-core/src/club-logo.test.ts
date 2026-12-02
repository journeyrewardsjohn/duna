import { describe, expect, it } from "vitest";
import {
  clubLogoSet,
  clubMarkLogo,
  clubWordmark,
  logoLegibility,
  logoTone,
  resolveClubLogo,
  slotFallbackNote,
  withClubIdentities,
  type ClubLogoEntry,
  type ClubLogoSet,
} from "./club-logo";

const logo = (
  name: string,
  extra: Partial<ClubLogoEntry> = {},
): ClubLogoEntry => ({
  url: `https://media.test/${name}.png`,
  backing: "transparent",
  ...extra,
});
const from = (
  set: ClubLogoSet,
  shape: "square" | "wide",
  ground: "light" | "dark",
) => resolveClubLogo(set, { shape, ground })?.from ?? null;

describe("which logo a surface draws", () => {
  const all: ClubLogoSet = {
    "square-light": logo("sl"),
    "square-dark": logo("sd"),
    "wide-light": logo("wl"),
    "wide-dark": logo("wd"),
  };

  it("uses the club's own logo for the shape and ground when it has one", () => {
    for (const shape of ["square", "wide"] as const)
      for (const ground of ["light", "dark"] as const) {
        const found = resolveClubLogo(all, { shape, ground })!;
        expect(found.from).toBe(`${shape}-${ground}`);
        expect(found.exact).toBe(true);
      }
  });

  it("fills every slot from a single upload", () => {
    for (const slot of [
      "square-light",
      "square-dark",
      "wide-light",
      "wide-dark",
    ] as const) {
      const only: ClubLogoSet = { [slot]: logo("one") };
      for (const shape of ["square", "wide"] as const)
        for (const ground of ["light", "dark"] as const)
          expect(from(only, shape, ground)).toBe(slot);
    }
  });

  it("falls back in order: other ground, then other shape, then both", () => {
    expect(
      from(
        { "wide-dark": logo("wd"), "square-light": logo("sl") },
        "wide",
        "light",
      ),
    ).toBe("wide-dark");
    expect(
      from(
        { "square-light": logo("sl"), "square-dark": logo("sd") },
        "wide",
        "dark",
      ),
    ).toBe("square-dark");
    expect(from({ "square-dark": logo("sd") }, "wide", "light")).toBe(
      "square-dark",
    );
    const borrowed = resolveClubLogo(
      { "square-dark": logo("sd") },
      { shape: "wide", ground: "light" },
    )!;
    expect(borrowed).toMatchObject({
      exact: false,
      shapeBorrowed: true,
      groundBorrowed: true,
    });
  });

  it("has nothing for a club with no logo (the surface draws the monogram)", () => {
    expect(
      resolveClubLogo({}, { shape: "square", ground: "light" }),
    ).toBeNull();
    expect(resolveClubLogo(null, { shape: "wide", ground: "dark" })).toBeNull();
    expect(clubMarkLogo({}, "#1F6F78")).toEqual({
      logo: null,
      tile: null,
      source: "monogram",
    });
  });

  it("says where an empty slot's logo comes from, in plain words", () => {
    const one: ClubLogoSet = { "square-light": logo("sl") };
    expect(slotFallbackNote(one, "square-light")).toBeNull();
    expect(slotFallbackNote(one, "wide-light")).toBe(
      "Using your square logo here until you add a horizontal one.",
    );
    expect(slotFallbackNote(one, "square-dark")).toBe(
      "Using the light version: add a dark one if this is hard to read.",
    );
    expect(slotFallbackNote({ "wide-dark": logo("wd") }, "square-dark")).toBe(
      "Using your horizontal logo here until you add a square one.",
    );
    expect(slotFallbackNote({}, "wide-dark")).toMatch(/^No logo yet/);
  });
});

describe("the club mark and the wordmark", () => {
  const set: ClubLogoSet = {
    "square-light": logo("sl", { vectorUrl: "https://media.test/sl.svg" }),
    "square-dark": logo("sd", { backing: "dark" }),
    "wide-light": logo("wl"),
  };

  it("draws the square logo for the ground the club colour makes", () => {
    // A pale colour is a light ground: the clear logo, as a vector on the web.
    expect(clubMarkLogo(set, "#F4E9D0")).toEqual({
      logo: "https://media.test/sl.svg",
      tile: null,
      source: "logo",
    });
    expect(clubMarkLogo(set, "#F4E9D0", "native").logo).toBe(
      "https://media.test/sl.png",
    );
    // A deep colour is a dark ground: that logo carries its own ground, so it is a tile.
    expect(clubMarkLogo(set, "#0E1A22")).toEqual({
      logo: null,
      tile: "https://media.test/sd.png",
      source: "tile",
    });
  });

  it("offers a wordmark only when the club has a horizontal logo", () => {
    expect(clubWordmark(set, "light")?.url).toBe("https://media.test/wl.png");
    expect(clubWordmark(set, "dark")?.url).toBe("https://media.test/wl.png");
    expect(clubWordmark({ "square-light": logo("sl") }, "light")).toBeNull();
  });
});

describe("clubs saved before the slots", () => {
  it("reads the older theme fields into the same set", () => {
    expect(
      clubLogoSet({
        logoUrl: "https://m.test/logo.png",
        logoLightUrl: "https://m.test/for-dark.png",
      }),
    ).toEqual({
      "square-light": {
        url: "https://m.test/logo.png",
        backing: "transparent",
      },
      "square-dark": {
        url: "https://m.test/for-dark.png",
        backing: "transparent",
      },
    });
    expect(clubLogoSet({ markUrl: "https://m.test/tile.png" })).toEqual({
      "square-light": { url: "https://m.test/tile.png", backing: "light" },
    });
    expect(clubLogoSet(null)).toEqual({});
  });

  it("prefers the saved slots over the older fields", () => {
    const logos = { "wide-dark": logo("wd") };
    expect(clubLogoSet({ logoUrl: "https://m.test/old.png", logos })).toBe(
      logos,
    );
    expect(
      clubLogoSet({ logoUrl: "https://m.test/old.png", logos: {} }),
    ).toHaveProperty("square-light");
  });
});

describe("whether a logo can be seen on a ground", () => {
  const flat = (rgba: readonly [number, number, number, number]) => {
    const data = new Uint8Array(8 * 8 * 4);
    for (let at = 0; at < data.length; at += 4) data.set(rgba, at);
    return { width: 8, height: 8, data };
  };

  it("warns for a white logo on a light ground and a dark logo on a dark ground", () => {
    const white = logoLegibility(flat([255, 255, 255, 255]), "light");
    expect(white.hardToSee).toBe(true);
    expect(white.warning).toBe(
      "This logo is hard to see on a light background. Put a dark ground behind it, or add a dark-coloured version.",
    );
    const navy = logoLegibility(flat([14, 26, 34, 255]), "dark");
    expect(navy.hardToSee).toBe(true);
    expect(navy.warning).toContain("hard to see on a dark background");
  });

  it("is content with the same logos on the other ground", () => {
    expect(logoLegibility(flat([255, 255, 255, 255]), "dark")).toMatchObject({
      hardToSee: false,
      warning: null,
      visible: 1,
    });
    expect(logoLegibility(flat([14, 26, 34, 255]), "light").hardToSee).toBe(
      false,
    );
  });

  it("ignores what is transparent and counts a logo by what shows", () => {
    // Mostly clear, with a strong mark: fine. Entirely clear: nothing to see.
    const image = flat([0, 0, 0, 0]);
    image.data.set([200, 30, 30, 255], 0);
    expect(logoLegibility(image, "light").hardToSee).toBe(false);
    expect(logoLegibility(flat([0, 0, 0, 0]), "light").warning).toMatch(
      /empty/,
    );
    // A faint, mostly transparent white mark on white does not stand out.
    expect(logoLegibility(flat([255, 255, 255, 40]), "light").hardToSee).toBe(
      true,
    );
  });
});

describe("a wallet's cards with their clubs' marks", () => {
  it("puts the club's colour and square logo on its card, and leaves the rest alone", () => {
    const cards = [
      { id: "club-1", club: { name: "Tide Club" } },
      { id: "club-2", club: { name: "Other Club" } },
    ];
    const [first, second] = withClubIdentities(
      cards,
      [
        {
          organizationId: "club-1",
          color: "#F4E9D0",
          logos: {
            "square-light": logo("sl", {
              vectorUrl: "https://media.test/sl.svg",
            }),
          },
        },
      ],
      "native",
    );
    expect(first?.club).toEqual({
      name: "Tide Club",
      color: "#F4E9D0",
      logo: "https://media.test/sl.png",
      tile: null,
      source: "logo",
    });
    expect(second).toBe(cards[1]);
  });

  it("keeps the monogram, on the club's colour, for a club with no logo", () => {
    const [card] = withClubIdentities(
      [{ id: "club-1", club: { name: "Tide Club" } }],
      [{ organizationId: "club-1", color: "#102030", logos: {} }],
    );
    expect(card?.club).toEqual({ name: "Tide Club", color: "#102030" });
  });
});

describe("a logo that would vanish on a ground", () => {
  const pale = logo("pale", { tone: "light" });

  it("is passed over for one that reads, and used when it is all the club has", () => {
    // A pale horizontal logo for dark grounds, and a square one on its own ground.
    const set: ClubLogoSet = {
      "wide-dark": pale,
      "square-light": logo("tile", { backing: "dark" }),
    };
    expect(from(set, "wide", "dark")).toBe("wide-dark");
    expect(from(set, "wide", "light")).toBe("square-light");
    expect(clubWordmark(set, "light")).toBeNull();
    expect(clubWordmark(set, "dark")?.url).toBe(pale.url);
    // Alone, it is still better than nothing; the page header keeps the mark and name.
    expect(from({ "wide-dark": pale }, "wide", "light")).toBe("wide-dark");
    expect(clubWordmark({ "wide-dark": pale }, "light")).toBeNull();
    // Its own slot is the club's decision.
    expect(clubWordmark({ "wide-light": pale }, "light")?.url).toBe(pale.url);
  });

  it("reads a logo's tone from what is visible of it", () => {
    const flat = (rgba: readonly number[]) => {
      const data = new Uint8Array(16 * 4);
      for (let at = 0; at < data.length; at += 4) data.set(rgba, at);
      return { data };
    };
    expect(logoTone(flat([244, 242, 236, 255]))).toBe("light");
    expect(logoTone(flat([14, 26, 34, 255]))).toBe("dark");
    expect(logoTone(flat([31, 111, 120, 255]))).toBe("mixed");
    expect(logoTone(flat([0, 0, 0, 0]))).toBe("mixed");
  });
});
