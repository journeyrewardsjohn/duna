/**
 * Professional volleyball tours and leagues a player can say they compete on
 * during Duna Rating onboarding (`people.pro_tours`). Names and status were
 * checked against each organiser's own pages on 2026-12-07 (`source`).
 *
 * `tier` is how strong the field is, and the rating engine turns it into a
 * starting level (elite about 7, pro about 6.5, semi-pro about 6):
 *
 * - elite: the strongest field in the world for its discipline. On the beach
 *   that is the international top level (Elite16, the FIVB Beach World
 *   Series) and the AVP League, whose 32 invited players are the US national
 *   team pool. Indoors it is the four domestic leagues that hold most of the
 *   world's best players: Italy's SuperLega and Serie A1, Poland's TAURON
 *   Liga (formerly PlusLiga) and Turkey's Sultanlar Ligi.
 * - pro: fully professional fields one step below: the AVP Pro Tour main
 *   draws, Beach Pro Tour Challenge, Brazil's national beach circuit, the US
 *   indoor leagues (LOVB Pro, Major League Volleyball) and other top-flight
 *   national leagues.
 * - semi-pro: paid or ranked play where most athletes are not full-time:
 *   Beach Pro Tour Futures, national beach tours outside the US and Brazil,
 *   and the Volleyball League of America.
 *
 * Indoor tours keep their own tier: the rating engine decides how much an
 * indoor career says about a beach rating. The list is US first, then
 * international, then other countries; `order` is the display order.
 */

export type ProTourDiscipline = "beach" | "indoor";
export type ProTourTier = "elite" | "pro" | "semi-pro";

export interface ProTour {
  readonly id: string;
  readonly name: string;
  readonly shortName: string;
  readonly discipline: ProTourDiscipline;
  /** ISO 3166-1 alpha-2, or "INT" for international tours. */
  readonly country: string;
  readonly tier: ProTourTier;
  readonly gender: "men" | "women" | "both";
  /** Paused or retired tours stay pickable for players with a history there. */
  readonly status: "active" | "paused";
  /** Earlier names, so a search for an old name still finds the tour. */
  readonly formerNames?: readonly string[];
  readonly source: string;
}

export interface ProTourSelection {
  readonly tourId: string;
  readonly discipline: ProTourDiscipline;
}

