/**
 * Contract: recruiting (docs/product/recruiting.md).
 *
 *   player.recruiting    the player's page and college list, or a verified
 *                        guardian's junior's; who is interested
 *   operator.recruiting  a club's board, and a college's search, marks,
 *                        lists, tournaments and rules
 *   public.recruiting    colleges, contact dates and the open listing
 *   admin.recruiting     confirming colleges and approving rule changes
 *
 * The API decides who may be named to whom. A screen never receives a name
 * it must hide.
 */
import { z } from "zod";
import {
  BEACH_POSITIONS,
  COLLEGE_INTEREST,
  GOVERNING_BODIES,
  INDOOR_POSITIONS,
  isSecureLink,
  NCAA_DIVISIONS,
  PLAYER_COLLEGE_STAGES,
  RECRUITING_ACTIONS,
  RECRUITING_PROGRAMS,
} from "@duna/core";

const id = z.uuid();
const key = z.uuid();
const iso = z.iso.datetime();
const day = z.iso.date();
const values = <T extends string>(list: readonly { readonly value: T }[]) =>
  list.map((item) => item.value) as [T, ...T[]];
const link = z
  .string()
  .trim()
  .max(1000)
  .refine(isSecureLink, "Use a full link that starts with https://");

export const recruitingProgramSchema = z.enum(values(RECRUITING_PROGRAMS));
export const recruitingBodySchema = z.enum(values(GOVERNING_BODIES));
export const recruitingDivisionSchema = z.enum(NCAA_DIVISIONS);
export const recruitingInterestSchema = z.enum(values(COLLEGE_INTEREST));
export const recruitingStageSchema = z.enum(values(PLAYER_COLLEGE_STAGES));
export const recruitingPositionSchema = z.enum([
  ...values(INDOOR_POSITIONS),
  ...values(BEACH_POSITIONS),
]);
export const recruitingActionSchema = z.enum(values(RECRUITING_ACTIONS));
export const recruitingUniversityIdSchema = z
  .string()
  .regex(/^[a-z0-9-]{3,96}$/);
const countrySchema = z
  .string()
  .regex(/^[A-Z]{2}$/, "Choose a country from the list.");
export const recruitingGradYearSchema = z.number().int().min(2020).max(2045);

/* Colleges ----------------------------------------------------------------- */

export const recruitingCollegeProgramSchema = z.object({
  program: recruitingProgramSchema,
  body: recruitingBodySchema.optional(),
  division: recruitingDivisionSchema.optional(),
  /** `listed`: a 2019 federal filing. `checked`: Duna AI. `confirmed`: a person. */
  standing: z.enum(["listed", "checked", "confirmed"]),
  sources: z
    .array(z.object({ title: z.string(), url: z.string() }))
    .readonly()
    .optional(),
});
export const recruitingCollegeSchema = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string().optional(),
  state: z.string().optional(),
  country: z.string(),
  programs: z.array(recruitingCollegeProgramSchema).readonly(),
  checkedAt: iso.optional(),
});
export const recruitingCollegeSearchInputSchema = z.object({
  q: z.string().trim().max(120).default(""),
  program: recruitingProgramSchema.optional(),
  body: recruitingBodySchema.optional(),
  division: recruitingDivisionSchema.optional(),
  state: z.string().trim().max(60).optional(),
  limit: z.number().int().min(1).max(30).default(12),
});
export const recruitingCollegeResultsSchema = z.object({
  colleges: z.array(recruitingCollegeSchema).readonly(),
});

/* Rules -------------------------------------------------------------------- */

