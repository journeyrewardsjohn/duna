import type { MomentsMoment } from "@duna/api";

/**
 * How the Player web app presents a moment (docs/product/moments.md,
 * docs/design/celebrations.md). Pure, so the rules are tested once:
 * a loss or a finished season is quiet (no dust), a place from 4th down is a
 * clean chip, and the powder is a puff, a burst or a full bloom.
 */
/**
 * What a full-screen moment's ground crosses to from Night court: Golden
 * hour for a win, silver or bronze for those medals, the club's own colour
 * for a membership, Tide for a loss; `night` stays where it is.
 */
export type MomentGround =
  "golden" | "silver" | "bronze" | "club" | "tide" | "night";

export type MomentPresentation = {
  /**
   * `screen`: the moment takes the whole viewport (a burst, a bloom, and the
   * quiet full-screen ones: a loss, a finished season, a place without a
   * medal). `note`: a small card in the corner (a puff).
   */
  readonly layer: "screen" | "note";
  readonly ground: MomentGround;
  /** The powder's gradient. Never Solar. */
  readonly powderTone: "golden" | "tide" | "salt";
  /** The mark's behaviour: a rally for a win, a step back for a loss. */
  readonly mark: "rally" | "step-back";
  /** The cloud's square in px; 0 for no cloud. */
  readonly powderPx: number;
  /** A club's colours for the cloud (club moments). Never Solar. */
  readonly colours?: readonly string[];
  readonly medal: boolean;
  readonly share: "lead" | "quiet" | "none";
};

const QUIET_KINDS = new Set<MomentsMoment["kind"]>([
  "match-lost",
  "season-over",
]);
/** Wins that keep the Night court ground: the next thing matters more. */
const NIGHT_KINDS = new Set<MomentsMoment["kind"]>([
  "advanced",
  "rating-milestone",
]);
const POWDER_PX = { none: 0, puff: 180, burst: 320, bloom: 440 } as const;
const SOLAR = "#f2542d";

export function presentMoment(moment: MomentsMoment): MomentPresentation {
  const quiet = QUIET_KINDS.has(moment.kind) || moment.size === "none";
  const base = quiet ? 0 : POWDER_PX[moment.size];
  const colour = moment.organization?.colour?.toLowerCase();
  const club =
    moment.kind === "membership-joined" && colour && colour !== SOLAR
      ? ([colour, "#d9c3a0", "#f4f2ec"] as const)
      : undefined;
  const metal = moment.medal?.metal;
  const ground: MomentGround = quiet
    ? "tide"
    : metal === "silver" || metal === "bronze"
      ? metal
      : club
        ? "club"
        : NIGHT_KINDS.has(moment.kind)
          ? "night"
          : "golden";
  return {
    layer: moment.size === "puff" ? "note" : "screen",
    ground,
    powderTone:
      ground === "silver" ? "salt" : ground === "night" ? "tide" : "golden",
    mark: quiet ? "step-back" : "rally",
    powderPx: base && moment.lift ? Math.round(base * 1.25) : base,
    colours: club,
    medal: Boolean(moment.medal),
    share: moment.share,
  };
}

/**
 * The whole level a moment marks (`rating-milestone:whole:5` is 5), or null.
 * A level-up is celebrated by the RatingRing itself, where the rating is
 * shown (Home, a result, Results, Profile), so the layer leaves it alone and
 * it never plays twice.
 */
export function ringLevel(moment: Pick<MomentsMoment, "key">): number | null {
  const whole = /^rating-milestone:whole:(\d{1,2})$/.exec(moment.key)?.[1];
  return whole ? Number(whole) : null;
}

/** The one moment to show now: the newest, never one already shown here. */
export function nextMoment(
  moments: readonly MomentsMoment[],
  shown: ReadonlySet<string>,
): MomentsMoment | undefined {
  return moments.find(
    (moment) => !shown.has(moment.key) && ringLevel(moment) === null,
  );
}

/** A level the ring celebrates: the highest unseen one, and every key it settles. */
export interface RingLevelUp {
  readonly moment: MomentsMoment;
  readonly level: number;
  /** Every unseen whole-level key: one celebration marks them all seen. */
  readonly keys: readonly string[];
}

/**
 * The level-up the ring plays, from the server's pending moments (the
 * once-only ledger, `moment_views`): the highest whole level not seen yet.
 * Two levels crossed in one stretch are one celebration, of the higher.
 */
export function ringLevelUp(
  moments: readonly MomentsMoment[],
  shown: ReadonlySet<string> = new Set(),
): RingLevelUp | null {
  const levels = moments
    .filter((moment) => !shown.has(moment.key))
    .flatMap((moment) => {
      const level = ringLevel(moment);
      return level === null ? [] : [{ moment, level }];
    })
    .sort((left, right) => right.level - left.level);
  const top = levels[0];
  return top ? { ...top, keys: levels.map((entry) => entry.moment.key) } : null;
}
