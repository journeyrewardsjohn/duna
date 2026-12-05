import type { MomentsMoment } from "@duna/api";

/**
 * How the Player web app presents a moment (docs/product/moments.md,
 * docs/design/celebrations.md). Pure, so the rules are tested once:
 * a loss or a finished season is quiet (no dust), a place from 4th down is a
 * clean chip, and the powder is a puff, a burst or a full bloom.
 */
export type MomentPresentation = {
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
  return {
    mark: QUIET_KINDS.has(moment.kind) ? "step-back" : "rally",
    powderPx: base && moment.lift ? Math.round(base * 1.25) : base,
    colours: club,
    medal: Boolean(moment.medal),
    share: moment.share,
  };
}

/** The one moment to show now: the newest, never one already shown here. */
export function nextMoment(
  moments: readonly MomentsMoment[],
  shown: ReadonlySet<string>,
): MomentsMoment | undefined {
  return moments.find((moment) => !shown.has(moment.key));
}