export const recruitingActionStatusSchema = z.object({
  action: recruitingActionSchema,
  state: z.enum(["open", "closed", "check", "unknown"]),
  opensOn: day.optional(),
  because: z.enum(["class", "period", "rule", "no-rules"]),
  period: z.enum(["contact", "evaluation", "quiet", "dead"]).optional(),
  note: z.string().optional(),
  sourceId: z.string().optional(),
});
export const recruitingPeriodSchema = z.object({
  kind: z.enum(["contact", "evaluation", "quiet", "dead"]),
  start: day,
  end: day,
  note: z.string().optional(),
});
const openingSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("any-time") }),
  z.object({
    kind: z.literal("from"),
    month: z.number().int().min(1).max(12),
    day: z.number().int().min(1).max(31),
    yearsBefore: z.number().int().min(0).max(5),
  }),
  z.object({ kind: z.literal("unknown") }),
]);
/** A stored or proposed rulebook: `RecruitingRulebook` in @duna/core. */
export const recruitingRulebookSchema = z.object({
  key: z.string().max(40),
  body: recruitingBodySchema,
  division: recruitingDivisionSchema.optional(),
  program: recruitingProgramSchema,
  seasonStart: day,
  seasonEnd: day,
  rules: z
    .array(
      z.object({
        action: recruitingActionSchema,
        opens: openingSchema,
        note: z.string().max(400).optional(),
        sourceId: z.string().max(60).optional(),
      }),
    )
    .max(20)
    .readonly(),
  calendar: z.enum(["published", "none", "not-found"]),
  periods: z.array(recruitingPeriodSchema).max(60).readonly(),
  calendarSourceId: z.string().max(60).optional(),
  notes: z.array(z.string().max(600)).max(20).readonly(),
  sources: z
    .array(
      z.object({
        id: z.string().max(60),
        title: z.string().max(240),
        url: link,
        publisher: z.string().max(120),
        updated: z.string().max(20).optional(),
        standing: z.enum(["official", "secondary"]),
      }),
    )
    .max(20)
    .readonly(),
  checkedOn: day,
});

export const recruitingRulesInputSchema = z.object({
  program: recruitingProgramSchema,
  body: recruitingBodySchema,
  division: recruitingDivisionSchema.optional(),
  gradYear: recruitingGradYearSchema.optional(),
  /** Defaults to today. */
  on: day.optional(),
});
export const recruitingRulesSchema = z.object({
  /** Absent when Duna holds no rules for this program. */
  rulebook: recruitingRulebookSchema.optional(),
  /** The season after it, once its dates are published and approved. */
  upcoming: recruitingRulebookSchema.optional(),
  on: day,
  gradYear: z.number().int().optional(),
  schoolYear: z.string().optional(),
  actions: z.array(recruitingActionStatusSchema).readonly(),
  period: recruitingPeriodSchema.optional(),
  next: z
    .object({ date: day, period: recruitingPeriodSchema.optional() })
    .optional(),
  /** The last weekly check that worked, or when a person last read them. */
  checkedAt: iso.optional(),
  /** A check found something a person has not approved yet. */
  changePending: z.boolean(),
  /** Nothing has confirmed these rules for more than ten days. */
  overdue: z.boolean(),
});

/* People ------------------------------------------------------------------- */

export const recruitingPersonSchema = z.object({
  personId: id,
  displayName: z.string(),
  initials: z.string().optional(),
  avatarUrl: z.string().optional(),
});
const filmTitle = z.string().trim().min(1, "Name this film.").max(80);
/** A video from the Film section, or a page somewhere else. */
export const recruitingFilmSchema = z.union([
  z.object({ title: filmTitle, videoId: id }).strict(),
  z.object({ title: filmTitle, url: link }).strict(),
]);
/** One of the family's own recordings, as the picker shows it. */
export const recruitingVideoSchema = z.object({
  id,
  title: z.string(),
  status: z.enum(["ready", "processing"]),
  category: z.string(),
  durationSeconds: z.number().optional(),
  posterUrl: z.string().optional(),
  recordedAt: iso,
  recordedBy: z.string(),
  /** Whom or what it belongs to: a match, an event. */
  context: z.string().optional(),
});
export const recruitingVideosSchema = z.object({
  videos: z.array(recruitingVideoSchema).readonly(),
});
export const recruitingCommitmentSchema = z.object({
  status: z.enum(["committed", "signed"]),
  collegeName: z.string(),
  collegeId: z.string().optional(),
});

