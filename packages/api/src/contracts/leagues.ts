/**
 * Contracts: League seasons (docs/product/leagues.md). One shape per surface:
 * the operator's full season (HQ), a player's own league ("my league") and the
 * public season page. Public shapes carry team names only, never people.
 */
import { z } from "zod";

const id = z.uuid();
const dateTime = z.iso.datetime();
const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const localTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const leagueStatusSchema = z.enum([
  "draft",
  "registration-open",
  "registration-closed",
  "scheduled",
  "in-season",
  "playoffs",
  "completed",
  "cancelled",
]);
export const leagueActionSchema = z.enum([
  "open-registration",
  "close-registration",
  "reopen-registration",
  "publish-schedule",
  "start-season",
  "advance-week",
  "start-playoffs",
  "complete",
  "cancel",
]);
export const leagueFormatSchema = z.enum(["fixed-teams", "individual"]);
export const leaguePriceBasisSchema = z.enum(["team", "player"]);
export const leagueTiebreakerSchema = z.enum([
  "head-to-head",
  "set-ratio",
  "point-ratio",
  "points-for",
  "fewest-forfeits",
  "coin-flip",
]);
export const leagueFixtureStatusSchema = z.enum([
  "scheduled",
  "reported",
  "disputed",
  "final",
  "bye",
  "cancelled",
]);

export const leagueNightSchema = z
  .object({
    weekday: z.number().int().min(0).max(6),
    startsAt: localTime,
    endsAt: localTime,
  })
  .refine((night) => night.endsAt > night.startsAt, {
    message: "A night ends after it starts.",
  });
export const leagueCourtSchema = z.object({
  label: z.string().trim().min(1).max(64),
  courtId: id.optional(),
});
export const leaguePlayoffSchema = z.object({
  teams: z.number().int().min(2).max(32),
  thirdPlace: z.boolean(),
});
export const leagueMatchFormatSchema = z.object({
  sets: z.union([z.literal(1), z.literal(3)]),
  pointsTo: z.number().int().min(7).max(31),
});
export const leagueSetSchema = z.object({
  a: z.number().int().min(0).max(99),
  b: z.number().int().min(0).max(99),
});

/** Everything a club decides about a season. */
export const leagueSeasonSettingsSchema = z.object({
  name: z.string().trim().min(2).max(120),
  summary: z.string().trim().max(600).optional(),
  format: leagueFormatSchema,
  teamSize: z.number().int().min(1).max(8),
  weeks: z.number().int().min(1).max(52),
  startsOn: localDate,
  timezone: z.string().min(3).max(64),
  nights: z.array(leagueNightSchema).min(1).max(7),
  venueId: id.optional(),
  courts: z.array(leagueCourtSchema).min(1).max(24),
  matchMinutes: z.number().int().min(10).max(240),
  roundsPerWeek: z.number().int().min(1).max(4),
  matchFormat: leagueMatchFormatSchema,
  priceMinor: z.number().int().min(0).max(10_000_000),
  currency: z.string().regex(/^[A-Z]{3}$/),
  priceBasis: leaguePriceBasisSchema,
  rosterMin: z.number().int().min(1).max(16),
  rosterMax: z.number().int().min(1).max(16),
  subsAllowed: z.boolean(),
  subApprovalRequired: z.boolean(),
  tiebreakers: z.array(leagueTiebreakerSchema).max(6),
  playoff: leaguePlayoffSchema.nullable(),
  /**
   * When entries stop being taken as places. After it, new teams and players
   * go on the waitlist, exactly as when the club closes registration by hand.
   * `null` clears it.
   */
  registrationClosesAt: dateTime.nullable().optional(),
});
export type LeagueSeasonSettings = z.infer<typeof leagueSeasonSettingsSchema>;

export const leagueCreateInputSchema = leagueSeasonSettingsSchema.extend({
  divisions: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(80),
        maxTeams: z.number().int().min(2).max(64).optional(),
      }),
    )
    .min(1)
    .max(12),
});
export type LeagueCreateInput = z.infer<typeof leagueCreateInputSchema>;

