import type { MomentsCard } from "@duna/api";
import {
  medalWords,
  POWDER_STILL,
  toShareCard,
  type ShareCard,
  type ShareCardFormat,
  type ShareCardLook,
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
  // The team leads the card (`momentCardLook`), so it is not repeated here.
  const detail = [card.event, card.division, card.dateLabel]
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

/**
 * Who the moment belongs to, as the snapshot names them: the team's name on
 * fours and sixes, or the owner with the partners the server named
 * ("Mara Lewis / Jo Park", `team` on the snapshot). An older snapshot has
 * only its sides: the owner's own side is read then. A partner the snapshot
 * leaves out (not named in public) stays out, and a junior is already first
 * name and initial.
 */
export function momentCardTeam(card: MomentsCard): string | undefined {
  if (card.team) return card.team;
  const own = card.sides?.[0];
  if (!own) return undefined;
  if (own.name) return own.name;
  const names = own.people.map((person) => person.name).filter(Boolean);
  return names.length ? names.join(" / ") : undefined;
}

const KICKER: Partial<Record<MomentsCard["kind"], string>> = {
  "match-won": "Match won",
  "match-lost": "Match played",
  "first-match": "First match",
  advanced: "Through to the next round",
  "league-won": "League champions",
  "season-over": "Season complete",
  "team-made": "Made the team",
  "membership-joined": "New member",
  "rating-milestone": "Sand Rating milestone",
};

/**
 * The line above the name: the place in words, or what happened. When the
 * snapshot names no team the headline is a sentence that already says what
 * happened ("Mara Lewis joined ..."), so only a place it does not mention is
 * added above it.
 */
export function momentCardKicker(card: MomentsCard): string | undefined {
  const named = momentCardTeam(card) !== undefined;
  if (card.medal) {
    return named || !card.headline.includes(card.medal.label)
      ? medalWords(card.medal.place, card.medal.shared)
      : undefined;
  }
  return named ? KICKER[card.kind] : undefined;
}

/**
 * How the card is dressed, from the snapshot alone: the club's colour and
 * monogram, the team in large type, the place in words. `clubLogo` is the
 * club's own logo once the server has fetched it (`club.logoUrl` on the
 * snapshot, see the card routes); without it the tile is the monogram on the
 * club's colour.
 */
export function momentCardLook(
  card: MomentsCard,
  clubLogo?: string,
): ShareCardLook {
  const team = momentCardTeam(card);
  return {
    ...(card.club?.colour ? { clubColour: card.club.colour } : {}),
    ...(card.club?.monogram ? { clubMonogram: card.club.monogram } : {}),
    ...(clubLogo ? { clubLogo } : {}),
    ...(team ? { team } : {}),
    ...(momentCardKicker(card) ? { kicker: momentCardKicker(card) } : {}),
    ...(card.medal?.shared ? { shared: true } : {}),
  };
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

/**
 * The link preview's video (`og:video`): the same bloom, drawn at the link
 * card's own size, then resting on the card. `frames` are drawn `sourceFps`
 * apart and blended up to `fps`; `restSeconds` holds the finished card.
 */
export const MOMENT_VIDEO = {
  width: 1200,
  height: 630,
  frames: 24,
  sourceFps: 10,
  fps: 30,
  restSeconds: 1.2,
} as const;