const measures = {
  /** Millimetres, like every height in Duna. */
  heightMm: z.number().int().optional(),
  standingReachMm: z.number().int().optional(),
  attackTouchMm: z.number().int().optional(),
  blockTouchMm: z.number().int().optional(),
};

/** What a confirmed college sees in a list. */
export const recruitingPlayerCardSchema = z.object({
  person: recruitingPersonSchema,
  gradYear: z.number().int().optional(),
  schoolYear: z.string().optional(),
  programs: z.array(recruitingProgramSchema).readonly(),
  positions: z.array(recruitingPositionSchema).readonly(),
  country: countrySchema.optional(),
  state: z.string().optional(),
  ...measures,
  gpa: z.number().optional(),
  clubName: z.string().optional(),
  teamName: z.string().optional(),
  commitment: recruitingCommitmentSchema.optional(),
  hasFilm: z.boolean(),
  /** Tournaments ahead that Duna knows of and the family shares. */
  tournamentsAhead: z.number().int().min(0),
  /** They put this college on their own list and let it see so. */
  interestedInYou: z.boolean(),
  favorite: z
    .object({
      interest: recruitingInterestSchema,
      shared: z.boolean(),
      since: iso,
    })
    .optional(),
  listIds: z.array(id).readonly(),
});

/* The player's side --------------------------------------------------------- */

export const recruitingMineInputSchema = z.object({ personId: id.optional() });

export const recruitingProfileFieldsSchema = z.object({
  gradYear: recruitingGradYearSchema.nullable(),
  programs: z.array(recruitingProgramSchema).max(3),
  positions: z.array(recruitingPositionSchema).max(4),
  country: z.union([z.literal(""), countrySchema]),
  state: z.string().trim().max(60),
  highSchool: z.string().trim().max(120),
  gpa: z.number().min(0).max(5).nullable(),
  heightMm: z.number().int().min(1000).max(2600).nullable(),
  standingReachMm: z.number().int().min(1000).max(4500).nullable(),
  attackTouchMm: z.number().int().min(1000).max(4500).nullable(),
  blockTouchMm: z.number().int().min(1000).max(4500).nullable(),
  academicInterests: z.string().trim().max(160),
  about: z.string().trim().max(1000),
  films: z.array(recruitingFilmSchema).max(8),
  commitment: z
    .object({
      status: z.enum(["committed", "signed"]),
      collegeId: recruitingUniversityIdSchema,
    })
    .nullable(),
});
const mobile = z.union([
  z.literal(""),
  z.string().regex(/^\+[1-9]\d{6,14}$/, "Use a whole phone number."),
]);
/** A way to reach the family, and who may see each part of it. */
export const recruitingFamilyContactSchema = z.object({
  name: z.string().trim().max(120),
  email: z.union([
    z.literal(""),
    z.email("Use a full email address.").max(254),
  ]),
  emailToColleges: z.boolean(),
  emailToClub: z.boolean(),
  phone: mobile,
  phoneToColleges: z.boolean(),
  phoneToClub: z.boolean(),
});
/** Only an adult player or a verified guardian changes these. */
export const recruitingSharingSchema = z.object({
  sharesSchedule: z.boolean(),
  sharesWithClub: z.boolean(),
  listedPublicly: z.boolean(),
  clubOrganizationId: id.nullable(),
  /** Who colleges are asked to write to first. */
  contactRoute: z.enum(["club", "parent", "player"]),
  parent: recruitingFamilyContactSchema,
  player: recruitingFamilyContactSchema,
});

