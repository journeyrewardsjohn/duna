/**
 * The limits of the club brand tools, in one place
 * (docs/product/club-brand.md lists the same numbers).
 */
export const brandLimits = {
  /** A logo file as uploaded. Fits one request to Duna Hosting. */
  logoMaxBytes: 4_000_000,
  svgMaxBytes: 512_000,
  logoMinEdge: 64,
  logoMaxEdge: 4_096,
  /** The cropped masters the crop tool sends, and their largest size. */
  squareMaster: 1_024,
  wideMaster: { width: 1_200, height: 300 },
  masterMaxBytes: 1_800_000,
  /** The sizes Duna makes from the masters (width in px). */
  squareSizes: [512, 256, 128, 64],
  wideSizes: [800, 400],
  /** Inspiration media for a card background. */
  inspirationMax: 3,
  inspirationImageMaxBytes: 15_000_000,
  inspirationVideoMaxBytes: 50_000_000,
  promptMaxLength: 400,
  /** Card backgrounds a club may ask for in one calendar month (UTC). */
  monthlyGenerations: 10,
  /** A result larger than this is refused, not stored. */
  loopMaxBytes: 12_000_000,
  posterMaxBytes: 6_000_000,
  /** A finished video a club adds itself. */
  ownLoopSeconds: { min: 3, max: 30 },
  ownLoopMinWidth: 640,
  /** Width over height: wide enough to fill a card with little cropped. */
  ownLoopShape: { min: 1.3, max: 2 },
  /** A request the service has not finished after this long fails. */
  generationTimeoutMs: 20 * 60_000,
  /** Long enough for light to rise and fade slowly inside one loop. */
  loopSeconds: 10,
  /** Writing the club's concept; after this the fallback is used. */
  conceptTimeoutMs: 20_000,
} as const;

/** The card's shape (ISO/IEC 7810 ID-1), as docs/design/wallet.md defines it. */
export const CARD_ASPECT_RATIO = 1.586;
