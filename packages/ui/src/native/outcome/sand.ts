/**
 * One throw of sand, pure: where each grain starts, how it flies and when it
 * is gone. The grains leave the mark, travel up and out, fall under gravity
 * and fade; nothing bounces, and a grain never comes back once it has faded.
 * Seeded, so the same throw draws the same way (and tests can read it).
 */

export interface SandGrain {
  /** Milliseconds after the throw before this grain leaves. */
  readonly delay: number;
  /** How long it is visible, in milliseconds. */
  readonly life: number;
  /** Diameter in points. */
  readonly size: number;
  /** Index into the palette. */
  readonly tone: number;
  /** Sampled path: progress 0..1 to offset in points and opacity. */
  readonly input: readonly number[];
  readonly x: readonly number[];
  readonly y: readonly number[];
  readonly opacity: readonly number[];
}

/** Gravity, points per second squared (the board's 640 / 2). */
const GRAVITY = 320;
/** Air drag on the sideways travel. */
const DRAG = 0.18;
/** Samples along each path (the native driver interpolates between them). */
const SAMPLES = 8;

/** A small deterministic generator (mulberry32). */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * `count` grains thrown from one point, `scale` sizing the throw to the
 * mark (1 at a 96 pt mark). Opacity only ever falls after the first sample,
 * and the vertical speed only ever increases downward: no bounce.
 */
export function sandThrow(
  count: number,
  {
    seed = 7,
    scale = 1,
  }: { readonly seed?: number; readonly scale?: number } = {},
): readonly SandGrain[] {
  const random = seeded(seed);
  return Array.from({ length: count }, (_, index) => {
    // Up and out: -145° to +5° from the horizontal, mostly upward.
    const angle = ((-90 + (random() * 150 - 55)) * Math.PI) / 180;
    const speed = (150 + random() * 300) * scale;
    const vx = Math.cos(angle) * speed;
    const vy = Math.sin(angle) * speed;
    const life = 1100 + random() * 900;
    const delay = random() * 160;
    const size = (1.6 + random() * 3.4) * Math.max(0.6, scale);
    const input: number[] = [];
    const x: number[] = [];
    const y: number[] = [];
    const opacity: number[] = [];
    for (let step = 0; step <= SAMPLES; step += 1) {
      const k = step / SAMPLES;
      const s = (k * life) / 1000;
      input.push(k);
      x.push(round(vx * s * (1 - DRAG * s)));
      y.push(round(vy * s + GRAVITY * scale * s * s));
      opacity.push(round((1 - k * k) * 0.95));
    }
    return { delay, life, size, tone: index % 4, input, x, y, opacity };
  });
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
