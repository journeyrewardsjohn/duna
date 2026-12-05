/**
 * Celebration core: the pure parts of Duna's celebration moments, shared by
 * web (`@duna/ui/tideline`) and native (`@duna/ui/native/outcome`):
 *
 * - the powder burst (a coloured cloud that blooms, drifts and dissipates),
 * - places and medals (gold, silver, bronze for 1st to 3rd, quiet below),
 * - the share card's privacy rules (no money, no health, juniors as first
 *   name and initial with no rating and no photo),
 * - the member number count-up.
 *
 * No DOM, no React Native: everything here is planned and stepped by pure
 * functions so it can be tested and drawn by either platform.
 * Rules: docs/design/celebrations.md.
 */

// ---------------------------------------------------------------- powder

/** Which of Duna's gradients the powder is thrown in. */
export type PowderTone = "golden" | "tide" | "salt";

/**
 * Token names per tone, in palette order. Golden hour is the default (Dune,
 * Hardwood, pale dune, Salt); Tide is the Night court blues with a little
 * Dune; Salt is the quiet one for light grounds. Solar is never in powder:
 * it is for live only.
 */
export const POWDER_TONES: Record<PowderTone, readonly string[]> = {
  golden: ["brand-dune", "brand-hardwood", "dune-200", "brand-salt"],
  tide: ["tide-300", "tide-400", "brand-dune", "brand-salt"],
  salt: ["dune-300", "dune-500", "hardwood-200", "brand-dune"],
};

/** One puff of the cloud: a soft disc that blooms out, drifts and fades. */
export interface PowderPuff {
  /** When it leaves the centre, ms after the burst starts. */
  readonly delay: number;
  /** How long it lives, ms. */
  readonly life: number;
  /** Direction it drifts, radians (0 is right, negative is up). */
  readonly angle: number;
  /** How far its centre travels by the end, px at scale 1. */
  readonly distance: number;
  /** How far it floats up on top of that (powder hangs, then lifts). */
  readonly lift: number;
  /** Radius when it leaves, and when it has bloomed, px at scale 1. */
  readonly from: number;
  readonly to: number;
  /** Peak opacity (0..1). */
  readonly peak: number;
  /** Index into the tone's palette. */
  readonly tone: number;
}

/** One speck of fine dust thrown with the cloud. */
export interface PowderSpeck {
  readonly delay: number;
  readonly life: number;
  readonly vx: number;
  readonly vy: number;
  readonly radius: number;
  readonly tone: number;
}

export interface PowderPlan {
  readonly puffs: readonly PowderPuff[];
  readonly specks: readonly PowderSpeck[];
  /** When the last puff and speck are gone, ms after the burst starts. */
  readonly endsAtMs: number;
}

export interface PowderPoint {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  /** 0..1. */
  readonly alpha: number;
}

/** The burst's beats. With `OutcomeMoment` it starts on the rally (620 ms). */
export const POWDER_TIMING = {
  /** Puffs leave over this window, so the cloud swells rather than pops. */
  spread: 260,
  /** Shortest and longest puff life. */
  lifeMin: 1700,
  lifeMax: 2500,
  /** Where a still frame (reduced motion) is taken, as a fraction of life. */
  stillAt: 0.38,
} as const;

/** Fine dust falls a little: px/s² at scale 1 (well under sand's 640). */
export const POWDER_DUST_FALL = 90;