export const recruitingMyCollegeSchema = z.object({
  college: recruitingCollegeSchema,
  rank: z.number().int().min(1),
  stage: recruitingStageSchema,
  note: z.string(),
  visibleToCollege: z.boolean(),
  /** The program that matters to this player, and what it may do today. */
  program: recruitingProgramSchema.optional(),
  messagesOpenOn: day.optional(),
  messages: z.enum(["open", "closed", "check", "unknown"]),
  /** Set when this college marked them and may say so. */
  interest: recruitingInterestSchema.optional(),
});
export const recruitingInterestSummarySchema = z.object({
  /** Every college that marked them and shares it, named or not. */
  total: z.number().int().min(0),
  named: z
    .array(
      z.object({
        college: recruitingCollegeSchema,
        programs: z.array(recruitingProgramSchema).readonly(),
        interest: recruitingInterestSchema,
        since: iso,
      }),
    )
    .readonly(),
  /** Too early to name under the rules of their division. */
  unnamed: z.number().int().min(0),
  /** The first day one of the unnamed ones may be named. */
  nextNamedOn: day.optional(),
});

export const recruitingMineSchema = z.object({
  /** The caller, then the juniors they are the verified guardian of. */
  people: z
    .array(recruitingPersonSchema.extend({ isJunior: z.boolean() }))
    .readonly(),
  person: recruitingPersonSchema.extend({ isJunior: z.boolean() }),
  status: z.enum(["draft", "live", "paused"]),
  fields: recruitingProfileFieldsSchema,
  /** Resolved from `fields.commitment`, or what the club recorded. */
  commitment: recruitingCommitmentSchema.optional(),
  sharing: recruitingSharingSchema,
  /** The caller may put it up and change who sees it. */
  canAllow: z.boolean(),
  /** Why it can't go up yet, in words; empty when it can. */
  missing: z.array(z.string()).readonly(),
  /** Too young for a recruiting profile. */
  tooYoung: z.boolean(),
  clubs: z.array(z.object({ id, name: z.string() })).readonly(),
  colleges: z.array(recruitingMyCollegeSchema).readonly(),
  interest: recruitingInterestSummarySchema,
});

const forPerson = { personId: id.optional(), idempotencyKey: key };
export const recruitingSaveProfileInputSchema = z.object({
  ...forPerson,
  fields: recruitingProfileFieldsSchema,
});
export const recruitingSaveSharingInputSchema = z.object({
  ...forPerson,
  sharing: recruitingSharingSchema,
});
export const recruitingSetStatusInputSchema = z.object({
  ...forPerson,
  status: z.enum(["live", "paused"]),
  /** Going up is a decision a person makes, with what is shared on screen. */
  confirmed: z.literal(true),
});
/** The whole list, best first. */
export const recruitingSaveCollegesInputSchema = z.object({
  ...forPerson,
  colleges: z
    .array(
      z.object({
        universityId: recruitingUniversityIdSchema,
        stage: recruitingStageSchema,
        note: z.string().trim().max(500),
        visibleToCollege: z.boolean(),
      }),
    )
    .max(40)
    .refine(
      (list) => new Set(list.map((c) => c.universityId)).size === list.length,
      "Each college can be on the list once.",
    ),
});

/* The club's side ----------------------------------------------------------- */

export const recruitingClubContactSchema = z.object({
  name: z.string().trim().min(1, "Who should colleges ask for?").max(120),
  title: z.string().trim().max(80),
  email: z.email("Use a full email address.").max(254),
  phone: z
    .union([z.literal(""), z.string().regex(/^\+[1-9]\d{6,14}$/)])
    .default(""),
});
export const recruitingClubPlayerSchema = z.object({
  person: recruitingPersonSchema,
  gradYear: z.number().int().optional(),
  schoolYear: z.string().optional(),
  programs: z.array(recruitingProgramSchema).readonly(),
  positions: z.array(recruitingPositionSchema).readonly(),
  teamName: z.string().optional(),
  status: z.enum(["none", "draft", "live", "paused"]),
  commitment: recruitingCommitmentSchema.optional(),
  /** Their first three, when the family shares the list with the club. */
  topColleges: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        stage: recruitingStageSchema,
        label: z.string().optional(),
      }),
    )
    .readonly(),
  collegeCount: z.number().int().min(0),
  interest: recruitingInterestSummarySchema.optional(),
  /** False when the family keeps their list to themselves. */
  sharesWithClub: z.boolean(),
  /** What the family lets their club see, a parent's first. */
  contacts: z
    .array(
      z.object({
        whose: z.enum(["parent", "player"]),
        name: z.string(),
        email: z.string().optional(),
        phone: z.string().optional(),
      }),
    )
    .readonly(),
});
export const recruitingClubBoardSchema = z.object({
  players: z.array(recruitingClubPlayerSchema).readonly(),
  contact: recruitingClubContactSchema.optional(),
  canEdit: z.boolean(),
  summary: z.object({
    live: z.number().int(),
    withInterest: z.number().int(),
    colleges: z.number().int(),
    committed: z.number().int(),
  }),
});
export const recruitingSaveClubContactInputSchema =
  recruitingClubContactSchema.extend({ idempotencyKey: key });

