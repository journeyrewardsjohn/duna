/**
 * The throw of sand an outcome may carry: one volley that leaves the mark,
 * arcs, falls and fades. Pure planning and stepping so it can be tested
 * without a canvas; `OutcomeMoment` draws it.
 */

export interface SandGrain {
  /** When the grain leaves the mark, ms after the throw starts. */
  readonly startMs: number;
  /** Velocity in px per second (negative y is up). */
  readonly vx: number;
  readonly vy: number;
  /** How long the grain lives, ms. */
  readonly lifeMs: number;
  /** Radius, px. */
  readonly radius: number;
  /** Index into the palette. */
  readonly colour: number;
}

export interface SandPlan {
  readonly grains: readonly SandGrain[];
  /** When the last grain has faded, ms after the throw starts. */
  readonly endsAtMs: number;
}

/** Gravity in px per second squared at scale 1. */
export const SAND_GRAVITY = 640;

/**
 * Plans one throw: `count` grains fanned upward (−145° to −5°, so most go
 * up and to the side), each living 1.1 to 2 s. `scale` follows the mark's
 * size (1 for a 76 px mark). `random` is injectable for tests.
 */
export function planSand({
  count = 46,
  scale = 1,
  colours = 4,
  random = Math.random,
}: {
  readonly count?: number;
  readonly scale?: number;
  readonly colours?: number;
  readonly random?: () => number;
} = {}): SandPlan {
  const grains: SandGrain[] = [];
  let endsAtMs = 0;
  for (let index = 0; index < count; index += 1) {
    const angle = ((-90 + (random() * 140 - 55)) * Math.PI) / 180;
    const speed = (150 + random() * 300) * scale;
    const grain: SandGrain = {
      startMs: random() * 160,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      lifeMs: 1100 + random() * 900,
      radius: (0.8 + random() * 1.7) * Math.max(0.75, Math.min(scale, 1.5)),
      colour: index % Math.max(1, colours),
    };
    endsAtMs = Math.max(endsAtMs, grain.startMs + grain.lifeMs);
    grains.push(grain);
  }
  return { grains, endsAtMs };
}

export interface SandPoint {
  readonly x: number;
  readonly y: number;
  /** 0 to 1: full at the start, gone at the end of the grain's life. */
  readonly alpha: number;
}

/**
 * Where a grain is `elapsedMs` after the throw began, relative to the point
 * it left from; `null` before it leaves and after it has faded.
 */
export function sandPoint(
  grain: SandGrain,
  elapsedMs: number,
  scale = 1,
): SandPoint | null {
  const t = elapsedMs - grain.startMs;
  if (t < 0 || t > grain.lifeMs) return null;
  const seconds = t / 1000;
  const progress = t / grain.lifeMs;
  return {
    // Air slows the sideways drift a little; gravity pulls it down.
    x: grain.vx * seconds * (1 - 0.18 * seconds),
    y: grain.vy * seconds + 0.5 * SAND_GRAVITY * scale * seconds * seconds,
    alpha: (1 - progress * progress) * 0.95,
  };
}
