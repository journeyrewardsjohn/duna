/**
 * A club's published membership card background (a short looping video with
 * its poster and still) and the one rule for when the loop may play. Web and
 * native share this, so a card behaves the same on both
 * (docs/product/club-brand.md, "On the card").
 */
import {
  CARD_TEXT_CONTRAST,
  type CardArtSource,
  type CardContrast,
} from "./wallet";

/**
 * On a cellular connection a loop larger than this never downloads by
 * itself: the card shows its poster. 1.5 MB.
 */
export const CARD_LOOP_CELLULAR_CAP_BYTES = 1_500_000;

/** What the API returns for a club with a published background. */
export interface PublishedCardBackground {
  readonly organizationId: string;
  /** H.264 `.mp4`, muted, a few seconds, seamless. */
  readonly loopUrl: string;
  readonly loopBytes: number;
  /** The loop's first frame; always shown first. */
  readonly posterUrl: string;
  /** Shown instead of the loop when the person prefers reduced motion. */
  readonly stillUrl: string;
  /** The scrim measured on the poster, when it could be read. */
  readonly contrast?: CardContrast | null;
}

export interface CardLoopConditions {
  /** Only the selected card moves. */
  readonly selected: boolean;
  /** On screen (and the app or tab in front). */
  readonly visible: boolean;
  readonly reducedMotion: boolean;
  /** Low Power Mode, or a battery under 20 % that is not charging. */
  readonly lowPower: boolean;
  /** Data saver / Low Data Mode. */
  readonly dataSaver: boolean;
  readonly cellular: boolean;
  readonly loopBytes?: number | null;
}

export type CardLoopHold =
  | "no-loop"
  | "reduced-motion"
  | "not-selected"
  | "off-screen"
  | "low-power"
  | "data-saver"
  | "cellular-cap";

export interface CardLoopDecision {
  /** Mount and play the loop. */
  readonly play: boolean;
  /** Which image sits under (or instead of) the loop. */
  readonly image: "poster" | "still";
  /** Why the loop is not playing, for tests and support. */
  readonly hold?: CardLoopHold;
}

/**
 * Whether a card's loop plays. The poster always shows first; under reduced
 * motion the still replaces it and nothing ever moves. A loop of unknown
 * size counts as over the cellular cap.
 */
export function cardLoopDecision(
  hasLoop: boolean,
  conditions: CardLoopConditions,
): CardLoopDecision {
  const hold = (reason: CardLoopHold): CardLoopDecision => ({
    play: false,
    image: reason === "reduced-motion" ? "still" : "poster",
    hold: reason,
  });
  if (conditions.reducedMotion) return hold("reduced-motion");
  if (!hasLoop) return hold("no-loop");
  if (!conditions.selected) return hold("not-selected");
  if (!conditions.visible) return hold("off-screen");
  if (conditions.lowPower) return hold("low-power");
  if (conditions.dataSaver) return hold("data-saver");
  if (
    conditions.cellular &&
    !(
      typeof conditions.loopBytes === "number" &&
      conditions.loopBytes > 0 &&
      conditions.loopBytes <= CARD_LOOP_CELLULAR_CAP_BYTES
    )
  )
    return hold("cellular-cap");
  return { play: true, image: "poster" };
}

const HEX = /^#[0-9a-f]{6}$/i;
/** A scrim is never weaker than this once stored, nor stronger than the card's cap. */
const SCRIM_FLOOR = 0.12;
const SCRIM_CAP = 0.93;
const scrimStrength = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(SCRIM_CAP, Math.max(SCRIM_FLOOR, value))
    : fallback;

/**
 * A stored scrim read back as a `CardContrast`, or null when it is not one.
 * Nothing stored is trusted: every number is clamped and the scrim can only
 * get stronger than a floor, never vanish.
 */
export function storedCardContrast(value: unknown): CardContrast | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const text = record.text;
  if (text !== "salt" && text !== "night") return null;
  if (typeof record.scrim !== "string" || !HEX.test(record.scrim)) return null;
  if (typeof record.glow !== "string" || !HEX.test(record.glow)) return null;
  const ratio =
    typeof record.ratio === "number" && Number.isFinite(record.ratio)
      ? Math.min(21, Math.max(1, record.ratio))
      : CARD_TEXT_CONTRAST;
  return {
    text,
    scrim: record.scrim,
    glow: record.glow,
    top: scrimStrength(record.top, 0.72),
    bottom: scrimStrength(record.bottom, 0.78),
    ratio,
  };
}

/**
 * The scrim for a generated background when nothing could be measured: Salt
 * type over a strong Night Court scrim, which is legible on any footage.
 */
export const UNMEASURED_CARD_CONTRAST: CardContrast = {
  text: "salt",
  scrim: "#0e1a22",
  glow: "#0e1a22",
  top: 0.72,
  bottom: 0.78,
  ratio: CARD_TEXT_CONTRAST,
};

/** The card's art and scrim for a published background. */
export function publishedCardArt(background: PublishedCardBackground): {
  readonly art: Extract<CardArtSource, { source: "upload" }>;
  readonly contrast: CardContrast;
} {
  return {
    art: {
      source: "upload",
      poster: background.posterUrl,
      still: background.stillUrl,
      loop: { mp4: background.loopUrl, bytes: background.loopBytes },
    },
    contrast:
      storedCardContrast(background.contrast) ?? UNMEASURED_CARD_CONTRAST,
  };
}

/**
 * Cards with their club's published background in place of the assigned
 * art. Cards of clubs without one keep today's art untouched.
 */
export function withPublishedBackgrounds<
  T extends { readonly id: string; readonly art?: CardArtSource },
>(
  cards: readonly T[],
  backgrounds: readonly PublishedCardBackground[],
  organizationOf: (card: T) => string = (card) => card.id,
): (T & { readonly contrast?: CardContrast })[] {
  const byClub = new Map(backgrounds.map((b) => [b.organizationId, b]));
  return cards.map((card) => {
    const background = byClub.get(organizationOf(card));
    return background ? { ...card, ...publishedCardArt(background) } : card;
  });
}
