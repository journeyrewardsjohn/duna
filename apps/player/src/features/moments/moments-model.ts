/**
 * Moments on the Player (docs/product/moments.md, docs/design/
 * celebrations.md): what the server decided (`player.moments.pending`)
 * turned into what the phone draws. Pure: which stage a moment gets, how
 * much powder, whether it has the one haptic, what sharing offers, which
 * moment is next, and the medal shelf. The server decides what is a moment;
 * nothing here invents one, and a loss, a refund or a cancellation is never
 * given powder whatever arrives.
 */
import type { DunaApiClient } from "../../../mobile-api";

type Answer<T extends { query: (...args: never[]) => unknown }> = Awaited<
  ReturnType<T["query"]>
>;
type PlayerMoments = DunaApiClient["player"]["moments"];

/** One moment from `player.moments.pending`. */
export type Moment = Answer<PlayerMoments["pending"]>["moments"][number];
/** `player.moments.shelf`. */
export type MomentsShelf = Answer<PlayerMoments["shelf"]>;
export type MomentSubject = Moment["subject"];
export type PowderAmount = "puff" | "burst" | "bloom";
export type Metal = "gold" | "silver" | "bronze";

/** Small confirmations: drawn where they happen, never by the host. */
export const EVERYDAY_KINDS = [
  "checked-in",
  "booking-confirmed",
  "credits-added",
  "team-complete",
  "pick-won",
  "first-film",
] as const;
export type EverydayKind = (typeof EVERYDAY_KINDS)[number];

/** The subject type the server gives each everyday kind. */
export const EVERYDAY_SUBJECT: Record<EverydayKind, MomentSubject["type"]> = {
  "checked-in": "session",
  "booking-confirmed": "booking",
  "credits-added": "credits",
  "team-complete": "team",
  "pick-won": "pick",
  "first-film": "video",
};

/** Staff kinds belong to Duna Pro; the Player never draws them. */
const STAFF_KINDS: readonly string[] = [
  "session-filled",
  "first-paid-booking",
  "event-published",
  "tournament-finished",
  "player-rating-milestone",
];

/** Never given powder or a haptic, whatever size arrives. */
const NEVER_CELEBRATED: readonly string[] = ["match-lost", "season-over"];

export const isEveryday = (kind: string): kind is EverydayKind =>
  (EVERYDAY_KINDS as readonly string[]).includes(kind);

/** The key the server gives an everyday moment. */
export function everydayKey(kind: EverydayKind, id: string): string {
  return `${kind}:${id}`;
}

/**
 * `rally`: the mark builds with powder (a win, advancing, a streak, a first
 * match, a program finished, a team made, a league won).
 * `step-back`: quiet, no dust, the one useful next thing (a loss, a season
 * over).
 * `medal`: gold, silver or bronze landing, with powder.
 * `place`: a clean place chip from 4th down, no dust.
 * `rating`: a bloom with the number landing.
 * `membership`: the club's card in the club's colour.
 * `puff`: an everyday confirmation.
 */
export type MomentStage =
  "rally" | "step-back" | "medal" | "place" | "rating" | "membership" | "puff";

export interface MomentPowder {
  readonly amount: PowderAmount;
  /** The larger throw: an upset, a comeback, a deciding set. */
  readonly lift: boolean;
  /** Duna's gradient, unless the club's colour leads. */
  readonly tone: "golden" | "tide";
  /** The club's colour, when the moment is the club's. */
  readonly clubColour?: string;
}

export interface MomentPlan {
  readonly stage: MomentStage;
  /** Null: no dust at all. */
  readonly powder: MomentPowder | null;
  /** The one strong haptic, at the bloom. Never on a puff or a quiet one. */
  readonly haptic: boolean;
  readonly share: "lead" | "quiet" | "none";
  /** Why a win is lifted, in words. */
  readonly reason?: string;
  readonly medal?: {
    readonly metal: Metal | null;
    readonly place: number;
    /** "1st", "3rd, shared". */
    readonly label: string;
    readonly marks: readonly string[];
  };
  /** The prize the club already publishes beside the place. */
  readonly prize?: string;
  /** The number that lands on a rating milestone ("4.0"). */
  readonly number?: string;
  readonly next?: { readonly label: string; readonly href?: string };
}

const REASONS: Record<string, string> = {
  upset: "An upset",
  comeback: "A comeback",
  "deciding-set": "Won in the deciding set",
};