/* The college's side -------------------------------------------------------- */

export const recruitingAccountSchema = z.object({
  /** `club`: not a college account. */
  kind: z.enum(["club", "college"]),
  organization: z.object({ id, name: z.string() }),
  college: recruitingCollegeSchema.optional(),
  programs: z.array(recruitingProgramSchema).readonly(),
  status: z.enum(["pending", "verified", "declined"]).optional(),
  reviewNote: z.string().optional(),
  roleTitle: z.string().optional(),
  staffPageUrl: z.string().optional(),
  sharesInterest: z.boolean().optional(),
  /** Other Duna accounts of the same school. */
  siblings: z
    .array(
      z.object({
        organizationId: id,
        name: z.string(),
        programs: z.array(recruitingProgramSchema).readonly(),
        status: z.enum(["pending", "verified", "declined"]),
      }),
    )
    .readonly(),
  joinRequests: z
    .array(
      z.object({
        id,
        person: recruitingPersonSchema,
        email: z.string().optional(),
        message: z.string().optional(),
        createdAt: iso,
      }),
    )
    .readonly(),
  canManage: z.boolean(),
  aiConfigured: z.boolean(),
});
export const recruitingStartCollegeInputSchema = z.object({
  universityId: recruitingUniversityIdSchema,
  programs: z
    .array(recruitingProgramSchema)
    .min(1, "Choose at least one program."),
  roleTitle: z.string().trim().max(80).default(""),
  staffPageUrl: z.union([z.literal(""), link]).default(""),
  idempotencyKey: key,
});
export const recruitingSaveAccountInputSchema = z.object({
  programs: z.array(recruitingProgramSchema).min(1),
  sharesInterest: z.boolean(),
  idempotencyKey: key,
});
export const recruitingCollegeAccountsInputSchema = z.object({
  universityId: recruitingUniversityIdSchema,
});
/** What someone setting up sees: names only, never people. */
export const recruitingCollegeAccountsSchema = z.object({
  college: recruitingCollegeSchema,
  accounts: z
    .array(
      z.object({
        organizationId: id,
        name: z.string(),
        programs: z.array(recruitingProgramSchema).readonly(),
        asked: z.boolean(),
      }),
    )
    .readonly(),
});
export const recruitingAskToJoinInputSchema = z.object({
  organizationId: id,
  message: z.string().trim().max(300).default(""),
  idempotencyKey: key,
});
export const recruitingAnswerJoinInputSchema = z.object({
  id,
  accept: z.boolean(),
  role: z.enum(["manager", "coach"]).default("coach"),
  confirmed: z.literal(true),
  idempotencyKey: key,
});
export const recruitingDoneSchema = z.object({ ok: z.literal(true) });

