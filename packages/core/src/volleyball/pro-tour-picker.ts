/**
 * How the onboarding offers the pro tours and leagues (`./pro-tours.ts`):
 * grouped by where they are played, the US first, each a row with its full
 * name, a region code, a tier word and one line of context, and the three
 * Volleyball World Beach Pro Tour levels folded into one "Beach Pro Tour"
 * row with a choice of level. Presentation only: what is saved is still the
 * tour ids. Web and native draw the same rows from this.
 *
 * No tour or league logos: they are trademarks Duna holds no licence for.
 */
import {
  PRO_TOURS,
  proTourById,
  type ProTour,
  type ProTourDiscipline,
  type ProTourTier,
} from "./pro-tours";

/** The tier as the picker says it. */
export const PRO_TOUR_TIER_WORDS: Readonly<Record<ProTourTier, string>> = {
  elite: "Elite",
  pro: "Pro",
  "semi-pro": "Development",
};

export interface ProTourChoice {
  /** The tour id saved when this choice is picked. */
  readonly tourId: string;
  /** "Elite16". */
  readonly label: string;
  readonly tier: string;
}

export interface ProTourRow {
  /** Stable key: the tour id, or "bpt" for the folded Beach Pro Tour. */
  readonly key: string;
  /** "League One Volleyball Pro". */
  readonly name: string;
  /** "LOVB Pro", when it reads differently from the name. */
  readonly shortName: string | null;
  /** "US", "INT", "BR": the country (ISO code) or international. */
  readonly region: string;
  /** "Elite", "Pro" or "Development"; the folded row spans its choices. */
  readonly tier: string;
  /** One line of context: "32 invited players", "Elite16, Challenge, Futures". */
  readonly context: string;
  /** One tour, or the levels to choose between. */
  readonly choices: readonly ProTourChoice[];
}

export interface ProTourGroup {
  readonly title: string;
  readonly rows: readonly ProTourRow[];
}

const BEACH_PRO_TOUR = ["bpt-elite16", "bpt-challenge", "bpt-futures"];

const COUNTRY_NAMES: Readonly<Record<string, string>> = {
  US: "United States",
  BR: "Brazil",
  DE: "Germany",
  JP: "Japan",
  AU: "Australia",
  IT: "Italy",
  PL: "Poland",
  TR: "Türkiye",
  RU: "Russia",
};

/** Context lines that say more than the country and who plays. */
const CONTEXT: Readonly<Record<string, string>> = {
  "avp-league": "32 invited players, the US national team pool",
  "avp-pro-tour": "Heritage Majors and Contenders",
  "fivb-beach-world-series": "The FIVB's top international events",
};

function group(tour: ProTour): string {
  if (tour.country === "US") return "United States";
  if (tour.country === "INT") return "World tour";
  if (tour.country === "BR") return "South America";
  if (["JP", "AU"].includes(tour.country)) return "Asia & Oceania";
  return "Europe";
}

const GROUP_ORDER = [
  "United States",
  "World tour",
  "South America",
  "Europe",
  "Asia & Oceania",
];

function players(tour: ProTour): string {
  return tour.gender === "men"
    ? "Men"
    : tour.gender === "women"
      ? "Women"
      : "Men and women";
}

function contextFor(tour: ProTour): string {
  const own = CONTEXT[tour.id];
  const parts = own
    ? [own]
    : [
        COUNTRY_NAMES[tour.country],
        players(tour).toLowerCase(),
        tour.formerNames?.[0] ? `formerly ${tour.formerNames[0]}` : null,
      ].filter((part): part is string => Boolean(part));
  if (tour.status === "paused") parts.push("paused");
  const line = parts.join(" · ");
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/** A tour's name without the country in brackets the region code already gives. */
function displayName(tour: ProTour): string {
  return tour.name.replace(/\s*\((?:[^)]*)\)$/, "").trim() || tour.name;
}

/** The grouped rows for one discipline, in display order. */
export function proTourGroups(
  discipline: ProTourDiscipline,
): readonly ProTourGroup[] {
  const groups = new Map<string, ProTourRow[]>();
  let foldedAdded = false;
  for (const tour of PRO_TOURS) {
    if (tour.discipline !== discipline) continue;
    const title = group(tour);
    const rows = groups.get(title) ?? [];
    groups.set(title, rows);
    if (BEACH_PRO_TOUR.includes(tour.id)) {
      if (foldedAdded) continue;
      foldedAdded = true;
      const levels = BEACH_PRO_TOUR.map((id) => proTourById(id)).filter(
        (each): each is ProTour => Boolean(each),
      );
      rows.push({
        key: "bpt",
        name: "Beach Pro Tour",
        shortName: "Volleyball World",
        region: "INT",
        tier: "Elite to Development",
        context: levels.map((each) => each.shortName).join(", "),
        choices: levels.map((each) => ({
          tourId: each.id,
          label: each.shortName,
          tier: PRO_TOUR_TIER_WORDS[each.tier],
        })),
      });
      continue;
    }
    const name = displayName(tour);
    rows.push({
      key: tour.id,
      name,
      shortName:
        tour.shortName.toLowerCase() === name.toLowerCase()
          ? null
          : tour.shortName,
      region: tour.country,
      tier: PRO_TOUR_TIER_WORDS[tour.tier],
      context: contextFor(tour),
      choices: [
        {
          tourId: tour.id,
          label: tour.shortName,
          tier: PRO_TOUR_TIER_WORDS[tour.tier],
        },
      ],
    });
  }
  return GROUP_ORDER.filter((title) => groups.get(title)?.length).map(
    (title) => ({ title, rows: groups.get(title) ?? [] }),
  );
}

/** "2 selected", or null when none are. */
export function proTourSelectionSummary(
  selected: readonly string[],
): string | null {
  return selected.length > 0 ? `${selected.length} selected` : null;
}
