import { describe, expect, it } from "vitest";
import {
  allowanceLine,
  clampCrop,
  draftLogoSet,
  isUntouched,
  rescueGround,
  defaultCrop,
  logoFileProblem,
  logoPlacement,
  logoShapes,
} from "./logo-crop";

describe("where a logo sits in a shape", () => {
  it("fits the whole logo inside the padded shape, centred", () => {
    const at = logoPlacement(
      { width: 400, height: 100 },
      logoShapes.square,
      defaultCrop,
    );
    expect(at.width).toBeCloseTo(1024 * 0.76);
    expect(at.height).toBeCloseTo(at.width / 4);
    expect(at.x + at.width / 2).toBeCloseTo(512);
    expect(at.y + at.height / 2).toBeCloseTo(512);
  });

  it("fills the wide shape by height for a square logo", () => {
    const at = logoPlacement(
      { width: 500, height: 500 },
      logoShapes.wide,
      defaultCrop,
    );
    expect(at.height).toBeCloseTo(300 * 0.76);
    expect(at.width).toBeCloseTo(at.height);
  });

  it("zooms about the centre and moves by a fraction of the shape", () => {
    const base = logoPlacement(
      { width: 100, height: 100 },
      logoShapes.square,
      defaultCrop,
    );
    const moved = logoPlacement(
      { width: 100, height: 100 },
      logoShapes.square,
      {
        zoom: 2,
        x: 0.25,
        y: -0.1,
      },
    );
    expect(moved.width).toBeCloseTo(base.width * 2);
    expect(moved.x + moved.width / 2).toBeCloseTo(512 + 256);
    expect(moved.y + moved.height / 2).toBeCloseTo(512 - 102.4);
  });

  it("keeps a crop within its limits", () => {
    expect(clampCrop({ zoom: 99, x: -4, y: Number.NaN })).toEqual({
      zoom: 3,
      x: -0.5,
      y: -0.5,
    });
  });
});

describe("a chosen logo file", () => {
  it("is checked for type and size before anything is sent", () => {
    expect(
      logoFileProblem({ type: "image/png", size: 20_000, name: "a.png" }),
    ).toBeUndefined();
    expect(
      logoFileProblem({ type: "", size: 20_000, name: "a.svg" }),
    ).toBeUndefined();
    expect(
      logoFileProblem({ type: "application/pdf", size: 1, name: "a.pdf" }),
    ).toMatch(/PNG, JPG, SVG or WebP/);
    expect(
      logoFileProblem({ type: "image/png", size: 4_000_001, name: "a.png" }),
    ).toMatch(/under 4 MB/);
    expect(
      logoFileProblem({ type: "image/svg+xml", size: 600_000, name: "a.svg" }),
    ).toMatch(/under 500 KB/);
  });
});

describe("a logo used as it came", () => {
  it("is untouched until it is moved or resized (an SVG then stays a vector)", () => {
    expect(isUntouched(defaultCrop)).toBe(true);
    expect(isUntouched({ ...defaultCrop, zoom: 1.2 })).toBe(false);
    expect(isUntouched({ ...defaultCrop, x: 0.01 })).toBe(false);
  });
});

describe("the set the previews resolve from", () => {
  it("is what would be saved: kept logos as they are, new ones as placed", () => {
    const kept = {
      url: "https://m.test/k.png",
      backing: "transparent",
    } as const;
    expect(
      draftLogoSet({
        "square-light": { kind: "saved", entry: kept },
        "wide-dark": {
          kind: "new",
          url: "data:image/png;base64,AA",
          backing: "light",
        },
      }),
    ).toEqual({
      "square-light": kept,
      "wide-dark": { url: "data:image/png;base64,AA", backing: "light" },
    });
    expect(draftLogoSet({})).toEqual({});
  });

  it("rescues a logo with the opposite ground", () => {
    expect(rescueGround("light")).toBe("dark");
    expect(rescueGround("dark")).toBe("light");
  });
});

describe("the allowance line", () => {
  it("says what is left of the month's allowance", () => {
    expect(allowanceLine({ left: 7, limit: 10 })).toBe(
      "7 of 10 left this month",
    );
    expect(allowanceLine({ left: 0, limit: 10 })).toBe(
      "0 of 10 left this month",
    );
  });
});