/** Display order: US first, then international, then other countries. */
export const PRO_TOURS: readonly ProTour[] = [
  // Beach: United States
  {
    id: "avp-league",
    name: "AVP League",
    shortName: "AVP League",
    discipline: "beach",
    country: "US",
    tier: "elite",
    gender: "both",
    status: "active",
    source: "https://avp.com/news/2026-avp-schedule-released",
  },
  {
    id: "avp-pro-tour",
    name: "AVP Pro Tour (Heritage Majors and Contenders)",
    shortName: "AVP",
    discipline: "beach",
    country: "US",
    tier: "pro",
    gender: "both",
    status: "active",
    formerNames: ["AVP Heritage", "AVP Tour"],
    source: "https://avp.com/news/2026-avp-schedule-released",
  },
  // Beach: international
  {
    id: "fivb-beach-world-series",
    name: "FIVB Beach World Series",
    shortName: "World Series",
    discipline: "beach",
    country: "INT",
    tier: "elite",
    gender: "both",
    status: "active",
    source:
      "https://www.fivb.com/volleyball-world-and-dubai-sports-council-launch-fivb-beach-world-series-with-five-year-partnership/",
  },
  {
    id: "bpt-elite16",
    name: "Volleyball World Beach Pro Tour Elite16",
    shortName: "Elite16",
    discipline: "beach",
    country: "INT",
    tier: "elite",
    gender: "both",
    status: "active",
    formerNames: ["FIVB World Tour"],
    source:
      "https://en.volleyballworld.com/beachvolleyball/competitions/beach-pro-tour/",
  },
  {
    id: "bpt-challenge",
    name: "Volleyball World Beach Pro Tour Challenge",
    shortName: "Challenge",
    discipline: "beach",
    country: "INT",
    tier: "pro",
    gender: "both",
    status: "active",
    source:
      "https://en.volleyballworld.com/beachvolleyball/competitions/beach-pro-tour/",
  },
  {
    id: "bpt-futures",
    name: "Volleyball World Beach Pro Tour Futures",
    shortName: "Futures",
    discipline: "beach",
    country: "INT",
    tier: "semi-pro",
    gender: "both",
    status: "active",
    source:
      "https://en.volleyballworld.com/beachvolleyball/competitions/beach-pro-tour/",
  },
  // Beach: other countries
  {
    id: "circuito-brasileiro",
    name: "Circuito Brasileiro de Vôlei de Praia",
    shortName: "Circuito Brasileiro",
    discipline: "beach",
    country: "BR",
    tier: "pro",
    gender: "both",
    status: "active",
    source:
      "https://assets.soudovolei.com.br/Regulamento_CBVP_2026_000d0175d9.pdf",
  },
  {
    id: "german-beach-tour",
    name: "German Beach Tour",
    shortName: "German Beach Tour",
    discipline: "beach",
    country: "DE",
    tier: "semi-pro",
    gender: "both",
    status: "active",
    source:
      "https://www.imago-images.com/en/collections/sport/781951/beach-volleyball-allianz-german-beach-tour-munich",
  },
  {
    id: "japan-beach-tour",
    name: "Japan Beach Volleyball Tour",
    shortName: "JBV Tour",
    discipline: "beach",
    country: "JP",
    tier: "semi-pro",
    gender: "both",
    status: "active",
    source:
      "https://www.jva.or.jp/wp-content/uploads/2026/01/JAPAN-BEACH-VOLLEYBALL-TOUR-2026-SCHEDULE.pdf",
  },
  {
    id: "australian-beach-tour",
    name: "Australian Beach Volleyball Tour",
    shortName: "Australian Tour",
    discipline: "beach",
    country: "AU",
    tier: "semi-pro",
    gender: "both",
    status: "active",
    source:
      "https://www.fivb.com/2026-australian-tour-serves-off-while-new-zealand-holds-third-stop/",
  },
  // Indoor: United States
  {
    id: "lovb-pro",
    name: "League One Volleyball Pro",
    shortName: "LOVB Pro",
    discipline: "indoor",
    country: "US",
    tier: "pro",
    gender: "women",
    status: "active",
    source:
      "https://www.lovb.com/news/260505-looking-back-at-2026-austin-repeats-as-champions",
  },
  {
    id: "mlv",
    name: "Major League Volleyball",
    shortName: "MLV",
    discipline: "indoor",
    country: "US",
    tier: "pro",
    gender: "women",
    status: "active",
    formerNames: ["Pro Volleyball Federation", "PVF"],
    source:
      "https://provolleyball.com/news/2025/08/leagues-historic-plan-the-new-mlv",
  },
  {
    id: "athletes-unlimited-volleyball",
    name: "Athletes Unlimited Pro Volleyball",
    shortName: "AU Pro",
    discipline: "indoor",
    country: "US",
    tier: "pro",
    gender: "women",
    status: "paused",
    source:
      "https://www.si.com/onsi/volleyball/news/athletes-unlimited-pauses-volleyball-for-2026-season",
  },
  {
    id: "vla",
    name: "Volleyball League of America",
    shortName: "VLA",
    discipline: "indoor",
    country: "US",
    tier: "semi-pro",
    gender: "both",
    status: "active",
    source: "https://www.usavla.com",
  },
  // Indoor: other countries
  {
    id: "it-superlega",
    name: "SuperLega (Italy)",
    shortName: "SuperLega",
    discipline: "indoor",
    country: "IT",
    tier: "elite",
    gender: "men",
    status: "active",
    source:
      "https://www.legavolley.it/2026/new-season-schedule-unveiled/?lang=en",
  },
  {
    id: "it-serie-a1-women",
    name: "Serie A1 Femminile (Italy)",
    shortName: "Serie A1",
    discipline: "indoor",
    country: "IT",
    tier: "elite",
    gender: "women",
    status: "active",
    source:
      "https://www.corrieredellosport.it/news/volley/volley-femminile/volley-a1-femminile/2026/07/21-150034116/a1_femminile_ecco_il_calendario",
  },
  {
    id: "pl-tauron-liga",
    name: "TAURON Liga (Poland, men)",
    shortName: "TAURON Liga",
    discipline: "indoor",
    country: "PL",
    tier: "elite",
    gender: "men",
    status: "active",
    formerNames: ["PlusLiga"],
    source:
      "https://www.tvp.info/94490650/tauron-liga-a-nie-plusliga-liga-siatkarzy-zmienia-nazwe-po-18-latach",
  },
  {
    id: "pl-tauron-liga-women",
    name: "TAURON Liga (Poland, women)",
    shortName: "TAURON Liga Women",
    discipline: "indoor",
    country: "PL",
    tier: "pro",
    gender: "women",
    status: "active",
    source:
      "https://sport.ua/uk/news/912057-startuie-zhinocha-tauron-liga-11-ukrainok-ta-shans-na-chempionstvo",
  },
  {
    id: "tr-sultanlar-ligi",
    name: "Sultanlar Ligi (Turkey)",
    shortName: "Sultanlar Ligi",
    discipline: "indoor",
    country: "TR",
    tier: "elite",
    gender: "women",
    status: "active",
    source:
      "https://www.aspor.com.tr/voleybol/2026/10/02/vodafone-sultanlar-liginde-43-sezon-basliyor",
  },
  {
    id: "tr-efeler-ligi",
    name: "Efeler Ligi (Turkey)",
    shortName: "Efeler Ligi",
    discipline: "indoor",
    country: "TR",
    tier: "pro",
    gender: "men",
    status: "active",
    source:
      "https://www.milligazete.com.tr/2026-2027-voleybol-takvimi-nasil-sultanlar-ligi-kac-ekimde-efeler-ligi-kac-ekimde-sezon-finali-hangi-tarihte",
  },
  {
    id: "br-superliga",
    name: "Superliga (Brazil)",
    shortName: "Superliga",
    discipline: "indoor",
    country: "BR",
    tier: "pro",
    gender: "both",
    status: "active",
    source:
      "https://www.gazetaesportiva.com/mais-esportes/volei/superliga-2026-27-jogos-transmissoes-estreias/",
  },
  {
    id: "jp-sv-league",
    name: "SV.LEAGUE (Japan)",
    shortName: "SV.LEAGUE",
    discipline: "indoor",
    country: "JP",
    tier: "pro",
    gender: "both",
    status: "active",
    formerNames: ["V.League"],
    source: "https://www.pref.aichi.jp/press-release/sv-svg2026.html",
  },
  {
    id: "de-bundesliga",
    name: "Volleyball Bundesliga (Germany)",
    shortName: "Bundesliga",
    discipline: "indoor",
    country: "DE",
    tier: "pro",
    gender: "both",
    status: "active",
    source:
      "https://www.wiesbaden.de/en/freizeit/sport/bundesligen/vcw-spielplan",
  },
  {
    id: "ru-superleague",
    name: "Volleyball Superleague (Russia)",
    shortName: "Superleague",
    discipline: "indoor",
    country: "RU",
    tier: "pro",
    gender: "both",
    status: "active",
    source:
      "https://rg.ru/2026/08/02/vserossijskaia-federaciia-volejbola-predstavila-kalendar-superligi-202627.html",
  },
];

