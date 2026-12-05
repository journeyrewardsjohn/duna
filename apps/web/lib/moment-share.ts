import type { MomentsCard } from "@duna/api";
import {
  POWDER_STILL,
  toShareCard,
  type ShareCard,
  type ShareCardFormat,
  type ShareMoment,
} from "@duna/ui/tideline/share-card";

/**
 * A shared moment's card, from the snapshot the server saved
 * (`public.moments.share`, docs/product/moments.md). The snapshot is already
 * clean (juniors as first name and initial, no rating unless the person
 * turned it on, no money, no health data); `toShareCard` holds it to the
 * card rules once more before it is drawn.
 */
const DRAWN_AS: Partial<Record<MomentsCard["kind"], ShareMoment>> = {
  "match-won": "match-won",
  "first-match": "match-won",
  "match-lost": "match-lost",
  "division-won": "placed",
  placed: "placed",
  advanced: "placed",
  "season-over": "placed",
  "league-won": "league-won",
  "team-made": "team-made",
  "membership-joined": "membership",
  "rating-milestone": "rating-up",
};

/** Moments that are quiet: the card carries no powder cloud. */
const QUIET = new Set<MomentsCard["kind"]>(["match-lost", "season-over"]);

export const MOMENT_CARD_FORMATS = ["link", "square", "story"] as const;

export function momentCardFormat(value: string | null): ShareCardFormat {
  return (MOMENT_CARD_FORMATS as readonly string[]).includes(value ?? "")
    ? (value as ShareCardFormat)
    : "link";
}

export function momentShareCard(card: MomentsCard): ShareCard {
  const score = scoreLine(card);
  const detail = [card.event, card.division, card.team, card.dateLabel]
    .filter(Boolean)
    .join(" · ");
  const memberNumber = card.memberNumber
    ? Number.parseInt(card.memberNumber.replace(/\D/g, ""), 10)
    : undefined;
  return toShareCard({
    moment: DRAWN_AS[card.kind] ?? "match-won",
    title: card.headline,
    club: card.club?.name,
    sides: card.sides?.map((side) => ({
      name: side.name,
      people: side.people.map((person) => ({
        name: person.name,
        rating: person.rating,
      })),
    })),
    score,
    place: card.medal?.place,
    detail,
    memberNumber: Number.isFinite(memberNumber) ? memberNumber : undefined,
    showRating: card.sides?.some((side) =>
      side.people.some((person) => person.rating !== undefined),
    ),
  });
}

function scoreLine(card: MomentsCard): string | undefined {
  const [a, b] = card.sides ?? [];
  if (!a?.sets?.length || !b?.sets?.length) return undefined;
  return a.sets
    .map((points, set) => `${points}-${b.sets?.[set] ?? 0}`)
    .join(", ");
}

/** The cloud on a still card; undefined for the quiet moments. */
export function momentPowder(card: MomentsCard): number | undefined {
  if (QUIET.has(card.kind)) return undefined;
  if (card.medal && card.medal.metal === null) return undefined;
  return POWDER_STILL;
}

/** Solar is for live only: a club whose colour is Solar gets Duna's tones. */
export function momentTone(card: MomentsCard): string | undefined {
  const colour = card.club?.colour;
  return colour && colour.toUpperCase() !== "#F2542D" ? colour : undefined;
}

/** The animated card: frames, size and pace, small enough for messaging. */
export const MOMENT_ANIMATION = {
  width: 600,
  height: 315,
  frames: 18,
  frameMs: 110,
} as const;