export const recruitingSearchInputSchema = z.object({
  q: z.string().trim().max(80).default(""),
  program: recruitingProgramSchema.optional(),
  gradYears: z.array(recruitingGradYearSchema).max(6).default([]),
  positions: z.array(recruitingPositionSchema).max(9).default([]),
  countries: z.array(countrySchema).max(12).default([]),
  states: z.array(z.string().trim().min(2).max(60)).max(12).default([]),
  minHeightMm: z.number().int().min(1000).max(2600).optional(),
  minGpa: z.number().min(0).max(5).optional(),
  uncommittedOnly: z.boolean().default(false),
  interestedInUs: z.boolean().default(false),
  withFilm: z.boolean().default(false),
  /** Only the players this college marked, or on one of its lists. */
  marked: z.boolean().default(false),
  listId: id.optional(),
  /** Entered in this tournament. */
  sessionId: id.optional(),
  sort: z.enum(["recent", "class", "height", "name"]).default("recent"),
  page: z.number().int().min(0).max(200).default(0),
});
export const recruitingListSchema = z.object({
  id,
  name: z.string(),
  players: z.number().int().min(0),
});
export const recruitingSearchResultsSchema = z.object({
  players: z.array(recruitingPlayerCardSchema).readonly(),
  total: z.number().int().min(0),
  pageSize: z.number().int(),
  lists: z.array(recruitingListSchema).readonly(),
});

export const recruitingTournamentSchema = z.object({
  sessionId: id,
  title: z.string(),
  startsAt: iso,
  endsAt: iso,
  timezone: z.string(),
  place: z.string().optional(),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  /** This college's marked players who are entered. */
  marked: z
    .array(
      z.object({
        person: recruitingPersonSchema,
        interest: recruitingInterestSchema,
        gradYear: z.number().int().optional(),
        team: z.string().optional(),
        division: z.string().optional(),
      }),
    )
    .readonly(),
  /** Other live profiles of its programs who are entered. */
  others: z.number().int().min(0),
  /** Marks weighed: an offer counts more than someone being watched. */
  score: z.number(),
  /** What the program may do there on the first day. */
  period: z.enum(["contact", "evaluation", "quiet", "dead"]).optional(),
  watch: z.enum(["open", "closed", "check", "unknown"]),
});
export const recruitingTournamentsInputSchema = z.object({
  listId: id.optional(),
  program: recruitingProgramSchema.optional(),
});
export const recruitingTournamentsSchema = z.object({
  tournaments: z.array(recruitingTournamentSchema).readonly(),
  markedPlayers: z.number().int(),
  /** Marked players with nothing on Duna ahead, or who keep it private. */
  withoutTournament: z.number().int(),
});

