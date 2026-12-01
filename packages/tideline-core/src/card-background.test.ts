import { describe, expect, it } from "vitest";
import {
  CARD_LOOP_CELLULAR_CAP_BYTES,
  cardLoopDecision,
  publishedCardArt,
  storedCardContrast,
  UNMEASURED_CARD_CONTRAST,
  withPublishedBackgrounds,
  type CardLoopConditions,
} from "./card-background";

const ideal: CardLoopConditions = {
  selected: true,
  visible: true,
  reducedMotion: false,
  lowPower: false,
  dataSaver: false,
  cellular: false,
  loopBytes: 400_000,
};

const background = {
  organizationId: "club-1",
  loopUrl: "https://media.example/loop.mp4",
  loopBytes: 640_000,
  posterUrl: "https://media.example/poster.png",
  stillUrl: "https://media.example/still.png",
};

describe("when a card's loop plays", () => {
  it("plays for the selected, visible card with nothing against it", () => {
    expect(cardLoopDecision(true, ideal)).toEqual({
      play: true,
      image: "poster",
    });
  });

  it("shows the still and never moves under reduced motion", () => {
    expect(cardLoopDecision(true, { ...ideal, reducedMotion: true })).toEqual({
      play: false,
      image: "still",
      hold: "reduced-motion",
    });
  });

  it.each([
    ["not-selected", { selected: false }],
    ["off-screen", { visible: false }],
    ["low-power", { lowPower: true }],
    ["data-saver", { dataSaver: true }],
  ] as const)("holds the poster when %s", (hold, change) => {
    expect(cardLoopDecision(true, { ...ideal, ...change })).toEqual({
      play: false,
      image: "poster",
      hold,
    });
  });

  it("plays on cellular only at or under the cap, and never at an unknown size", () => {
    const cellular = { ...ideal, cellular: true };
    expect(
      cardLoopDecision(true, {
        ...cellular,
        loopBytes: CARD_LOOP_CELLULAR_CAP_BYTES,
      }).play,
    ).toBe(true);
    expect(
      cardLoopDecision(true, {
        ...cellular,
        loopBytes: CARD_LOOP_CELLULAR_CAP_BYTES + 1,
      }),
    ).toMatchObject({ play: false, hold: "cellular-cap", image: "poster" });
    expect(
      cardLoopDecision(true, { ...cellular, loopBytes: undefined }).hold,
    ).toBe("cellular-cap");
    expect(CARD_LOOP_CELLULAR_CAP_BYTES).toBe(1_500_000);
  });

  it("has nothing to play without a loop", () => {
    expect(cardLoopDecision(false, ideal).hold).toBe("no-loop");
  });
});

describe("a stored scrim", () => {
  it("is read back clamped, and refused when it is not a scrim", () => {
    expect(
      storedCardContrast({
        text: "salt",
        scrim: "#102030",
        glow: "#405060",
        top: 0,
        bottom: 4,
        ratio: 99,
      }),
    ).toEqual({
      text: "salt",
      scrim: "#102030",
      glow: "#405060",
      top: 0.12,
      bottom: 0.93,
      ratio: 21,
    });
    expect(storedCardContrast({ text: "pink", scrim: "#102030" })).toBeNull();
    expect(storedCardContrast({ text: "salt", scrim: "red" })).toBeNull();
    expect(storedCardContrast(null)).toBeNull();
  });
});

describe("a published background on a card", () => {
  it("becomes upload art with its still, loop size and a strong default scrim", () => {
    expect(publishedCardArt(background)).toEqual({
      art: {
        source: "upload",
        poster: background.posterUrl,
        still: background.stillUrl,
        loop: { mp4: background.loopUrl, bytes: 640_000 },
      },
      contrast: UNMEASURED_CARD_CONTRAST,
    });
  });

  it("replaces only that club's art; other clubs keep today's", () => {
    const cards = [
      { id: "club-1", art: { source: "set", key: "golden-dune" } as const },
      { id: "club-2", art: { source: "set", key: "ocean-teal" } as const },
    ];
    const [first, second] = withPublishedBackgrounds(cards, [background]);
    expect(first?.art).toMatchObject({ source: "upload" });
    expect(second).toBe(cards[1]);
  });
});