const byId = new Map(PRO_TOURS.map((tour) => [tour.id, tour]));

export function proTourById(id: string): ProTour | undefined {
  return byId.get(id);
}

export function proToursFor(discipline: ProTourDiscipline): readonly ProTour[] {
  return PRO_TOURS.filter((tour) => tour.discipline === discipline);
}

/** Keeps known tours only, once each, with the catalog's own discipline. */
export function normalizeProTourSelections(
  selections: readonly { readonly tourId: string }[],
): ProTourSelection[] {
  const seen = new Set<string>();
  const out: ProTourSelection[] = [];
  for (const { tourId } of selections) {
    const tour = byId.get(tourId);
    if (!tour || seen.has(tour.id)) continue;
    seen.add(tour.id);
    out.push({ tourId: tour.id, discipline: tour.discipline });
  }
  return out;
}

const TIER_ORDER: Readonly<Record<ProTourTier, number>> = {
  elite: 3,
  pro: 2,
  "semi-pro": 1,
};

/** The strongest tier among a player's tours, if any. */
export function strongestProTourTier(
  selections: readonly { readonly tourId: string }[],
): ProTourTier | undefined {
  let best: ProTourTier | undefined;
  for (const { tourId } of selections) {
    const tier = byId.get(tourId)?.tier;
    if (tier && (!best || TIER_ORDER[tier] > TIER_ORDER[best])) best = tier;
  }
  return best;
}

/**
 * What a player's tours tell the starting Duna Rating: the strongest tier
 * among their beach tours (or among all tours when every one is indoor),
 * and `indoor` only when every tour is indoor, so an indoor-only pro starts
 * near college level on sand. One rule for the summary and the engine.
 */
export function proTourStartingInputs(
  selections: readonly { readonly tourId: string }[],
): {
  readonly tourTier: ProTourTier | null;
  readonly discipline: ProTourDiscipline;
} {
  const known = selections.flatMap(({ tourId }) => {
    const tour = byId.get(tourId);
    return tour ? [tour] : [];
  });
  const beach = known.filter((tour) => tour.discipline === "beach");
  const counted = beach.length > 0 ? beach : known;
  return {
    tourTier:
      strongestProTourTier(counted.map((tour) => ({ tourId: tour.id }))) ??
      null,
    discipline: known.length > 0 && beach.length === 0 ? "indoor" : "beach",
  };
}