export const leagueUpdateInputSchema = z.object({
  seasonId: id,
  version: z.number().int().min(1),
  settings: leagueSeasonSettingsSchema.partial(),
  divisions: z
    .array(
      z.object({
        id: id.optional(),
        name: z.string().trim().min(1).max(80),
        maxTeams: z.number().int().min(2).max(64).optional(),
      }),
    )
    .min(1)
    .max(12)
    .optional(),
});

export const leagueSeasonIdInputSchema = z.object({ seasonId: id });
export const leagueTransitionInputSchema = z.object({
  seasonId: id,
  action: leagueActionSchema,
  /** Required to cancel: it is shown to players with the refund. */
  reason: z.string().trim().max(500).optional(),
});
export const leagueAddTeamInputSchema = z.object({
  seasonId: id,
  divisionId: id,
  name: z.string().trim().min(2).max(80),
  memberPersonIds: z.array(id).max(16),
  captainPersonId: id.optional(),
});
export const leagueTeamInputSchema = z.object({ teamId: id });
export const leagueFormTeamsInputSchema = z.object({
  seasonId: id,
  divisionId: id,
});
export const leagueEnterResultInputSchema = z.object({
  fixtureId: id,
  sets: z.array(leagueSetSchema).max(5),
  forfeitTeamId: id.optional(),
});
export const leagueRainOutInputSchema = z.object({
  seasonId: id,
  weekId: id,
  note: z.string().trim().min(2).max(240),
});
export const leagueRescheduleInputSchema = z.object({
  fixtureId: id,
  weekId: id,
  date: localDate,
  time: localTime,
  courtLabel: z.string().trim().min(1).max(64),
});
export const leagueDecideSubInputSchema = z.object({
  subId: id,
  approve: z.boolean(),
});
export const leagueWeekInputSchema = z.object({ seasonId: id, weekId: id });

export const leagueJoinInputSchema = z.object({
  seasonId: id,
  divisionId: id,
  mode: z.enum(["team", "join-team", "individual", "sub"]),
  teamName: z.string().trim().min(2).max(80).optional(),
  joinCode: z.string().trim().min(4).max(16).optional(),
  successUrl: z.url(),
  cancelUrl: z.url(),
  idempotencyKey: z.string().min(8).max(128),
});
export const leaguePayInputSchema = z.object({
  registrationId: id,
  successUrl: z.url(),
  cancelUrl: z.url(),
  idempotencyKey: z.string().min(8).max(128),
});
export const leagueFixtureInputSchema = z.object({ fixtureId: id });
export const leagueReportInputSchema = z.object({
  fixtureId: id,
  sets: z.array(leagueSetSchema).min(1).max(5),
});
export const leagueDisputeInputSchema = z.object({
  fixtureId: id,
  reason: z.string().trim().min(5).max(500),
});
export const leagueRequestSubInputSchema = z.object({
  seasonId: id,
  weekId: id,
  teamId: id,
  subPersonId: id,
  replacesPersonId: id.optional(),
});
export const leaguePublicSeasonInputSchema = z.object({
  organizationSlug: z.string().min(1).max(96),
  seasonSlug: z.string().min(1).max(96),
});
export const leaguePublicClubInputSchema = z.object({
  organizationSlug: z.string().min(1).max(96),
});

// ---------------------------------------------------------------- outputs

export const leagueStandingSchema = z.object({
  teamId: id,
  teamName: z.string(),
  rank: z.number().int(),
  played: z.number().int(),
  wins: z.number().int(),
  losses: z.number().int(),
  setsFor: z.number().int(),
  setsAgainst: z.number().int(),
  pointsFor: z.number().int(),
  pointsAgainst: z.number().int(),
  forfeits: z.number().int(),
  tiebreak: z.array(z.string()),
});

export const leagueFixtureSchema = z.object({
  id,
  divisionId: id,
  weekId: id,
  phase: z.enum(["regular", "playoffs"]),
  round: z.number().int(),
  bracketLabel: z.string().nullable(),
  teamAId: id.nullable(),
  teamBId: id.nullable(),
  teamAName: z.string().nullable(),
  teamBName: z.string().nullable(),
  courtLabel: z.string().nullable(),
  startsAt: dateTime.nullable(),
  status: leagueFixtureStatusSchema,
  sets: z.array(leagueSetSchema),
  winnerTeamId: id.nullable(),
  forfeitTeamId: id.nullable(),
  reportedByTeamId: id.nullable(),
  reportedAt: dateTime.nullable(),
  disputeReason: z.string().nullable(),
  resultSource: z.enum(["players", "operator", "auto-accept"]).nullable(),
});
export type LeagueFixture = z.infer<typeof leagueFixtureSchema>;

