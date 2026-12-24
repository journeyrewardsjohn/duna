/**
 * The recruiting rulebooks Duna starts with, read from the sources named in
 * each one on 24 December 2026. The database can hold a newer approved
 * version of any of them (see docs/product/recruiting.md, "Weekly check");
 * these are the ones used until it does.
 */
import {
  type RecruitingRule,
  type RecruitingRulebook,
  rulebookKey,
  type RuleOpening,
  type RuleSource,
} from "./rules";
import type { GoverningBody, NcaaDivision, RecruitingProgram } from "./words";

const checkedOn = "2026-12-24";
const season = { seasonStart: "2026-08-01", seasonEnd: "2027-07-31" } as const;
const files =
  "https://ncaaorg.s3.amazonaws.com/compliance/recruiting/calendar/2026-27";

const source = {
  wvb: {
    id: "ncaa-d1-wvb-calendar",
    title: "2026-27 Division I Women's Volleyball recruiting calendar",
    url: `${files}/2026-27D1Rec_WVBRecruitingCalendar.pdf`,
    publisher: "NCAA",
    updated: "2026-11-23",
    standing: "official",
  },
  beach: {
    id: "ncaa-d1-beach-calendar",
    title: "2026-27 Division I Beach Volleyball recruiting calendar",
    url: `${files}/2026-27D1Rec_SVBRecruitingCalendar.pdf`,
    publisher: "NCAA",
    updated: "2026-07-30",
    standing: "official",
  },
  d2Guide: {
    id: "ncaa-d2-guide",
    title: "Division II Coaches Off-Campus Recruiting Guide 2026-27",
    url: `${files}/2026-27D2REC_RecGuide.pdf`,
    publisher: "NCAA",
    updated: "2026-07-30",
    standing: "official",
  },
  d2Calendar: {
    id: "ncaa-d2-calendar",
    title: "2026-27 Division II Sports recruiting calendar",
    url: `${files}/2026-27D2Rec_RecruitingCalendar_AllSports.pdf`,
    publisher: "NCAA",
    updated: "2026-07-30",
    standing: "official",
  },
  avca: {
    id: "avca-recruiting-rules",
    title: "Camps and clinics: a reminder of the recruiting rules",
    url: "https://www.avca.org/blog/camps-and-clinics-a-reminder-of-the-recruiting-rules/",
    publisher: "American Volleyball Coaches Association",
    standing: "secondary",
  },
  mens: {
    id: "ncsa-mens-rules",
    title: "2026-27 NCAA Men's Volleyball recruiting calendar and rules",
    url: "https://www.ncsasports.org/mens-volleyball/recruiting-rules-calendar",
    publisher: "NCSA",
    standing: "secondary",
  },
  d3: {
    id: "ncaa-d3-compliance",
    title: "Compliance concepts and NCAA rules for athletics direct reports",
    url: "https://ncaaorg.s3.amazonaws.com/ncaa/programs/d3/adr_inst/2020/2020D3ADRI_ComplianceConceptsandNCAARulesforADRs.pdf",
    publisher: "NCAA",
    updated: "2020",
    standing: "official",
  },
  naia: {
    id: "naia-coach-hub",
    title: "Understanding recruiting, tryouts and prospective student-athletes",
    url: "https://interpretations.naia.org/coach-resource-hub-understanding-recruiting-tryouts-and-prospective-student-athletes/",
    publisher: "NAIA",
    standing: "official",
  },
} as const satisfies Record<string, RuleSource>;

const anyTime: RuleOpening = { kind: "any-time" };
/** June 15 at the end of sophomore year. */
const june15: RuleOpening = { kind: "from", month: 6, day: 15, yearsBefore: 2 };
/** August 1 at the start of junior year. */
const august1: RuleOpening = { kind: "from", month: 8, day: 1, yearsBefore: 2 };

const clubNote =
  "Before this date, keep recruiting conversations about this player away from their club coach too, and don't ask the club to pass on a message. Check with your compliance office.";