export const recruitingContactWhoseSchema = z.enum([
  "club",
  "parent",
  "player",
]);
export const recruitingPlayerInputSchema = z.object({ personId: id });
export const recruitingPlayerSchema = recruitingPlayerCardSchema.extend({
  highSchool: z.string().optional(),
  academicInterests: z.string().optional(),
  about: z.string().optional(),
  /** A Duna video plays here; a link opens the page it names. */
  films: z
    .array(
      z.object({
        title: z.string(),
        url: z.string().optional(),
        videoId: id.optional(),
        posterUrl: z.string().optional(),
        durationSeconds: z.number().optional(),
      }),
    )
    .readonly(),
  note: z.string().optional(),
  duna: z
    .object({ rating: z.number().optional(), confidence: z.string() })
    .optional(),
  teams: z
    .array(
      z.object({
        name: z.string(),
        club: z.string(),
        jerseyNumber: z.number().int().optional(),
        from: day,
        to: day.optional(),
      }),
    )
    .readonly(),
  tournaments: z
    .array(
      z.object({
        sessionId: id,
        title: z.string(),
        startsAt: iso,
        place: z.string().optional(),
        division: z.string().optional(),
        watch: z.enum(["open", "closed", "check", "unknown"]),
      }),
    )
    .readonly(),
  /** Per program of this college: what the rules allow with them today. */
  rules: z
    .array(
      z.object({
        program: recruitingProgramSchema,
        label: z.string().optional(),
        actions: z.array(recruitingActionStatusSchema).readonly(),
      }),
    )
    .readonly(),
  /** Whom the look-up would name, first choice first. */
  contact: z.object({
    people: z
      .array(
        z.object({
          whose: recruitingContactWhoseSchema,
          name: z.string(),
          email: z.boolean(),
          phone: z.boolean(),
        }),
      )
      .readonly(),
    /** The family shares more, once this college's rules allow it. */
    later: z.object({ opensOn: day.optional() }).optional(),
  }),
  lists: z.array(recruitingListSchema).readonly(),
});
/** Asked for on purpose, and written down. */
export const recruitingContactSchema = z.object({
  /** First choice first. */
  people: z
    .array(
      z.object({
        whose: recruitingContactWhoseSchema,
        name: z.string(),
        title: z.string().optional(),
        email: z.string().optional(),
        phone: z.string().optional(),
        clubName: z.string().optional(),
      }),
    )
    .min(1)
    .readonly(),
});
export const recruitingPlayFilmInputSchema = z.object({
  personId: id,
  videoId: id,
});
/** A short-lived way to play one film; nothing here can be shared on. */
export const recruitingFilmPlaybackSchema = z.object({
  title: z.string(),
  sourceUrl: z.string().optional(),
  embedUrl: z.string().optional(),
  posterUrl: z.string().optional(),
});
export const recruitingContactInputSchema = z.object({
  personId: id,
  idempotencyKey: key,
});
export const recruitingFavoriteInputSchema = z.object({
  personId: id,
  /** Null takes the mark off. */
  interest: recruitingInterestSchema.nullable(),
  shared: z.boolean().default(true),
  note: z.string().trim().max(2000).optional(),
  idempotencyKey: key,
});
export const recruitingSaveListInputSchema = z.object({
  id: id.optional(),
  name: z.string().trim().min(1, "Name the list.").max(60),
  idempotencyKey: key,
});
export const recruitingDeleteListInputSchema = z.object({
  id,
  confirmed: z.literal(true),
  idempotencyKey: key,
});
export const recruitingListPlayerInputSchema = z.object({
  listId: id,
  personId: id,
  on: z.boolean(),
  idempotencyKey: key,
});
export const recruitingListsSchema = z.object({
  lists: z.array(recruitingListSchema).readonly(),
});

/* Public -------------------------------------------------------------------- */

export const recruitingPublicPlayersInputSchema = z.object({
  gradYear: recruitingGradYearSchema.optional(),
  program: recruitingProgramSchema.optional(),
  position: recruitingPositionSchema.optional(),
  country: countrySchema.optional(),
  state: z.string().trim().max(60).optional(),
  page: z.number().int().min(0).max(100).default(0),
});
/** No club, film, school, schedule or contact: those are for colleges. */
export const recruitingPublicPlayersSchema = z.object({
  players: z
    .array(
      z.object({
        name: z.string(),
        initials: z.string(),
        gradYear: z.number().int().optional(),
        programs: z.array(recruitingProgramSchema).readonly(),
        positions: z.array(recruitingPositionSchema).readonly(),
        country: countrySchema.optional(),
        state: z.string().optional(),
        heightMm: z.number().int().optional(),
        committedTo: z.string().optional(),
      }),
    )
    .readonly(),
  total: z.number().int(),
  pageSize: z.number().int(),
});

/* Admin --------------------------------------------------------------------- */

