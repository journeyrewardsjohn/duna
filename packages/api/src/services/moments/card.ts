/**
 * Moments: the share card. Built and cleaned here, on the server, from the
 * facts behind a moment; stored as a snapshot; the public page shows the
 * snapshot and nothing else (docs/product/moments.md, "Sharing").
 *
 * What can never be on a card: money, prices, credits, health data, a photo,
 * anyone's rating but the owner's own (and only when they ask), and the name
 * of anyone who is not already named in public.
 */
import {
  momentsCardSchema,
  type MomentsCard,
  type MomentsMoment,
  type MomentsShareOptions,
} from "../../contracts/moments";
import { momentsShareable } from "./rules";

export interface MomentsCardPerson {
  readonly givenName?: string;
  readonly familyName?: string;
  readonly displayName: string;
  readonly isMinor: boolean;
  /**
   * Already named in public: an adult with a public profile, or a player
   * named on a published event's own public pages.
   */
  readonly publiclyNamed: boolean;
}

export interface MomentsCardSideFacts {
  readonly teamName?: string;
  readonly won: boolean;
  readonly people: readonly MomentsCardPerson[];
  /** This side's points per set. */
  readonly sets: readonly number[];
}

/** Everything the card may draw on. The store fills this from the database. */
export interface MomentsCardFacts {
  /** The same object as the owner's entry in `sides`, when there are sides. */
  readonly owner: MomentsCardPerson;
  /** The result behind the moment is confirmed and final. */
  readonly confirmed: boolean;
  /** Players a side; above 2 the team name leads and no rating is shown. */
  readonly teamSize?: number;
  readonly event?: string;
  readonly division?: string;
  readonly team?: string;
  /**
   * The owner's partners, for a moment with no `sides` (a final place). With
   * `sides`, the partners are the rest of the owner's side.
   */
  readonly partners?: readonly MomentsCardPerson[];
  /** The club's square logo for a dark ground: an absolute https address. */
  readonly clubLogoUrl?: string;
  /** The owner's side first. */
  readonly sides?: readonly [MomentsCardSideFacts, MomentsCardSideFacts];
  readonly rating?: { readonly value: number; readonly delta?: number };
  readonly memberNumber?: string;
  readonly seePath: string;
}

export type MomentsShareRefusal =
  "not-shareable" | "not-confirmed" | "guardian-only";

/** Who is asking for the link, relative to the moment's owner. */
export type MomentsShareActor = "owner" | "guardian";

/**
 * May this link be made? A moment whose share is `none` never; an
 * unconfirmed result never; a junior's moment only by a verified guardian
 * (households has no "junior may share" setting, so it is guardian-only).
 */
export function momentsShareRefusal(input: {
  readonly moment: Pick<MomentsMoment, "share">;
  readonly facts: Pick<MomentsCardFacts, "owner" | "confirmed">;
  readonly actor: MomentsShareActor;
}): MomentsShareRefusal | undefined {
  if (!momentsShareable(input.moment)) return "not-shareable";
  if (!input.facts.confirmed) return "not-confirmed";
  if (input.facts.owner.isMinor && input.actor !== "guardian") {
    return "guardian-only";
  }
  return undefined;
}

function firstName(person: MomentsCardPerson): string {
  return (person.givenName ?? person.displayName.split(/\s+/)[0] ?? "").trim();
}
function lastName(person: MomentsCardPerson): string {
  if (person.familyName) return person.familyName.trim();
  const words = person.displayName.trim().split(/\s+/);
  return words.length > 1 ? (words.at(-1) ?? "") : "";
}

/** A junior is first name and last initial; an adult their display name. */
export function momentsCardName(person: MomentsCardPerson): string {
  if (!person.isMinor) return person.displayName.trim();
  const last = lastName(person);
  return `${firstName(person)}${last ? ` ${last[0]!.toUpperCase()}.` : ""}`.trim();
}

function dateLabel(occurredAt: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(occurredAt));
}

/** The kinds a pair earns together: the headline names both. */
const TOGETHER: ReadonlySet<MomentsMoment["kind"]> = new Set([
  "match-won",
  "match-lost",
  "division-won",
  "placed",
  "advanced",
  "league-won",
]);

function headline(
  moment: MomentsMoment,
  facts: MomentsCardFacts,
  who: string,
): string {
  // `facts.team` here is what the card shows: the team's name on fours and
  // sixes, or the owner with their named partners.
  const subject = facts.team ?? who;
  switch (moment.kind) {
    case "match-won":
      return `${subject} won`;
    case "match-lost":
      return `${subject} played`;
    case "division-won":
      return `${subject} won`;
    case "league-won":
      return `${subject} won the league`;
    case "placed":
      return `${subject} finished ${moment.medal?.label ?? "the event"}`;
    case "advanced":
      return `${subject} advanced`;
    case "rating-milestone":
      return facts.rating
        ? `${who} reached ${facts.rating.value.toFixed(2)}`
        : `${who} reached a rating milestone`;
    case "first-match":
      return `${who} played a first match`;
    case "streak":
      return `${who}: ${moment.title}`;
    case "program-finished":
      return `${who} finished a program`;
    case "membership-joined":
      return moment.organization
        ? `${who} joined ${moment.organization.name}`
        : `${who} joined`;
    case "team-made":
      return `${who} made the team`;
    case "season-over":
      return `${who} finished the season`;
    default:
      return who;
  }
}