export const leagueWeekSchema = z.object({
  id,
  phase: z.enum(["regular", "playoffs"]),
  weekNumber: z.number().int(),
  playOn: localDate,
  originalPlayOn: localDate.nullable(),
  note: z.string().nullable(),
  fixtures: z.array(leagueFixtureSchema),
});

export const leagueDivisionSummarySchema = z.object({
  id,
  name: z.string(),
  maxTeams: z.number().int().nullable(),
  teams: z.number().int(),
  waitlisted: z.number().int(),
  championTeamName: z.string().nullable(),
});

export const leagueSeasonSummarySchema = z.object({
  id,
  slug: z.string(),
  name: z.string(),
  summary: z.string().nullable(),
  status: leagueStatusSchema,
  format: leagueFormatSchema,
  teamSize: z.number().int(),
  weeks: z.number().int(),
  currentWeek: z.number().int(),
  startsOn: localDate,
  timezone: z.string(),
  nights: z.array(leagueNightSchema),
  priceMinor: z.number().int(),
  currency: z.string(),
  priceBasis: leaguePriceBasisSchema,
  playoff: leaguePlayoffSchema.nullable(),
  divisions: z.array(leagueDivisionSummarySchema),
  nextPlayOn: localDate.nullable(),
});
export type LeagueSeasonSummary = z.infer<typeof leagueSeasonSummarySchema>;

export const leagueRosterEntrySchema = z.object({
  registrationId: id,
  personId: id,
  displayName: z.string(),
  role: z.enum(["captain", "player", "sub"]),
  status: z.enum([
    "pending-payment",
    "confirmed",
    "waitlisted",
    "cancelled",
    "refunded",
  ]),
});

export const leagueTeamSchema = z.object({
  id,
  divisionId: id,
  name: z.string(),
  status: z.enum(["pending-payment", "registered", "waitlisted", "withdrawn"]),
  seed: z.number().int().nullable(),
  captainPersonId: id.nullable(),
  roster: z.array(leagueRosterEntrySchema),
});

export const leaguePlayoffDivisionSchema = z.object({
  divisionId: id,
  championTeamId: id.nullable(),
  runnerUpTeamId: id.nullable(),
  fixtures: z.array(leagueFixtureSchema),
});

export const leagueSeasonDetailSchema = leagueSeasonSummarySchema.extend({
  version: z.number().int(),
  settings: leagueSeasonSettingsSchema,
  divisionIds: z.array(id),
  cancelReason: z.string().nullable(),
  actions: z.array(
    z.object({
      action: leagueActionSchema,
      allowed: z.boolean(),
      reason: z.string().optional(),
    }),
  ),
  teams: z.array(leagueTeamSchema.extend({ joinCode: z.string() })),
  unplaced: z.array(leagueRosterEntrySchema.extend({ divisionId: id })),
  subPool: z.array(leagueRosterEntrySchema),
  /** Every week with its fixtures, in date order. */
  schedule: z.array(leagueWeekSchema),
  standings: z.array(
    z.object({ divisionId: id, rows: z.array(leagueStandingSchema) }),
  ),
  playoffs: z.array(leaguePlayoffDivisionSchema),
  subs: z.array(
    z.object({
      id,
      weekId: id,
      teamId: id,
      personId: id,
      displayName: z.string(),
      status: z.enum(["requested", "approved", "declined"]),
    }),
  ),
  history: z.array(
    z.object({
      action: z.string(),
      fromStatus: z.string(),
      toStatus: z.string(),
      week: z.number().int(),
      occurredAt: dateTime,
      reason: z.string().nullable(),
    }),
  ),
  paidRegistrations: z.number().int(),
});
export type LeagueSeasonDetail = z.infer<typeof leagueSeasonDetailSchema>;

export const leagueSeasonListSchema = z.object({
  seasons: z.array(leagueSeasonSummarySchema),
});

