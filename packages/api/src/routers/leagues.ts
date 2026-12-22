/**
 * Router seam: league seasons (docs/product/leagues.md). Shapes in
 * ../contracts/leagues.ts; behaviour in ../services/leagues.
 *
 * Mounted once in ../router.ts:
 *   operator.leagues  organizationProcedure("sessions:read") to read;
 *                     "sessions:write" to change (the service re-checks, and
 *                     cancelling a season with paid entries also needs
 *                     payments:write because it refunds them).
 *   player.leagues    protectedProcedure: my seasons, my league, join, pay,
 *                     report / confirm / dispute a result, ask for a sub.
 *   public.leagues    publicProcedure: a club's seasons and a season page
 *                     (team names only, never people).
 *
 * Demo mode (no database) shows one in-memory season to HQ
 * (./services/leagues/demo-fixture.ts) and refuses every write.
 */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  organizationProcedure,
  protectedProcedure,
  publicProcedure,
  rateLimitMiddleware,
  router,
} from "../auth";
import type { ApiActor } from "../context";
import {
  leagueAddTeamInputSchema,
  leagueCreateInputSchema,
  leagueDecideSubInputSchema,
  leagueDisputeInputSchema,
  leagueEnterResultInputSchema,
  leagueFixtureInputSchema,
  leagueFormTeamsInputSchema,
  leagueJoinInputSchema,
  leagueJoinOutputSchema,
  leagueMySeasonSchema,
  leagueMySeasonsSchema,
  leaguePayInputSchema,
  leaguePublicClubInputSchema,
  leaguePublicClubSeasonsSchema,
  leaguePublicSeasonInputSchema,
  leaguePublicSeasonSchema,
  leagueRainOutInputSchema,
  leagueReportInputSchema,
  leagueRequestSubInputSchema,
  leagueRescheduleInputSchema,
  leagueResultOutputSchema,
  leagueSchedulePreviewSchema,
  leagueSeasonDetailSchema,
  leagueSeasonIdInputSchema,
  leagueSeasonListSchema,
  leagueTeamInputSchema,
  leagueTransitionInputSchema,
  leagueTransitionOutputSchema,
  leagueUpdateInputSchema,
  leagueWeekInputSchema,
} from "../contracts/leagues";
import { usesDemoData } from "../services/data-source";
import * as service from "../services/leagues";
import {
  DEMO_LEAGUE_SEASON_ID,
  DEMO_LEAGUE_ORGANIZATION,
  demoLeagueSeason,
  demoLeagueSeasons,
  demoPublicSeason,
} from "../services/leagues/demo-fixture";

const read = organizationProcedure("sessions:read");
const write = organizationProcedure("sessions:write");
const playerWrites = rateLimitMiddleware({
  id: "league-player-write",
  capacity: 30,
  refillPerMinute: 15,
});

function context(ctx: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly requestId: string;
  readonly now: Date;
  readonly ipAddress?: string;
}): service.LeagueContext {
  return {
    actor: ctx.actor,
    organizationId: ctx.organizationId,
    requestId: ctx.requestId,
    now: ctx.now,
    ...(ctx.ipAddress ? { ipAddress: ctx.ipAddress } : {}),
  };
}

function noDemoWrites(): never {
  throw new TRPCError({
    code: "PRECONDITION_FAILED",
    message: "League seasons need the connected Duna database.",
  });
}

const teamResult = z.object({ teamId: z.uuid(), status: z.string() });