export const recruitingAdminSchema = z.object({
  accounts: z
    .array(
      z.object({
        organizationId: id,
        name: z.string(),
        college: recruitingCollegeSchema,
        programs: z.array(recruitingProgramSchema).readonly(),
        status: z.enum(["pending", "verified", "declined"]),
        askedBy: recruitingPersonSchema.optional(),
        email: z.string().optional(),
        /** The email is on the school's own domain; students' are too. */
        schoolEmail: z.boolean(),
        roleTitle: z.string().optional(),
        staffPageUrl: z.string().optional(),
        createdAt: iso,
      }),
    )
    .readonly(),
  proposals: z
    .array(
      z.object({
        id,
        key: z.string(),
        summary: z.string(),
        sources: z
          .array(z.object({ title: z.string(), url: z.string() }))
          .readonly(),
        current: recruitingRulebookSchema.optional(),
        proposed: recruitingRulebookSchema,
        createdAt: iso,
      }),
    )
    .readonly(),
  checks: z
    .array(
      z.object({
        key: z.string(),
        label: z.string(),
        result: z.enum(["no-change", "change-found", "failed", "never"]),
        summary: z.string().optional(),
        checkedAt: iso.optional(),
        overdue: z.boolean(),
      }),
    )
    .readonly(),
  aiConfigured: z.boolean(),
});
export const recruitingReviewAccountInputSchema = z.object({
  organizationId: id,
  decision: z.enum(["verified", "declined"]),
  note: z.string().trim().max(300).default(""),
  confirmed: z.literal(true),
  idempotencyKey: key,
});
export const recruitingReviewRulesInputSchema = z.object({
  id,
  decision: z.enum(["approve", "dismiss"]),
  confirmed: z.literal(true),
  idempotencyKey: key,
});
export const recruitingCheckRulesInputSchema = z.object({
  key: z.string().max(40),
  idempotencyKey: key,
});
export const recruitingConfirmProgramInputSchema = z
  .object({
    universityId: recruitingUniversityIdSchema,
    program: recruitingProgramSchema,
    offered: z.boolean(),
    body: recruitingBodySchema.optional(),
    division: recruitingDivisionSchema.optional(),
    idempotencyKey: key,
  })
  .refine(
    (input) =>
      !input.division || input.body === "ncaa" || input.body === "njcaa",
    "Only NCAA and NJCAA programs have a division.",
  );

export type RecruitingCollege = z.infer<typeof recruitingCollegeSchema>;
export type RecruitingCollegeSearch = z.infer<
  typeof recruitingCollegeSearchInputSchema
>;
export type RecruitingRulesView = z.infer<typeof recruitingRulesSchema>;
export type RecruitingPlayerCard = z.infer<typeof recruitingPlayerCardSchema>;
export type RecruitingPlayerDetail = z.infer<typeof recruitingPlayerSchema>;
export type RecruitingMine = z.infer<typeof recruitingMineSchema>;
export type RecruitingMyCollege = z.infer<typeof recruitingMyCollegeSchema>;
export type RecruitingProfileFields = z.infer<
  typeof recruitingProfileFieldsSchema
>;
export type RecruitingSharing = z.infer<typeof recruitingSharingSchema>;
export type RecruitingInterestSummary = z.infer<
  typeof recruitingInterestSummarySchema
>;
export type RecruitingClubBoard = z.infer<typeof recruitingClubBoardSchema>;
export type RecruitingClubPlayer = z.infer<typeof recruitingClubPlayerSchema>;
export type RecruitingAccount = z.infer<typeof recruitingAccountSchema>;
export type RecruitingCollegeAccounts = z.infer<
  typeof recruitingCollegeAccountsSchema
>;
export type RecruitingSearch = z.infer<typeof recruitingSearchInputSchema>;
export type RecruitingSearchResults = z.infer<
  typeof recruitingSearchResultsSchema
>;
export type RecruitingTournaments = z.infer<typeof recruitingTournamentsSchema>;
export type RecruitingTournament = z.infer<typeof recruitingTournamentSchema>;
export type RecruitingLists = z.infer<typeof recruitingListsSchema>;
export type RecruitingFilmItem = z.infer<typeof recruitingFilmSchema>;
export type RecruitingFamilyContact = z.infer<
  typeof recruitingFamilyContactSchema
>;
export type RecruitingVideo = z.infer<typeof recruitingVideoSchema>;
export type RecruitingFilmPlayback = z.infer<
  typeof recruitingFilmPlaybackSchema
>;
export type RecruitingContact = z.infer<typeof recruitingContactSchema>;
export type RecruitingAdmin = z.infer<typeof recruitingAdminSchema>;
export type RecruitingPublicPlayers = z.infer<
  typeof recruitingPublicPlayersSchema
>;