/**
 * The snapshot. `options.showRating` shows the owner's own rating, never a
 * junior's and never on a team format; `options.hideOpponents` names the
 * other side "Opponents". Anyone not already named in public is left out
 * (a partner) or becomes "Opponents" (the other side).
 */
export function momentsBuildCard(
  moment: MomentsMoment,
  facts: MomentsCardFacts,
  options: MomentsShareOptions,
): MomentsCard {
  const who = momentsCardName(facts.owner);
  const teamFormat = (facts.teamSize ?? 2) > 2;
  const junior = facts.owner.isMinor;
  const showRating =
    options.showRating && !junior && !teamFormat && facts.rating !== undefined;
  // A team name is shown for team formats only (a doubles "team" is its two
  // players' names), and never when a junior is on it.
  const ownSideJunior =
    junior ||
    (facts.sides?.[0].people.some((person) => person.isMinor) ?? false);
  const teamName = teamFormat && !ownSideJunior ? facts.team : undefined;
  // Partners: the rest of the owner's side, only those already named in
  // public (a junior as first name and initial). On fours and sixes the
  // team's name stands for everyone.
  const partners =
    teamFormat || !TOGETHER.has(moment.kind)
      ? []
      : (
          facts.sides?.[0].people.filter((person) => person !== facts.owner) ??
          facts.partners ??
          []
        )
          .filter((person) => person !== facts.owner && person.publiclyNamed)
          .map(momentsCardName)
          .filter(Boolean);
  const team =
    teamName ??
    (partners.length > 0 ? [who, ...partners].join(" / ") : undefined);

  const sides = facts.sides?.map((side, index) => {
    const own = index === 0;
    const named = side.people.filter(
      (person) => person === facts.owner || person.publiclyNamed,
    );
    const hidden =
      !own && (options.hideOpponents || named.length < side.people.length);
    if (hidden) {
      return {
        name: "Opponents",
        won: side.won,
        people: [],
        sets: [...side.sets],
      };
    }
    const anyJunior = side.people.some((person) => person.isMinor);
    // The owner leads their own side.
    if (own)
      named.sort(
        (a, b) => Number(b === facts.owner) - Number(a === facts.owner),
      );
    return {
      // A team with a junior on it is named from the short names.
      ...(side.teamName && !anyJunior ? { name: side.teamName } : {}),
      won: side.won,
      people: named.map((person) => ({
        name: momentsCardName(person),
        ...(person === facts.owner && showRating
          ? { rating: facts.rating!.value }
          : {}),
      })),
      sets: [...side.sets],
    };
  });

  const title = headline(
    moment,
    // A rating headline carries the number only when the owner asked for it.
    { ...facts, team, rating: showRating ? facts.rating : undefined },
    who,
  );
  const medal = moment.medal;
  const accessibilityLabel = [
    title,
    [facts.event, facts.division, medal ? `${medal.label} place` : undefined]
      .filter(Boolean)
      .join(", "),
  ]
    .filter(Boolean)
    .join(". ");

  const card: MomentsCard = {
    kind: moment.kind,
    headline: title,
    ...(moment.organization
      ? {
          club: {
            name: moment.organization.name,
            ...(moment.organization.colour
              ? { colour: moment.organization.colour }
              : {}),
            ...(moment.organization.monogram
              ? { monogram: moment.organization.monogram }
              : {}),
            ...(facts.clubLogoUrl?.startsWith("https://")
              ? { logoUrl: facts.clubLogoUrl }
              : {}),
          },
        }
      : {}),
    ...(facts.event ? { event: facts.event } : {}),
    ...(facts.division ? { division: facts.division } : {}),
    ...(team ? { team } : {}),
    ...(partners.length > 0 ? { partners } : {}),
    dateLabel: dateLabel(moment.occurredAt),
    occurredOn: moment.occurredAt.slice(0, 10),
    ...(sides ? { sides } : {}),
    ...(medal
      ? {
          medal: {
            metal: medal.metal,
            place: medal.place,
            shared: medal.shared,
            label: medal.label,
            ...(medal.fieldSize ? { fieldSize: medal.fieldSize } : {}),
            marks: [...medal.marks],
          },
        }
      : {}),
    ...(facts.memberNumber && !junior
      ? { memberNumber: facts.memberNumber }
      : {}),
    ...(showRating
      ? {
          rating: {
            value: facts.rating!.value,
            ...(facts.rating!.delta !== undefined
              ? { delta: facts.rating!.delta }
              : {}),
          },
        }
      : {}),
    seePath: facts.seePath,
    accessibilityLabel,
  };
  // `.strict()` everywhere: a field that is not on the card's list fails here
  // instead of reaching a public page.
  return momentsCardSchema.parse(card);
}

/** Options as stored: only the two switches, always booleans. */
export function momentsShareOptions(input: {
  readonly showRating?: boolean;
  readonly hideOpponents?: boolean;
}): MomentsShareOptions {
  return {
    showRating: input.showRating === true,
    hideOpponents: input.hideOpponents === true,
  };
}