/** A small deterministic generator (mulberry32), so a burst draws the same. */
export function seededRandom(seed: number): () => number {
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
 * Plans one burst: `puffs` soft clouds fanned all the way round (a little
 * more upward than down), each blooming from a small disc to several times
 * its size, plus `specks` of fine dust. `scale` is 1 for a cloud about 240
 * px across. `tones` is the palette length.
 */
export function planPowder({
  puffs = 12,
  specks = 34,
  scale = 1,
  tones = 4,
  seed = 11,
  random = seededRandom(seed),
}: {
  readonly puffs?: number;
  readonly specks?: number;
  readonly scale?: number;
  readonly tones?: number;
  readonly seed?: number;
  readonly random?: () => number;
} = {}): PowderPlan {
  const plannedPuffs: PowderPuff[] = [];
  const plannedSpecks: PowderSpeck[] = [];
  let endsAtMs = 0;
  const palette = Math.max(1, tones);
  for (let index = 0; index < puffs; index += 1) {
    // Evenly round the circle with jitter, so the cloud has no hole.
    const base = (index / Math.max(1, puffs)) * Math.PI * 2;
    const angle = base + (random() - 0.5) * 0.9 - Math.PI / 2;
    const life =
      POWDER_TIMING.lifeMin +
      random() * (POWDER_TIMING.lifeMax - POWDER_TIMING.lifeMin);
    const puff: PowderPuff = {
      delay: random() * POWDER_TIMING.spread,
      life,
      angle,
      distance: (55 + random() * 75) * scale,
      lift: (10 + random() * 26) * scale,
      from: (10 + random() * 8) * scale,
      to: (56 + random() * 40) * scale,
      peak: 0.62 + random() * 0.28,
      tone: index % palette,
    };
    endsAtMs = Math.max(endsAtMs, puff.delay + puff.life);
    plannedPuffs.push(puff);
  }
  for (let index = 0; index < specks; index += 1) {
    const angle = random() * Math.PI * 2;
    const speed = (60 + random() * 150) * scale;
    const speck: PowderSpeck = {
      delay: random() * POWDER_TIMING.spread,
      life: 1100 + random() * 900,
      vx: Math.cos(angle) * speed,
      // A little more up than down.
      vy: Math.sin(angle) * speed - 40 * scale,
      radius: (0.7 + random() * 1.4) * Math.max(0.75, Math.min(scale, 1.6)),
      tone: (index + 1) % palette,
    };
    endsAtMs = Math.max(endsAtMs, speck.delay + speck.life);
    plannedSpecks.push(speck);
  }
  return { puffs: plannedPuffs, specks: plannedSpecks, endsAtMs };
}

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

/**
 * A puff `elapsedMs` after the burst began, relative to the centre; `null`
 * before it leaves and after it is gone. It blooms fast and slows (powder in
 * air), comes in over the first eighth of its life and dissipates slowly.
 * It only ever grows: nothing shrinks back or bounces.
 */
export function puffAt(
  puff: PowderPuff,
  elapsedMs: number,
): PowderPoint | null {
  const t = elapsedMs - puff.delay;
  if (t < 0 || t > puff.life) return null;
  return puffAtProgress(puff, t / puff.life);
}

/** The same at a fraction (0..1) of the puff's own life. */
export function puffAtProgress(
  puff: PowderPuff,
  progress: number,
): PowderPoint {
  const p = Math.min(1, Math.max(0, progress));
  const travel = easeOutCubic(p);
  const fadeIn = Math.min(1, p / 0.12);
  const fadeOut = (1 - p) ** 1.6;
  return {
    x: Math.cos(puff.angle) * puff.distance * travel,
    y: Math.sin(puff.angle) * puff.distance * travel - puff.lift * p,
    radius: puff.from + (puff.to - puff.from) * travel,
    alpha: puff.peak * fadeIn * fadeOut,
  };
}

/** A speck `elapsedMs` after the burst began; `null` outside its life. */
export function speckAt(
  speck: PowderSpeck,
  elapsedMs: number,
  scale = 1,
): PowderPoint | null {
  const t = elapsedMs - speck.delay;
  if (t < 0 || t > speck.life) return null;
  const seconds = t / 1000;
  const progress = t / speck.life;
  return {
    // Air slows it quickly; the fine dust settles only a little.
    x: speck.vx * seconds * (1 - 0.3 * seconds),
    y:
      speck.vy * seconds * (1 - 0.3 * seconds) +
      0.5 * POWDER_DUST_FALL * scale * seconds * seconds,
    radius: speck.radius,
    alpha: (1 - progress * progress) * 0.9,
  };
}

/**
 * A puff's path sampled for a native driver: `samples + 1` stops of
 * progress, offset, scale (radius over `from`) and opacity.
 */
export function puffPath(puff: PowderPuff, samples = 8) {
  const input: number[] = [];
  const x: number[] = [];
  const y: number[] = [];
  const scale: number[] = [];
  const opacity: number[] = [];
  for (let step = 0; step <= samples; step += 1) {
    const k = step / samples;
    const point = puffAtProgress(puff, k);
    input.push(k);
    x.push(round(point.x));
    y.push(round(point.y));
    scale.push(round(point.radius / puff.from));
    opacity.push(round(point.alpha));
  }
  return { input, x, y, scale, opacity } as const;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

// ---------------------------------------------------------------- places

export type Medal = "gold" | "silver" | "bronze";

/** Gold, silver or bronze for 1st to 3rd; `null` from 4th down. */
export function medalFor(place: number): Medal | null {
  if (place === 1) return "gold";
  if (place === 2) return "silver";
  if (place === 3) return "bronze";
  return null;
}

/** 1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st, 102nd. */
export function ordinal(place: number): string {
  const n = Math.trunc(place);
  const lastTwo = n % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

/** The words a screen reader says for a place, with the medal when there is one. */
export function placeWords(place: number, final: boolean): string {
  const medal = final ? medalFor(place) : null;
  const words = `${ordinal(place)} place`;
  if (!final) return `${words}, not final yet`;
  return medal ? `${words}, ${medal} medal` : words;
}

export interface Placing {
  readonly place: number;
  /** A team, a pair or a player: the words that lead. */
  readonly name: string;
  /** One line under the name (a club, a record). Never money or health data. */
  readonly detail?: string;
  /** Marks the viewer's own team. */
  readonly yours?: boolean;
}

export interface PlacingRow extends Placing {
  /** Shared with another placing ("T-5th"). */
  readonly tied: boolean;
}

/**
 * Splits placings into the podium (1st to 3rd, shown 2nd, 1st, 3rd so gold
 * stands in the middle) and the rows below (4th down, in order). Ties keep
 * their place and are marked. When results are not final there is no
 * podium: every placing is a row, so no medal can show early.
 */
export function arrangePlacings(
  placings: readonly Placing[],
  final: boolean,
): {
  readonly podium: readonly PlacingRow[];
  readonly rows: readonly PlacingRow[];
} {
  const counts = new Map<number, number>();
  for (const placing of placings)
    counts.set(placing.place, (counts.get(placing.place) ?? 0) + 1);
  const sorted = [...placings]
    .sort((a, b) => a.place - b.place)
    .map((placing) => ({
      ...placing,
      tied: (counts.get(placing.place) ?? 0) > 1,
    }));
  if (!final) return { podium: [], rows: sorted };
  const top = sorted.filter((row) => row.place <= 3);
  const order = [2, 1, 3];
  const podium = order.flatMap((place) =>
    top.filter((row) => row.place === place),
  );
  return { podium, rows: sorted.filter((row) => row.place > 3) };
}

/** "T-5th" for a tie, "5th" otherwise. */
export function placeLabel(row: {
  readonly place: number;
  readonly tied?: boolean;
}) {
  return `${row.tied ? "T-" : ""}${ordinal(row.place)}`;
}

// ---------------------------------------------------------------- count-up

/** How long a member number takes to count up, ms. */
export const COUNT_UP_MS = 1400;

/**
 * The number shown `elapsedMs` into a count-up to `target`, easing out so
 * the last digits settle slowly. Starts from `from` (default: about 40
 * below, never below 1), so a large number still reads as a count.
 */
export function countUpValue(
  target: number,
  elapsedMs: number,
  {
    duration = COUNT_UP_MS,
    from,
  }: { readonly duration?: number; readonly from?: number } = {},
): number {
  const start = from ?? Math.max(1, target - 40);
  if (elapsedMs <= 0) return start;
  if (elapsedMs >= duration) return target;
  const k = easeOutCubic(elapsedMs / duration);
  return Math.round(start + (target - start) * k);
}

/** A member number as the card shows it: "No. 0142" (at least four digits). */
export function memberNumberText(value: number, digits = 4): string {
  return `No. ${String(Math.max(0, Math.trunc(value))).padStart(digits, "0")}`;
}

// ---------------------------------------------------------------- share card

/** The moments a share card is drawn for. */
export type ShareMoment =
  | "match-won"
  | "match-lost"
  | "placed"
  | "league-won"
  | "team-made"
  | "membership"
  | "rating-up"
  | "booking";

export const SHARE_MOMENTS: readonly ShareMoment[] = [
  "match-won",
  "match-lost",
  "placed",
  "league-won",
  "team-made",
  "membership",
  "rating-up",
  "booking",
];

export interface SharePerson {
  /** Full name as the app holds it; a junior's is cut to first name + initial. */
  readonly name: string;
  readonly junior?: boolean;
  /** A rating, shown only when `showRating` is on and the person is not a junior. */
  readonly rating?: number;
}

/** What a screen hands the share card. Built from confirmed results only. */
export interface ShareCardInput {
  readonly moment: ShareMoment;
  /** The headline ("Won the final", "Made the team"). */
  readonly title: string;
  /** The club the moment belongs to: it leads the card. */
  readonly club?: string;
  /** Up to two sides (a pair, a 4v4 or 6v6 team). */
  readonly sides?: readonly {
    readonly name?: string;
    readonly people: readonly SharePerson[];
  }[];
  /** "21-17, 21-19". */
  readonly score?: string;
  /** For `placed` and `league-won`: 1, 2, 3 ... */
  readonly place?: number;
  /** One line of context ("Coed AA · Hermosa Open"). */
  readonly detail?: string;
  /** For `membership`. */
  readonly memberNumber?: number;
  /** Off by default (board decision). */
  readonly showRating?: boolean;
}

/** The card as drawn: only what is safe to put on a public image. */
export interface ShareCard {
  readonly moment: ShareMoment;
  readonly title: string;
  readonly club?: string;
  readonly sides: readonly {
    readonly name?: string;
    readonly people: readonly {
      readonly name: string;
      readonly rating?: number;
    }[];
  }[];
  readonly score?: string;
  readonly place?: number;
  readonly detail?: string;
  readonly memberNumber?: number;
}

/** Currency signs, codes and amounts: never on a card. */
const MONEY =
  /[$€£¥₹]|\b(?:usd|eur|gbp|aud|cad)\b|\b\d+(?:[.,]\d{2})\b|\b(?:paid|price|refund|credit(?:s)?|balance|fee)\b/i;
/** Health and body words: never on a card. */
const HEALTH =
  /\b(?:injur(?:y|ed|ies)|concussion|medical|health|heart ?rate|hrv|sleep|weight|bmi|illness|sick|allerg(?:y|ies)|readiness|strain|recovery)\b/i;

const MAX_TEXT = {
  title: 64,
  club: 48,
  detail: 72,
  side: 40,
  name: 40,
} as const;

function clean(value: string | undefined, length: number): string | undefined {
  const text = value?.replace(/\s+/g, " ").trim().slice(0, length);
  if (!text) return undefined;
  if (MONEY.test(text) || HEALTH.test(text)) return undefined;
  return text;
}

/** "Maya Ortega-Lim" to "Maya O." for a junior. */
export function juniorName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  const [first, ...rest] = parts;
  const last = rest.at(-1);
  return last ? `${first} ${last[0]!.toUpperCase()}.` : first!;
}

/**
 * Applies the card rules: money and health words are dropped (the whole
 * field, not a word of it), juniors become first name + initial with no
 * rating, ratings show only when asked for, at most two sides of six, and
 * every text is trimmed to fit. A score must look like a score. The card
 * never carries a photo: there is no field for one.
 */
export function toShareCard(input: ShareCardInput): ShareCard {
  const title =
    clean(input.title, MAX_TEXT.title) ?? defaultTitle(input.moment);
  const sides = (input.sides ?? []).slice(0, 2).map((side) => ({
    name: clean(side.name, MAX_TEXT.side),
    people: side.people.slice(0, 6).flatMap((person) => {
      const raw = person.junior ? juniorName(person.name) : person.name;
      const name = clean(raw, MAX_TEXT.name);
      if (!name) return [];
      const rating =
        input.showRating && !person.junior && Number.isFinite(person.rating)
          ? Math.round(person.rating! * 10) / 10
          : undefined;
      return [rating === undefined ? { name } : { name, rating }];
    }),
  }));
  const score =
    input.score && /^[\d\s,–-]{1,40}$/.test(input.score.trim())
      ? input.score.trim()
      : undefined;
  const place =
    input.place &&
    Number.isInteger(input.place) &&
    input.place > 0 &&
    input.place < 1000
      ? input.place
      : undefined;
  const memberNumber =
    input.moment === "membership" &&
    input.memberNumber &&
    Number.isInteger(input.memberNumber) &&
    input.memberNumber > 0
      ? input.memberNumber
      : undefined;
  return {
    moment: input.moment,
    title,
    club: clean(input.club, MAX_TEXT.club),
    sides: sides.filter((side) => side.people.length > 0 || side.name),
    score,
    place,
    detail: clean(input.detail, MAX_TEXT.detail),
    memberNumber,
  };
}

function defaultTitle(moment: ShareMoment): string {
  switch (moment) {
    case "match-won":
      return "Won.";
    case "match-lost":
      return "Played it out.";
    case "placed":
      return "On the podium.";
    case "league-won":
      return "League champions.";
    case "team-made":
      return "Made the team.";
    case "membership":
      return "Member.";
    case "rating-up":
      return "Rating up.";
    case "booking":
      return "Booked.";
  }
}

/**
 * The card as query parameters for the image route
 * (`/api/og/share?...`). Juniors are already cut before this point, so the
 * URL itself never carries a junior's full name.
 */
export function shareCardQuery(
  card: ShareCard,
  format: "story" | "link" = "story",
): string {
  const params = new URLSearchParams();
  params.set("m", card.moment);
  params.set("t", card.title);
  if (card.club) params.set("c", card.club);
  if (card.detail) params.set("d", card.detail);
  if (card.score) params.set("s", card.score);
  if (card.place) params.set("p", String(card.place));
  if (card.memberNumber) params.set("n", String(card.memberNumber));
  card.sides.forEach((side, index) => {
    if (side.name) params.set(`s${index}`, side.name);
    params.set(
      `p${index}`,
      side.people
        .map((person) =>
          person.rating === undefined
            ? person.name.replaceAll("|", " ").replaceAll("~", " ")
            : `${person.name.replaceAll("|", " ").replaceAll("~", " ")}~${person.rating}`,
        )
        .join("|"),
    );
  });
  if (format === "link") params.set("f", "link");
  return params.toString();
}

/**
 * Reads the query back into a card and runs the rules again, so a
 * hand-made URL cannot put money, health words or a long text on an image.
 * People in a URL carry no junior flag, so a rating only survives when it
 * was already on the card.
 */
export function parseShareCard(params: URLSearchParams): {
  readonly card: ShareCard;
  readonly format: "story" | "link";
} {
  const requested = params.get("m");
  const moment = (SHARE_MOMENTS as readonly string[]).includes(requested ?? "")
    ? (requested as ShareMoment)
    : "match-won";
  const sides = [0, 1].flatMap((index) => {
    const people = params.get(`p${index}`);
    const name = params.get(`s${index}`) ?? undefined;
    if (!people && !name) return [];
    return [
      {
        name,
        people: (people ?? "")
          .split("|")
          .filter(Boolean)
          .map((entry) => {
            const [personName, rating] = entry.split("~");
            return {
              name: personName ?? "",
              rating: rating === undefined ? undefined : Number(rating),
            };
          }),
      },
    ];
  });
  const showRating = sides.some((side) =>
    side.people.some((person) => person.rating !== undefined),
  );
  const number = (key: string) => {
    const value = Number(params.get(key));
    return Number.isFinite(value) && value > 0 ? value : undefined;
  };
  return {
    card: toShareCard({
      moment,
      title: params.get("t") ?? "",
      club: params.get("c") ?? undefined,
      detail: params.get("d") ?? undefined,
      score: params.get("s") ?? undefined,
      place: number("p"),
      memberNumber: number("n"),
      sides,
      showRating,
    }),
    format: params.get("f") === "link" ? "link" : "story",
  };
}

/**
 * Whether a moment leads with sharing (a primary action) or keeps it quiet
 * (an icon). Losses keep it quiet; bookings and purchases offer none, since
 * money stays off cards (board decision).
 */
export function shareEmphasis(moment: ShareMoment): "lead" | "quiet" | "none" {
  if (moment === "booking") return "none";
  if (moment === "match-lost") return "quiet";
  return "lead";
}