export const leagueSchedulePreviewSchema = z.object({
  weeks: z.array(
    z.object({
      week: z.number().int(),
      date: localDate,
      matches: z.array(
        z.object({
          divisionId: id,
          teamAName: z.string(),
          teamBName: z.string(),
          date: localDate,
          time: localTime,
          court: z.string(),
        }),
      ),
      byes: z.array(z.object({ divisionId: id, teamName: z.string() })),
    }),
  ),
});

export const leagueMutationOutputSchema = z.object({
  seasonId: id,
  status: leagueStatusSchema,
  currentWeek: z.number().int(),
  version: z.number().int(),
});

export const leagueTransitionOutputSchema = leagueMutationOutputSchema.extend({
  notified: z.number().int(),
  refunds: z
    .object({ requested: z.number().int(), failed: z.number().int() })
    .optional(),
});

/** The public season page: team names only. */
export const leaguePublicSeasonSchema = leagueSeasonSummarySchema.extend({
  organization: z.object({ slug: z.string(), name: z.string() }),
  demo: z.boolean(),
  courts: z.array(z.string()),
  teams: z.array(
    z.object({
      id,
      divisionId: id,
      name: z.string(),
      status: z.enum(["registered", "waitlisted"]),
    }),
  ),
  /** Every week with its fixtures, in date order. */
  schedule: z.array(leagueWeekSchema),
  standings: z.array(
    z.object({ divisionId: id, rows: z.array(leagueStandingSchema) }),
  ),
  playoffs: z.array(leaguePlayoffDivisionSchema),
  registration: z.object({
    /** Entries take places now (status open and the deadline not passed). */
    open: z.boolean(),
    /** Entries go on the waitlist. */
    waitlist: z.boolean(),
    /** The deadline, while it is still ahead or just passed. */
    closesAt: dateTime.nullable(),
  }),
  /** How a night plays: what a player needs to know before joining. */
  play: z.object({
    matchMinutes: z.number().int(),
    roundsPerWeek: z.number().int(),
    matchFormat: leagueMatchFormatSchema,
    rosterMin: z.number().int(),
    rosterMax: z.number().int(),
    subsAllowed: z.boolean(),
    subApprovalRequired: z.boolean(),
  }),
});
export type LeaguePublicSeason = z.infer<typeof leaguePublicSeasonSchema>;

export const leaguePublicClubSeasonsSchema = z.object({
  demo: z.boolean(),
  seasons: z.array(leagueSeasonSummarySchema),
});

/** A player's own league: their team, this week's match, roster, standings. */
export const leagueMySeasonSchema = z.object({
  season: leaguePublicSeasonSchema,
  registration: leagueRosterEntrySchema.extend({ divisionId: id }),
  team: leagueTeamSchema.extend({ joinCode: z.string().nullable() }).nullable(),
  thisWeek: leagueFixtureSchema.nullable(),
  myFixtures: z.array(leagueFixtureSchema),
  subPool: z.array(z.object({ personId: id, displayName: z.string() })),
  mySubs: z.array(
    z.object({
      id,
      weekId: id,
      teamId: id,
      displayName: z.string(),
      status: z.enum(["requested", "approved", "declined"]),
    }),
  ),
});

export const leagueMySeasonsSchema = z.object({
  seasons: z.array(
    z.object({
      season: leagueSeasonSummarySchema,
      organizationSlug: z.string(),
      teamName: z.string().nullable(),
      registrationStatus: leagueRosterEntrySchema.shape.status,
      thisWeek: leagueFixtureSchema.nullable(),
    }),
  ),
});

export type LeagueMySeasons = z.infer<typeof leagueMySeasonsSchema>;

export const leagueJoinOutputSchema = z.object({
  registrationId: id,
  teamId: id.nullable(),
  joinCode: z.string().nullable(),
  status: leagueRosterEntrySchema.shape.status,
  checkout: z
    .object({
      orderId: id,
      checkoutUrl: z.string().optional(),
      demoPaymentSimulated: z.boolean(),
    })
    .nullable(),
});

export const leagueResultOutputSchema = z.object({
  fixtureId: id,
  status: leagueFixtureStatusSchema,
  winnerTeamId: id.nullable(),
});