/** "An upset · A comeback". */
export function reasonWords(reasons: readonly string[]): string | undefined {
  const words = reasons.flatMap((reason) =>
    REASONS[reason] ? [REASONS[reason]] : [],
  );
  return words.length > 0 ? words.join(" · ") : undefined;
}

/** The number a whole-number rating milestone lands on ("4.0"). */
export function ratingNumber(moment: Pick<Moment, "key" | "title" | "detail">) {
  const whole = /^rating-milestone:whole:(\d{1,2})$/.exec(moment.key);
  if (whole?.[1]) return `${whole[1]}.0`;
  const said = /(\d{1,2}\.\d{1,2})/.exec(`${moment.title} ${moment.detail}`);
  return said?.[1];
}

const powderAmount = (size: Moment["size"]): PowderAmount | null =>
  size === "puff" || size === "burst" || size === "bloom" ? size : null;

/**
 * What the phone draws for a moment; `null` when it is not the Player's to
 * draw (a staff kind).
 */
export function momentPlan(moment: Moment): MomentPlan | null {
  if (STAFF_KINDS.includes(moment.kind)) return null;
  const share = moment.share;
  const next = moment.next ? { next: moment.next } : {};
  const clubColour = moment.organization?.colour ?? moment.tone;
  const club = clubColour ? { clubColour } : {};

  if (NEVER_CELEBRATED.includes(moment.kind)) {
    return { stage: "step-back", powder: null, haptic: false, share, ...next };
  }
  if (isEveryday(moment.kind)) {
    return {
      stage: "puff",
      powder: { amount: "puff", lift: false, tone: "golden" },
      haptic: false,
      share: "none",
    };
  }
  if (moment.medal) {
    const medal = {
      metal: moment.medal.metal,
      place: moment.medal.place,
      label: moment.medal.label,
      marks: moment.medal.marks,
    };
    const prize = moment.prize ? { prize: moment.prize.label } : {};
    if (!medal.metal) {
      // 4th down: the place and what was earned, no dust.
      return {
        stage: "place",
        powder: null,
        haptic: false,
        share,
        medal,
        ...prize,
        ...next,
      };
    }
    return {
      stage: "medal",
      // A division win blooms; the rest of the podium bursts.
      powder: {
        amount: medal.metal === "gold" ? "bloom" : "burst",
        lift: false,
        tone: "golden",
      },
      haptic: true,
      share,
      medal,
      ...prize,
      ...next,
    };
  }
  const amount = powderAmount(moment.size);
  if (moment.kind === "membership-joined") {
    return {
      stage: "membership",
      powder: {
        amount: amount ?? "burst",
        lift: false,
        tone: "golden",
        ...club,
      },
      haptic: true,
      share,
      ...next,
    };
  }
  if (moment.kind === "rating-milestone") {
    const number = ratingNumber(moment);
    return {
      stage: "rating",
      powder: { amount: "bloom", lift: false, tone: "tide" },
      haptic: true,
      share,
      ...(number ? { number } : {}),
      ...next,
    };
  }
  if (!amount) {
    // The server sent no powder: a quiet card, whatever the kind.
    return { stage: "step-back", powder: null, haptic: false, share, ...next };
  }
  const reason = moment.lift ? reasonWords(moment.reasons) : undefined;
  return {
    stage: "rally",
    powder: { amount, lift: moment.lift, tone: "golden", ...club },
    haptic: amount !== "puff",
    share,
    ...(reason ? { reason } : {}),
    ...next,
  };
}

/** Where a big moment's ground lands (the Duna Outcomes board). */
export type MomentGroundTone =
  "night" | "golden" | "tide" | "silver" | "bronze" | "club";

/**
 * Burst and bloom moments, and the quiet ones (a loss, a season over, a
 * place from 4th down), take the whole screen. Only a puff stays small.
 */
export function takesScreen(plan: MomentPlan): boolean {
  return plan.stage !== "puff" && plan.powder?.amount !== "puff";
}

/**
 * The ground a moment crosses to from Night court: Golden hour for a win,
 * the silver and bronze grounds for those medals, the club's colour for a
 * membership or a team, Tide for a loss. `night` stays where it started.
 */
