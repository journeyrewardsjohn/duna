import {
  confidenceBand,
  type AnalysisConfidenceBand,
  type CourtDimensions,
  type CourtObservationState,
  type VolleyballContactKind,
} from "./video-analysis";

/**
 * Where each ball landed, one point per ball, for the shot placement map.
 *
 * A landing is drawn only where the video or a person put it. The shot comes
 * from the landing itself or from the last contact of the same rally just
 * before it; with neither, the ball is "unlabelled", never guessed.
 */
export type PlacementShot =
  "attack" | "serve" | "block" | "free-ball" | "other" | "unlabelled";

export type PlacementCall = "in" | "out";

export interface ShotLanding {
  readonly id: string;
  readonly sessionTimeUs: number;
  readonly xMeters: number;
  readonly yMeters: number;
  readonly shot: PlacementShot;
  readonly call: PlacementCall;
  readonly confidence: AnalysisConfidenceBand;
}

export interface PlacementEvent {
  readonly id: string;
  readonly eventType: string;
  readonly sessionTimeUs: number;
  readonly confidence?: number;
  readonly source?: "human" | "model" | "watch" | "system";
  readonly courtPoint?: {
    readonly xMeters: number;
    readonly yMeters: number;
    readonly observed: CourtObservationState;
  };
  readonly payload: {
    readonly rallyId?: string;
    readonly contactKind?: VolleyballContactKind;
  };
}

/** How far outside the lines a ball can land and still be drawn. */
export const OUT_MARGIN_METERS = 3;
/** The longest a ball is in the air between the last touch and the floor. */
const MAX_FLIGHT_US = 5_000_000;

export const PLACEMENT_SHOT_LABELS: Readonly<Record<PlacementShot, string>> = {
  attack: "Attack",
  serve: "Serve",
  block: "Block",
  "free-ball": "Free ball",
  other: "Other touch",
  unlabelled: "Not labelled",
};

function shotFor(kind: VolleyballContactKind | undefined): PlacementShot {
  switch (kind) {
    case undefined:
      return "unlabelled";
    case "attack":
    case "serve":
    case "block":
    case "free-ball":
      return kind;
    default:
      return "other";
  }
}

export function buildShotLandings(input: {
  readonly court: CourtDimensions;
  readonly events: readonly PlacementEvent[];
}): readonly ShotLanding[] {
  const { widthMeters, lengthMeters } = input.court;
  const ordered = [...input.events].sort(
    (left, right) => left.sessionTimeUs - right.sessionTimeUs,
  );
  const lastContact = new Map<string, PlacementEvent>();
  const landings: ShotLanding[] = [];
  for (const event of ordered) {
    const rallyId = event.payload.rallyId;
    if (event.eventType === "ball-contact" && rallyId) {
      lastContact.set(rallyId, event);
      continue;
    }
    if (event.eventType !== "ball-landing" || !event.courtPoint) continue;
    const { observed, xMeters, yMeters } = event.courtPoint;
    if (
      observed !== "visible" ||
      !Number.isFinite(xMeters) ||
      !Number.isFinite(yMeters) ||
      xMeters < -OUT_MARGIN_METERS ||
      xMeters > widthMeters + OUT_MARGIN_METERS ||
      yMeters < -OUT_MARGIN_METERS ||
      yMeters > lengthMeters + OUT_MARGIN_METERS
    ) {
      continue;
    }
    const contact = rallyId ? lastContact.get(rallyId) : undefined;
    const kind =
      event.payload.contactKind ??
      (contact && event.sessionTimeUs - contact.sessionTimeUs <= MAX_FLIGHT_US
        ? contact.payload.contactKind
        : undefined);
    landings.push({
      id: event.id,
      sessionTimeUs: event.sessionTimeUs,
      xMeters,
      yMeters,
      shot: shotFor(kind),
      // A ball on the line is in.
      call:
        xMeters >= 0 &&
        xMeters <= widthMeters &&
        yMeters >= 0 &&
        yMeters <= lengthMeters
          ? "in"
          : "out",
      confidence: confidenceBand(event.confidence, event.source),
    });
  }
  return landings;
}

/** "far" is the top half of the canonical court, "near" the bottom half. */
export type CourtHalf = "far" | "near";

export interface PlacementShares {
  readonly inCount: number;
  readonly outCount: number;
  /** Whole percentages of the balls that landed in; each group adds to 100. */
  readonly across?: readonly [left: number, middle: number, right: number];
  readonly depth?: { readonly deep: number; readonly short: number };
}

/** Whole percentages that add up to exactly 100 (largest remainder). */
function wholeShares(counts: readonly number[]): number[] {
  const total = counts.reduce((sum, count) => sum + count, 0);
  const exact = counts.map((count) => (count / total) * 100);
  const shares = exact.map(Math.floor);
  let left = 100 - shares.reduce((sum, share) => sum + share, 0);
  const order = exact
    .map((value, index) => ({ index, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of order) {
    if (left <= 0) break;
    shares[index] = shares[index]! + 1;
    left -= 1;
  }
  return shares;
}

export function landingsInHalf(
  landings: readonly ShotLanding[],
  court: CourtDimensions,
  half: CourtHalf,
): readonly ShotLanding[] {
  const net = court.lengthMeters / 2;
  return landings.filter((landing) =>
    half === "far" ? landing.yMeters < net : landing.yMeters >= net,
  );
}

/**
 * The share of balls in each third across and in the deep and short halves of
 * one side. Out balls are counted but never in a share. Each side is
 * seen from above with its net at the bottom, so the near side is turned
 * round: its left is the far side's right.
 */
export function placementShares(
  landings: readonly ShotLanding[],
  court: CourtDimensions,
  half: CourtHalf,
): PlacementShares {
  const side = landingsInHalf(landings, court, half);
  const inside = side.filter((landing) => landing.call === "in");
  const outCount = side.length - inside.length;
  if (inside.length === 0) return { inCount: 0, outCount };
  const across = [0, 0, 0];
  const depth = [0, 0];
  for (const landing of inside) {
    const third = Math.min(
      2,
      Math.floor((landing.xMeters / court.widthMeters) * 3),
    );
    const drawn = half === "far" ? third : 2 - third;
    across[drawn] = across[drawn]! + 1;
    const fromNet = Math.abs(landing.yMeters - court.lengthMeters / 2);
    const zone = fromNet >= court.lengthMeters / 4 ? 0 : 1;
    depth[zone] = depth[zone]! + 1;
  }
  const [left, middle, right] = wholeShares(across);
  const [deep, short] = wholeShares(depth);
  return {
    inCount: inside.length,
    outCount,
    across: [left!, middle!, right!],
    depth: { deep: deep!, short: short! },
  };
}

/** The map in words, for screen readers and beside the picture. */
export function placementSummary(shares: PlacementShares): string {
  if (shares.inCount + shares.outCount === 0) {
    return "No ball landings on this side yet.";
  }
  const counts = `${shares.inCount} in, ${shares.outCount} out.`;
  if (!shares.across || !shares.depth) return counts;
  const [left, middle, right] = shares.across;
  return `${counts} ${left}% left, ${middle}% middle, ${right}% right. ${shares.depth.deep}% deep, ${shares.depth.short}% short.`;
}