const divisionOneRules = (sourceId: string): readonly RecruitingRule[] => [
  {
    action: "materials",
    opens: june15,
    note: "Camp brochures and questionnaires have their own rules. Check with your compliance office before June 15.",
    sourceId,
  },
  { action: "messages", opens: june15, sourceId },
  { action: "calls", opens: june15, sourceId },
  // Duna's own cautious line: no official text was read for this one.
  { action: "club", opens: june15, note: clubNote },
  { action: "evaluate", opens: anyTime },
  { action: "off-campus", opens: august1, sourceId },
  { action: "unofficial-visit", opens: august1, sourceId },
  { action: "official-visit", opens: august1, sourceId },
];

const divisionTwoRules: readonly RecruitingRule[] = [
  { action: "materials", opens: anyTime, sourceId: source.d2Guide.id },
  {
    action: "messages",
    opens: anyTime,
    note: "The guide names in-person contact and official visits as the things that wait for June 15.",
    sourceId: source.d2Guide.id,
  },
  { action: "calls", opens: anyTime, sourceId: source.d2Guide.id },
  { action: "club", opens: anyTime },
  { action: "evaluate", opens: anyTime, sourceId: source.d2Calendar.id },
  { action: "off-campus", opens: june15, sourceId: source.d2Guide.id },
  { action: "unofficial-visit", opens: anyTime },
  { action: "official-visit", opens: june15, sourceId: source.d2Guide.id },
];

const divisionThreeRules: readonly RecruitingRule[] = [
  { action: "materials", opens: anyTime },
  { action: "messages", opens: anyTime },
  { action: "calls", opens: anyTime },
  { action: "club", opens: anyTime },
  { action: "evaluate", opens: anyTime },
  {
    action: "off-campus",
    opens: { kind: "from", month: 7, day: 1, yearsBefore: 2 },
    note: "The rule is once their sophomore year is finished. Duna counts from July 1; use the school's own last day if it is later.",
    sourceId: source.d3.id,
  },
  {
    action: "unofficial-visit",
    opens: anyTime,
    sourceId: source.d3.id,
  },
  {
    action: "official-visit",
    opens: { kind: "from", month: 1, day: 1, yearsBefore: 1 },
    note: "One visit per school, up to 48 hours.",
    sourceId: source.d3.id,
  },
];

const naiaRules: readonly RecruitingRule[] = [
  { action: "materials", opens: anyTime, sourceId: source.naia.id },
  { action: "messages", opens: anyTime, sourceId: source.naia.id },
  { action: "calls", opens: anyTime, sourceId: source.naia.id },
  { action: "club", opens: anyTime, sourceId: source.naia.id },
  { action: "evaluate", opens: anyTime, sourceId: source.naia.id },
  { action: "off-campus", opens: anyTime, sourceId: source.naia.id },
  { action: "unofficial-visit", opens: anyTime, sourceId: source.naia.id },
  {
    action: "official-visit",
    opens: anyTime,
    note: "NAIA rules cover campus visits and limit a tryout to two days per student at each school.",
    sourceId: source.naia.id,
  },
];

const championshipNote =
  "Coaches may evaluate on one day, at one event within 30 miles of the championship site, and not while a championship match is being played.";

function book(
  body: GoverningBody,
  division: NcaaDivision | undefined,
  program: RecruitingProgram,
  rest: Pick<
    RecruitingRulebook,
    "rules" | "calendar" | "periods" | "notes" | "sources"
  > & { readonly calendarSourceId?: string },
): RecruitingRulebook {
  return {
    key: rulebookKey({ body, ...(division ? { division } : {}), program }),
    body,
    ...(division ? { division } : {}),
    program,
    ...season,
    ...rest,
    checkedOn,
  };
}