export const leaguesOperatorRouter = router({
  list: read.output(leagueSeasonListSchema).query(async ({ ctx }) => {
    if (usesDemoData()) return demoLeagueSeasons(ctx.now);
    return service.listSeasons(context(ctx));
  }),

  season: read
    .input(leagueSeasonIdInputSchema)
    .output(leagueSeasonDetailSchema)
    .query(async ({ ctx, input }) => {
      if (usesDemoData()) {
        if (input.seasonId !== DEMO_LEAGUE_SEASON_ID) {
          throw new TRPCError({ code: "NOT_FOUND" });
        }
        return demoLeagueSeason(ctx.now);
      }
      return service.seasonDetail(context(ctx), input.seasonId);
    }),

  create: write
    .input(leagueCreateInputSchema)
    .output(leagueSeasonDetailSchema)
    .mutation(async ({ ctx, input }) => {
      if (usesDemoData()) noDemoWrites();
      return service.createSeason(context(ctx), input);
    }),

  update: write
    .input(leagueUpdateInputSchema)
    .output(leagueSeasonDetailSchema)
    .mutation(async ({ ctx, input }) => {
      if (usesDemoData()) noDemoWrites();
      return service.updateSeason(context(ctx), input);
    }),

  transition: write
    .input(leagueTransitionInputSchema)
    .output(leagueTransitionOutputSchema)
    .mutation(async ({ ctx, input }) => {
      if (usesDemoData()) noDemoWrites();
      return service.transitionSeason(context(ctx), input);
    }),

  previewSchedule: read
    .input(leagueSeasonIdInputSchema)
    .output(leagueSchedulePreviewSchema)
    .query(async ({ ctx, input }) => {
      if (usesDemoData()) return { weeks: [] };
      return service.previewSchedule(context(ctx), input.seasonId);
    }),

  addTeam: write
    .input(leagueAddTeamInputSchema)
    .output(teamResult)
    .mutation(async ({ ctx, input }) => {
      if (usesDemoData()) noDemoWrites();
      return service.addLeagueTeam(context(ctx), input);
    }),

  withdrawTeam: write
    .input(leagueTeamInputSchema)
    .output(teamResult)
    .mutation(async ({ ctx, input }) => {
      if (usesDemoData()) noDemoWrites();
      return service.withdrawLeagueTeam(context(ctx), input.teamId);
    }),

  promoteTeam: write
    .input(leagueTeamInputSchema)
    .output(teamResult)
    .mutation(async ({ ctx, input }) => {
      if (usesDemoData()) noDemoWrites();
      return service.promoteLeagueTeam(context(ctx), input.teamId);
    }),

  formTeams: write
    .input(leagueFormTeamsInputSchema)
    .output(
      z.object({ teamIds: z.array(z.uuid()), unplaced: z.number().int() }),
    )
    .mutation(async ({ ctx, input }) => {
      if (usesDemoData()) noDemoWrites();
      return service.formLeagueTeamsFromSignups(context(ctx), input);
    }),

  enterResult: write
    .input(leagueEnterResultInputSchema)
    .output(leagueResultOutputSchema)
    .mutation(async ({ ctx, input }) => {
      if (usesDemoData()) noDemoWrites();
      return service.enterLeagueResult(context(ctx), input);
    }),

  rainOut: write
    .input(leagueRainOutInputSchema)
    .output(
      z.object({ weeksMoved: z.number().int(), notified: z.number().int() }),
    )
    .mutation(async ({ ctx, input }) => {
      if (usesDemoData()) noDemoWrites();
      return service.rainOutWeek(context(ctx), input);
    }),

  reschedule: write
    .input(leagueRescheduleInputSchema)
    .output(z.object({ fixtureId: z.uuid(), startsAt: z.iso.datetime() }))
    .mutation(async ({ ctx, input }) => {
      if (usesDemoData()) noDemoWrites();
      return service.rescheduleFixture(context(ctx), input);
    }),

  sendWeekReminder: write
    .input(leagueWeekInputSchema)
    .output(z.object({ notified: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      if (usesDemoData()) noDemoWrites();
      return service.sendWeekReminder(context(ctx), input);
    }),

  decideSub: write
    .input(leagueDecideSubInputSchema)
    .output(z.object({ subId: z.uuid(), status: z.string() }))
    .mutation(async ({ ctx, input }) => {
      if (usesDemoData()) noDemoWrites();
      return service.decideLeagueSub(context(ctx), input);
    }),
});

export const leaguesPlayerRouter = router({
  mySeasons: protectedProcedure
    .output(leagueMySeasonsSchema)
    .query(async ({ ctx }) => {
      if (usesDemoData()) return { seasons: [] };
      return service.mySeasons(ctx.actor, ctx.now);
    }),

  season: protectedProcedure
    .input(leagueSeasonIdInputSchema)
    .output(leagueMySeasonSchema)
    .query(async ({ ctx, input }) => {
      if (usesDemoData()) throw new TRPCError({ code: "NOT_FOUND" });
      return service.myLeagueSeason(ctx.actor, input.seasonId, ctx.now);
    }),

  join: protectedProcedure
    .use(playerWrites)
    .input(leagueJoinInputSchema)
    .output(leagueJoinOutputSchema)
    .mutation(async ({ ctx, input }) => {
      if (usesDemoData()) noDemoWrites();
      return service.joinSeason({
        ...input,
        actor: ctx.actor,
        requestId: ctx.requestId,
        now: ctx.now,
        ...(ctx.ipAddress ? { ipAddress: ctx.ipAddress } : {}),
      });
    }),

  pay: protectedProcedure
    .use(playerWrites)
    .input(leaguePayInputSchema)
    .output(leagueJoinOutputSchema)
    .mutation(async ({ ctx, input }) => {
      if (usesDemoData()) noDemoWrites();
      return service.payRegistration({
        ...input,
        actor: ctx.actor,
        requestId: ctx.requestId,
        now: ctx.now,
        ...(ctx.ipAddress ? { ipAddress: ctx.ipAddress } : {}),
      });
    }),

  reportResult: protectedProcedure
    .use(playerWrites)
    .input(leagueReportInputSchema)
    .output(leagueResultOutputSchema)
    .mutation(async ({ ctx, input }) => {
      if (usesDemoData()) noDemoWrites();
      return service.playerLeagueResult({
        actor: ctx.actor,
        fixtureId: input.fixtureId,
        command: { kind: "report", sets: input.sets },
        requestId: ctx.requestId,
        now: ctx.now,
      });
    }),

  confirmResult: protectedProcedure
    .use(playerWrites)
    .input(leagueFixtureInputSchema)
    .output(leagueResultOutputSchema)
    .mutation(async ({ ctx, input }) => {
      if (usesDemoData()) noDemoWrites();
      return service.playerLeagueResult({
        actor: ctx.actor,
        fixtureId: input.fixtureId,
        command: { kind: "confirm" },
        requestId: ctx.requestId,
        now: ctx.now,
      });
    }),

  disputeResult: protectedProcedure
    .use(playerWrites)
    .input(leagueDisputeInputSchema)
    .output(leagueResultOutputSchema)
    .mutation(async ({ ctx, input }) => {
      if (usesDemoData()) noDemoWrites();
      return service.playerLeagueResult({
        actor: ctx.actor,
        fixtureId: input.fixtureId,
        command: { kind: "dispute", reason: input.reason },
        requestId: ctx.requestId,
        now: ctx.now,
      });
    }),

  requestSub: protectedProcedure
    .use(playerWrites)
    .input(leagueRequestSubInputSchema)
    .output(z.object({ subId: z.uuid(), status: z.string() }))
    .mutation(async ({ ctx, input }) => {
      if (usesDemoData()) noDemoWrites();
      return service.requestLeagueSub({
        ...input,
        actor: ctx.actor,
        requestId: ctx.requestId,
        now: ctx.now,
      });
    }),
});

export const leaguesPublicRouter = router({
  /** A retired single-session league's event address → its season. */
  legacy: publicProcedure
    .input(z.object({ sessionSlug: z.string().min(1).max(96) }))
    .output(
      z
        .object({ organizationSlug: z.string(), seasonSlug: z.string() })
        .nullable(),
    )
    .query(async ({ input }) => {
      if (usesDemoData()) return null;
      return service.seasonForLegacyEvent(input.sessionSlug);
    }),

  clubSeasons: publicProcedure
    .input(leaguePublicClubInputSchema)
    .output(leaguePublicClubSeasonsSchema)
    .query(async ({ ctx, input }) => {
      if (usesDemoData()) return { demo: false, seasons: [] };
      return service.publicClubSeasons({ ...input, now: ctx.now });
    }),

  season: publicProcedure
    .input(leaguePublicSeasonInputSchema)
    .output(leaguePublicSeasonSchema)
    .query(async ({ ctx, input }) => {
      if (usesDemoData()) {
        const season =
          input.organizationSlug === DEMO_LEAGUE_ORGANIZATION.slug
            ? demoPublicSeason(input.seasonSlug, ctx.now)
            : null;
        if (!season) throw new TRPCError({ code: "NOT_FOUND" });
        return season;
      }
      return service.publicSeason({ ...input, now: ctx.now });
    }),
});