export function momentGround(kind: string, plan: MomentPlan): MomentGroundTone {
  if (plan.stage === "step-back" || plan.stage === "place") return "tide";
  if (plan.stage === "medal") {
    const metal = plan.medal?.metal;
    return metal === "silver" || metal === "bronze" ? metal : "golden";
  }
  if (plan.stage === "membership")
    return plan.powder?.clubColour ? "club" : "golden";
  if (plan.stage === "rating" || kind === "advanced") return "night";
  if (kind === "team-made") return plan.powder?.clubColour ? "club" : "tide";
  return "golden";
}

/**
 * The square a full-screen cloud is thrown in, pt: wider than the window so
 * the powder reaches every edge. A bloom is the largest; a lifted win is the
 * larger throw of a burst. Capped so a large iPad draws no more than a
 * phone twice over.
 */
export function bloomReach(
  window: { readonly width: number; readonly height: number },
  powder: Pick<MomentPowder, "amount" | "lift">,
): number {
  const long = Math.max(window.width, window.height);
  const reach = powder.amount === "bloom" ? 1.3 : powder.lift ? 1.18 : 1.05;
  return Math.round(Math.min(long * reach, 1280));
}

/**
 * Kinds the server works out from real data today (docs/product/
 * moments.md, "What comes from real data"). The rest exist in the demo club
 * only, so a share link for one cannot be made outside a preview build.
 */
const DEMO_ONLY_KINDS: readonly string[] = [
  "advanced",
  "league-won",
  "season-over",
  "team-made",
];

/** Whether a screen may offer to share a moment of this kind itself. */
export function canOfferShare(kind: string, mode: "preview" | "live"): boolean {
  return mode === "preview" || !DEMO_ONLY_KINDS.includes(kind);
}

/** The key of the team reveal's moment. */
export function teamMadeKey(teamId: string): string {
  return `team-made:${teamId}`;
}

/** Reduced motion and Low Power Mode both get the still gradient wash. */
export function stillFor(input: {
  readonly reduceMotion: boolean;
  readonly lowPower: boolean;
}): boolean {
  return input.reduceMotion || input.lowPower;
}

/**
 * The whole level a moment marks (`rating-milestone:whole:5` is 5), or null.
 * A level-up is celebrated by the RatingRing itself where the rating shows
 * (Home, the Duna Rating, a result), so the host never lays it over the app.
 */
export function ringLevel(moment: Pick<Moment, "key">): number | null {
  const whole = /^rating-milestone:whole:(\d{1,2})$/.exec(moment.key)?.[1];
  return whole ? Number(whole) : null;
}

/** A level the ring celebrates: the highest unseen one and every key it settles. */
export interface RingLevelUp {
  readonly level: number;
  readonly moment: Moment;
  readonly keys: readonly string[];
}

/**
 * The level-up the ring plays: the highest whole level in the server's
 * pending moments (the once-only `moment_views` ledger) that this device has
 * not shown. Two levels crossed in one stretch are one celebration.
 */
export function ringLevelUp(
  pending: readonly Moment[],
  seen: ReadonlySet<string>,
): RingLevelUp | null {
  const levels = pending
    .filter((moment) => !seen.has(moment.key))
    .flatMap((moment) => {
      const level = ringLevel(moment);
      return level === null ? [] : [{ moment, level }];
    })
    .sort((left, right) => right.level - left.level);
  const top = levels[0];
  return top ? { ...top, keys: levels.map((entry) => entry.moment.key) } : null;
}

/**
 * The newest moment the host may present: not seen on this device, not an
 * everyday puff (those are drawn where they happen), not a level-up (the
 * ring plays those) and one the Player draws. Once presented it is seen, so
 * it never comes back.
 */
export function nextMoment(
  pending: readonly Moment[],
  seen: ReadonlySet<string>,
): Moment | undefined {
  return [...pending]
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))
    .find(
      (moment) =>
        !seen.has(moment.key) &&
        !isEveryday(moment.kind) &&
        ringLevel(moment) === null &&
        momentPlan(moment) !== null,
    );
}

// --- The device's own record of what was shown --------------------------------

/** How many keys the device keeps (the server keeps them all). */
export const SEEN_LIMIT = 400;