const divisionOne: readonly RecruitingRulebook[] = [
  book("ncaa", "I", "womens-indoor", {
    rules: divisionOneRules(source.avca.id),
    calendar: "published",
    calendarSourceId: source.wvb.id,
    periods: [
      { kind: "quiet", start: "2026-08-01", end: "2026-08-31" },
      { kind: "contact", start: "2026-09-01", end: "2026-11-30" },
      { kind: "dead", start: "2026-11-09", end: "2026-11-12" },
      { kind: "quiet", start: "2026-12-01", end: "2027-01-31" },
      {
        kind: "dead",
        start: "2026-12-17",
        end: "2027-01-01",
        note: championshipNote,
      },
      { kind: "contact", start: "2027-02-01", end: "2027-05-31" },
      { kind: "quiet", start: "2027-06-01", end: "2027-07-31" },
      { kind: "contact", start: "2027-06-25", end: "2027-06-28" },
      { kind: "contact", start: "2027-07-02", end: "2027-07-05" },
    ],
    notes: [
      "The NCAA changed this calendar on November 23, 2026. Copies made before then show other dates.",
    ],
    sources: [source.wvb, source.avca],
  }),
  book("ncaa", "I", "womens-beach", {
    rules: divisionOneRules(source.avca.id),
    calendar: "published",
    calendarSourceId: source.beach.id,
    periods: [
      { kind: "contact", start: "2026-08-01", end: "2026-12-06" },
      { kind: "dead", start: "2026-11-09", end: "2026-11-12" },
      { kind: "evaluation", start: "2026-12-07", end: "2026-12-15" },
      { kind: "dead", start: "2026-12-16", end: "2026-12-31" },
      { kind: "evaluation", start: "2027-01-01", end: "2027-01-15" },
      { kind: "contact", start: "2027-01-16", end: "2027-04-30" },
      { kind: "evaluation", start: "2027-05-01", end: "2027-05-04" },
      {
        kind: "dead",
        start: "2027-05-05",
        end: "2027-05-09",
        note: championshipNote,
      },
      { kind: "evaluation", start: "2027-05-10", end: "2027-05-28" },
      { kind: "contact", start: "2027-05-29", end: "2027-07-31" },
    ],
    notes: [
      "The June 15 and August 1 dates come from the coaches association's volleyball guidance. Confirm them for beach with your compliance office.",
    ],
    sources: [source.beach, source.avca],
  }),
  book("ncaa", "I", "mens-indoor", {
    rules: divisionOneRules(source.mens.id),
    calendar: "not-found",
    periods: [],
    notes: [
      "Duna has not found an NCAA recruiting calendar for Division I men's volleyball, so anything in person needs a check with your compliance office.",
    ],
    sources: [source.mens],
  }),
];

const signingWeek = [
  { kind: "contact", start: season.seasonStart, end: season.seasonEnd },
  {
    kind: "dead",
    start: "2026-11-09",
    end: "2026-11-11",
    note: "Signing-date dead period, 7 a.m. on November 9 to 7 a.m. on November 11.",
  },
] as const;

const programs: readonly RecruitingProgram[] = [
  "womens-indoor",
  "mens-indoor",
  "womens-beach",
];

export const STARTING_RULEBOOKS: readonly RecruitingRulebook[] = [
  ...divisionOne,
  ...programs.map((program) =>
    book("ncaa", "II", program, {
      rules: divisionTwoRules,
      calendar: "published",
      calendarSourceId: source.d2Calendar.id,
      periods: signingWeek,
      notes: [],
      sources: [source.d2Guide, source.d2Calendar],
    }),
  ),
  ...programs.map((program) =>
    book("ncaa", "III", program, {
      rules: divisionThreeRules,
      calendar: "none",
      periods: [],
      notes: [
        "Read from a 2020 NCAA presentation. Confirm with your compliance office.",
      ],
      sources: [source.d3],
    }),
  ),
  ...programs.map((program) =>
    book("naia", undefined, program, {
      rules: naiaRules,
      calendar: "none",
      periods: [],
      notes: [
        "The NAIA has no recruiting calendar. If a player is already at another NAIA school, your school must tell theirs about recruiting contact within 10 days.",
      ],
      sources: [source.naia],
    }),
  ),
];

export function startingRulebook(key: string): RecruitingRulebook | undefined {
  return STARTING_RULEBOOKS.find((item) => item.key === key);
}
