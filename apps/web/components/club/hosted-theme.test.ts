import { describe, expect, it } from "vitest";
import {
  hostedClubView,
  hostedHeadingFont,
  safeFontList,
  safeImageUrl,
} from "./hosted-theme";
import { type StorefrontTheme, UNPUBLISHED_THEME } from "./theme";

const published: StorefrontTheme = {
  ...UNPUBLISHED_THEME,
  palette: {
    ...UNPUBLISHED_THEME.palette,
    primary: "#1F4E79",
    canvas: "#FFFFFF",
    ink: "#111111",
  },
  typography: { heading: "Club Sans", body: "Club Sans" },
  fontLicenseConfirmed: true,
  safeFallbackFont: "Helvetica, Arial, sans-serif",
  brandDisplayName: "Beach Elite",
  logoUrl: "https://cdn.example/logo.svg",
  publishedAt: "2026-11-01T00:00:00.000Z",
};

describe("hostedClubView", () => {
  it("themes the hosted steps from the club's own published theme", () => {
    const view = hostedClubView(published, "Beach Elite Volleyball");
    expect(view).toMatchObject({
      name: "Beach Elite",
      logo: "https://cdn.example/logo.svg",
      themed: true,
    });
    expect(view.style["--club-fill"]).toBe("#1F4E79");
    expect(view.style["--hosted-ground"]).toBe("#FFFFFF");
    expect(view.style["--hosted-heading-font"]).toBe(
      '"Club Sans", "Helvetica", "Arial", sans-serif',
    );
  });

  it("falls back to the club name and Duna without a published theme", () => {
    expect(hostedClubView(UNPUBLISHED_THEME, "Beach Elite")).toEqual({
      name: "Beach Elite",
      themed: false,
      style: {},
    });
    expect(
      hostedClubView({ ...published, logoUrl: "javascript:alert(1)" }, "x")
        .logo,
    ).toBeUndefined();
  });

  it("uses only the safe fallback when the font licence is not confirmed", () => {
    expect(
      hostedHeadingFont({ ...published, fontLicenseConfirmed: false }),
    ).toBe('"Helvetica", "Arial", sans-serif');
    expect(safeFontList('Comic"; } body { x: y')).toBe(
      "Arial, Helvetica, sans-serif",
    );
  });

  it("keeps unreadable palettes on Salt and Night Court", () => {
    const view = hostedClubView(
      {
        ...published,
        palette: { ...published.palette, canvas: "#EEEEEE", ink: "#DDDDDD" },
      },
      "x",
    );
    expect(view.style["--hosted-ground"]).toBe("#F4F2EC");
  });

  it("loads only https or same-site images", () => {
    expect(safeImageUrl("/media/logo.png")).toBe("/media/logo.png");
    expect(safeImageUrl("//evil.example/x.png")).toBeUndefined();
    expect(safeImageUrl("http://cdn.example/x.png")).toBeUndefined();
  });
});