export function parseKeys(stored: string | null): string[] {
  if (!stored) return [];
  try {
    const parsed = JSON.parse(stored) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

/** Adds keys, newest last, dropping the oldest past the limit. */
export function withKeys(
  current: readonly string[],
  added: readonly string[],
  limit = SEEN_LIMIT,
): string[] {
  const next = current.filter((key) => !added.includes(key));
  next.push(...new Set(added));
  return next.slice(Math.max(0, next.length - limit));
}

// --- Sharing ---------------------------------------------------------------

export type ShareActionKey = "link" | "image" | "animation" | "stop";
export interface ShareAction {
  readonly key: ShareActionKey;
  readonly label: string;
  readonly summary: string;
}

/** What a moment's card offers before anything is made. */
export function shareEntry(
  share: "lead" | "quiet" | "none",
): "primary" | "icon" | "none" {
  return share === "lead" ? "primary" : share === "quiet" ? "icon" : "none";
}

/**
 * What the share sheet lists once the link exists. "Send the animation" is
 * left out when the moment has no cloud (the GIF answers 404), and the two
 * file actions when this phone cannot share a file (Android's system sheet
 * takes words only).
 */
export function shareActions(input: {
  readonly share: "lead" | "quiet" | "none";
  readonly hasLink: boolean;
  readonly animation: boolean;
  readonly files: boolean;
}): ShareAction[] {
  if (input.share === "none" || !input.hasLink) return [];
  return [
    {
      key: "link",
      label: "Share link",
      summary: "A page with your card",
    },
    ...(input.files
      ? [
          {
            key: "image",
            label: "Save image",
            summary: "The tall card, for Stories or your photos",
          } as const,
        ]
      : []),
    ...(input.files && input.animation
      ? [
          {
            key: "animation",
            label: "Send the animation",
            summary: "A short clip of the powder",
          } as const,
        ]
      : []),
    {
      key: "stop",
      label: "Stop sharing",
      summary: "The link stops working for everyone",
    },
  ];
}

/** The public page, the 9:16 image and the animation for a share token. */
export function shareUrls(origin: string, path: string) {
  const base = `${origin.replace(/\/+$/, "")}${path}`;
  return {
    page: base,
    story: `${base}/card?f=story`,
    square: `${base}/card?f=square`,
    animation: `${base}/card.gif`,
  } as const;
}

/** A file name for the cache: only the token's own safe characters. */
export function shareFileName(token: string, kind: "story" | "animation") {
  const safe = token.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64) || "moment";
  return `duna-${safe}.${kind === "story" ? "png" : "gif"}`;
}

/**
 * Which share toggles a moment offers. "Show my rating" only where the card
 * could carry one; "Hide opponents' names" only where there is another side.
 */
export function shareToggles(kind: string): {
  readonly rating: boolean;
  readonly opponents: boolean;
} {
  const match = ["match-won", "match-lost", "first-match"].includes(kind);
  return {
    rating: match || kind === "rating-milestone",
    opponents: match,
  };
}

/**
 * The keys a confirmed match's moment may have, in the order to try them:
 * its own win or loss, then "first match" (which stands in for it).
 */
export function resultShareKeys(matchId: string, won: boolean): string[] {
  return [
    `${won ? "match-won" : "match-lost"}:${matchId}`,
    `first-match:${matchId}`,
  ];
}

// --- The medal shelf -----------------------------------------------------------

export interface ShelfView {
  readonly counts: readonly {
    readonly metal: Metal;
    readonly count: number;
    readonly label: string;
  }[];
  readonly medals: readonly {
    readonly key: string;
    readonly metal: Metal;
    readonly place: number;
    readonly label: string;
    readonly title: string;
    readonly detail: string;
  }[];
  readonly accessibilityLabel: string;
}

const METALS: readonly Metal[] = ["gold", "silver", "bronze"];

/**
 * The profile's shelf: most recent first, a count per metal. `null` when the
 * profile is hidden from the viewer or there is nothing to show.
 */
export function shelfView(
  shelf: MomentsShelf | undefined,
  limit = 6,
): ShelfView | null {
  if (!shelf || !shelf.visible || shelf.medals.length === 0) return null;
  const date = new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "numeric",
  });
  const counts = METALS.map((metal) => ({
    metal,
    count: shelf.counts[metal],
    label: `${shelf.counts[metal]} ${metal}`,
  })).filter((entry) => entry.count > 0);
  const medals = [...shelf.medals]
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))
    .slice(0, limit)
    .map((medal) => ({
      key: medal.key,
      metal: medal.metal,
      place: medal.place,
      label: medal.label,
      title: [medal.event, medal.division].filter(Boolean).join(", "),
      detail: [medal.label, date.format(new Date(medal.occurredAt))].join(
        " · ",
      ),
    }));
  return {
    counts,
    medals,
    accessibilityLabel: `Medals: ${counts.map((entry) => entry.label).join(", ")}`,
  };
}
