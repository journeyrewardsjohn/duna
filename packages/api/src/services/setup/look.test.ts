import { describe, expect, it, vi } from "vitest";
import type { LookChoices, LookPick } from "./assistants";
import { chooseLook, type SmallCopy } from "./look";
import { namesClub, outsideFacts, outsidePages } from "./outside";
import type { SetupReaderPage } from "./reader";
import { brandingFacts } from "./validate";

const site = "https://harbor.example.com";
const page: SetupReaderPage = {
  finalUrl: `${site}/`,
  markdown: "",
  links: [],
  branding: { logo: `${site}/sponsor.png`, icon: `${site}/icon.png` },
  media: {
    pictures: [
      { url: `${site}/logo.png`, as: "logo", alt: "Harbor" },
      { url: "https://10.0.0.1/logo.png", as: "logo" },
      { url: `${site}/tiny.jpg`, as: "photo" },
      { url: `${site}/match.jpg`, as: "photo" },
    ],
    videos: [`${site}/film.mp4`],
    colors: ["#F2C14E"],
    stylesheets: [],
  },
};
const copy = (colors: string[] = []): SmallCopy => ({
  dataUrl: "data:image/jpeg;base64,",
  width: 900,
  height: 600,
  colors,
});
const draw = async (url: string) =>
  url.endsWith("tiny.jpg")
    ? undefined
    : copy(url.endsWith("/logo.png") ? ["#0B5D7A"] : []);

const choose = async (answer: LookPick) => {
  const pick = vi.fn(async (choices: LookChoices) => (void choices, answer));
  const look = await chooseLook({ page, clubName: "Harbor", draw, pick });
  return { look, shown: pick.mock.calls[0]![0] };
};

describe("choosing the club's look", () => {
  it("shows only usable public pictures and maps the answer back", async () => {
    const { look, shown } = await choose({
      logo: 2,
      photo: 101,
      primary: "#0b5d7a",
      accent: "#F2C14E",
    });
    expect(shown.logos.map((logo) => logo.id)).toEqual([1, 2]);
    expect(shown.photos.map((photo) => photo.id)).toEqual([101]);
    expect(shown.colors).toEqual(["#0B5D7A", "#F2C14E"]);
    expect(look).toMatchObject({
      logo: `${site}/logo.png`,
      photo: `${site}/match.jpg`,
      video: `${site}/film.mp4`,
      colors: { primary: "#0B5D7A", accent: "#F2C14E" },
    });
    expect(brandingFacts(look, "/").map((fact) => fact.fieldKey)).toEqual([
      "identity.logo",
      "identity.photo",
      "identity.video",
      "identity.colors",
    ]);
  });

  it("proposes nothing that was not on a list", async () => {
    const { look } = await choose({
      logo: 40,
      photo: 7,
      primary: "#123456",
      accent: null,
    });
    expect(look?.logo).toBeUndefined();
    expect(look?.photo).toBeUndefined();
    expect(look?.colors).toBeUndefined();
  });

  it("says so when no picture can be drawn, instead of choosing blind", async () => {
    const pick = vi.fn();
    const broken = async () => {
      throw new Error("the image library did not load");
    };
    await expect(
      chooseLook({ page, clubName: "Harbor", draw: broken, pick }),
    ).rejects.toThrow("the image library did not load");
    expect(pick).not.toHaveBeenCalled();
  });
});

describe("pages of other sites", () => {
  it("takes one public page per site, never the club's own or a network", () => {
    expect(
      outsidePages(
        [
          `${site}/teams`,
          "https://www.instagram.com/harbor",
          "http://192.168.1.4/",
          "https://region.example.org/clubs/harbor",
          "https://region.example.org/clubs/other",
          "https://league.example.net/harbor",
        ],
        `${site}/`,
      ),
    ).toEqual([
      "https://region.example.org/clubs/harbor",
      "https://league.example.net/harbor",
    ]);
  });

  it("fills only teams and coaches, and says where they were found", () => {
    const fact = {
      category: "team" as const,
      mergeKey: "x",
      label: "16 Gold",
      value: {},
      quote: { page: "/clubs/harbor", text: "16 Gold" },
      confidence: "stated" as const,
      checks: [],
    };
    const facts = outsideFacts(
      [
        { ...fact, fieldKey: "team.squad" },
        { ...fact, category: "contact", fieldKey: "contact.phone" },
      ],
      "https://www.region.example.org/clubs/harbor",
    );
    expect(facts).toEqual([
      expect.objectContaining({
        fieldKey: "team.squad",
        confidence: "inferred",
        quote: { page: "region.example.org/clubs/harbor", text: "16 Gold" },
        checks: ["Found on region.example.org, not on your website"],
      }),
    ]);
  });

  it("belongs to the club only when it names it", () => {
    expect(
      namesClub("Clubs: *Harbor  Volleyball*, Bay", "Harbor Volleyball"),
    ).toBe(true);
    expect(namesClub("Clubs: Bay Volleyball", "Harbor Volleyball")).toBe(false);
  });
});
