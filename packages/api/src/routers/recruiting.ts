/**
 * Router seam: recruiting. Mounted once in ../router.ts as
 * `operator.recruiting`, `player.recruiting`, `public.recruiting` and
 * `admin.recruiting`. Shapes: ../contracts/recruiting.ts. Rules:
 * docs/product/recruiting.md.
 *
 * A player procedure answers for the caller or a junior they are the
 * verified guardian of. A college procedure refuses until a person has
 * confirmed the account. Every procedure has a demo branch that saves
 * nothing.
 */
import { TRPCError } from "@trpc/server";
import {
  adminProcedure,
  organizationProcedure,
  protectedProcedure,
  publicProcedure,
  rateLimitMiddleware,
  router,
} from "../auth";
import type { ApiContext } from "../context";
import {
  recruitingAnswerJoinInputSchema,
  recruitingAskToJoinInputSchema,
  recruitingCheckRulesInputSchema,
  recruitingCollegeAccountsInputSchema,
  recruitingCollegeSearchInputSchema,
  recruitingConfirmProgramInputSchema,
  recruitingContactInputSchema,
  recruitingDeleteListInputSchema,
  recruitingFavoriteInputSchema,
  recruitingListPlayerInputSchema,
  recruitingMineInputSchema,
  recruitingPlayerInputSchema,
  recruitingPlayFilmInputSchema,
  recruitingPublicPlayersInputSchema,
  recruitingReviewAccountInputSchema,
  recruitingReviewRulesInputSchema,
  recruitingRulesInputSchema,
  recruitingSaveAccountInputSchema,
  recruitingSaveClubContactInputSchema,
  recruitingSaveCollegesInputSchema,
  recruitingSaveListInputSchema,
  recruitingSaveProfileInputSchema,
  recruitingSaveSharingInputSchema,
  recruitingSearchInputSchema,
  recruitingSetStatusInputSchema,
  recruitingStartCollegeInputSchema,
  recruitingTournamentsInputSchema,
} from "../contracts/recruiting";
import { executeIdempotent } from "../idempotency";
import {
  recruitingAccountOutput,
  recruitingAdminOutput,
  recruitingClubBoardOutput,
  recruitingCollegeAccountsOutput,
  recruitingCollegeResultsOutput,
  recruitingContactOutput,
  recruitingDoneOutput,
  recruitingFilmPlaybackOutput,
  recruitingListsOutput,
  recruitingMineOutput,
  recruitingPlayerOutput,
  recruitingPublicPlayersOutput,
  recruitingRulesOutput,
  recruitingSearchResultsOutput,
  recruitingTournamentsOutput,
  recruitingVideosOutput,
} from "../router-outputs";
import { usesDemoData } from "../services/data-source";
import * as service from "../services/recruiting";
import * as demo from "../services/recruiting/demo";
import { toPeopleTrpcError } from "./people";
import { z } from "zod";

const read = organizationProcedure("members:read");
const coach = organizationProcedure("training:write");
const manage = organizationProcedure("members:write");
const limit = (
  id: string,
  scope: "organization" | "actor" | "ip",
  capacity = 60,
) =>
  rateLimitMiddleware({ id, capacity, refillPerMinute: capacity / 2, scope });
const operatorWrites = limit("recruiting-write", "organization", 120);
const familyWrites = limit("recruiting-family-write", "actor");
/** Contacts are looked up one at a time, by a person. */
const contactReads = limit("recruiting-contact", "organization", 40);
const publicReads = limit("recruiting-public", "ip", 120);
/** Each one costs a web search. */
const researchRuns = limit("recruiting-research", "actor", 6);

const club = (ctx: ApiContext): service.RecruitingContext => ({
  actor: ctx.actor!,
  organizationId: ctx.actor!.organizationId!,
  now: ctx.now,
  requestId: ctx.requestId,
});
const person = (ctx: ApiContext): service.PlayerContext => ({
  actor: ctx.actor!,
  now: ctx.now,
  requestId: ctx.requestId,
});

async function once<T extends object>(
  ctx: ApiContext,
  procedure: string,
  input: { readonly idempotencyKey: string } & Record<string, unknown>,
  execute: () => Promise<T>,
): Promise<T> {
  const { idempotencyKey, ...request } = input;
  try {
    return (
      await executeIdempotent({
        key: idempotencyKey,
        procedure,
        personId: ctx.actor?.personId,
        organizationId: ctx.actor?.organizationId,
        request: JSON.parse(JSON.stringify(request)),
        now: ctx.now,
        execute,
      })
    ).result;
  } catch (error) {
    return toPeopleTrpcError(error);
  }
}
const done = { ok: true } as const;

export const recruitingPlayerRouter = router({
  mine: protectedProcedure
    .input(recruitingMineInputSchema)
    .output(recruitingMineOutput)
    .query(({ input, ctx }) =>
      usesDemoData()
        ? demo.mine(ctx.now)
        : service.mine(person(ctx), input.personId),
    ),
  /** The player's Film section, to pick from. */
  videos: protectedProcedure
    .input(recruitingMineInputSchema)
    .output(recruitingVideosOutput)
    .query(({ input, ctx }) =>
      usesDemoData()
        ? demo.videos(ctx.now)
        : service.videos(person(ctx), input.personId),
    ),
  saveProfile: protectedProcedure
    .use(familyWrites)
    .input(recruitingSaveProfileInputSchema)
    .output(recruitingMineOutput)
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? { ...demo.mine(ctx.now), fields: input.fields }
        : once(ctx, "player.recruiting.saveProfile", input, () =>
            service.saveProfile(person(ctx), input),
          ),
    ),
  saveSharing: protectedProcedure
    .use(familyWrites)
    .input(recruitingSaveSharingInputSchema)
    .output(recruitingMineOutput)
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? { ...demo.mine(ctx.now), sharing: input.sharing }
        : once(ctx, "player.recruiting.saveSharing", input, () =>
            service.saveSharing(person(ctx), input),
          ),
    ),
  setStatus: protectedProcedure
    .use(familyWrites)
    .input(recruitingSetStatusInputSchema)
    .output(recruitingMineOutput)
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? { ...demo.mine(ctx.now), status: input.status }
        : once(ctx, "player.recruiting.setStatus", input, () =>
            service.setStatus(person(ctx), input),
          ),
    ),
  saveColleges: protectedProcedure
    .use(familyWrites)
    .input(recruitingSaveCollegesInputSchema)
    .output(recruitingMineOutput)
    .mutation(async ({ input, ctx }) => {
      if (!usesDemoData()) {
        return once(ctx, "player.recruiting.saveColleges", input, () =>
          service.saveColleges(person(ctx), input),
        );
      }
      const page = demo.mine(ctx.now);
      const known = await service.loadColleges(
        input.colleges.map((item) => item.universityId),
      );
      return {
        ...page,
        colleges: input.colleges.flatMap(({ universityId, ...item }, index) => {
          const before = page.colleges.find(
            (row) => row.college.id === universityId,
          );
          const college = before?.college ?? known.get(universityId);
          return college
            ? [
                {
                  messages: "unknown" as const,
                  ...before,
                  ...item,
                  college,
                  rank: index + 1,
                },
              ]
            : [];
        }),
      };
    }),
});

export const recruitingOperatorRouter = router({
  /** Club or college, and where a college stands. */
  account: read
    .input(
      z
        // Sample data only: shows the college's side of the demo.
        .object({ demoCollege: z.boolean().optional() })
        .default({}),
    )
    .output(recruitingAccountOutput)
    .query(({ input, ctx }) =>
      usesDemoData()
        ? demo.account(ctx.now, Boolean(input.demoCollege))
        : service.account(club(ctx)),
    ),
  collegeAccounts: protectedProcedure
    .use(publicReads)
    .input(recruitingCollegeAccountsInputSchema)
    .output(recruitingCollegeAccountsOutput)
    .query(async ({ input, ctx }) =>
      usesDemoData()
        ? {
            college: (await service.loadColleges([input.universityId])).get(
              input.universityId,
            ) ?? {
              id: input.universityId,
              name: "Sample college",
              country: "US",
              programs: [],
            },
            accounts: [],
          }
        : service.collegeAccountsOf(ctx.actor!, input.universityId),
    ),
  startCollege: manage
    .use(operatorWrites)
    .input(recruitingStartCollegeInputSchema)
    .output(recruitingAccountOutput)
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? {
            ...demo.account(ctx.now, true),
            programs: input.programs,
            status: "pending" as const,
          }
        : once(ctx, "operator.recruiting.startCollege", input, () =>
            service.startCollege(club(ctx), input),
          ),
    ),
  saveAccount: manage
    .use(operatorWrites)
    .input(recruitingSaveAccountInputSchema)
    .output(recruitingAccountOutput)
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? {
            ...demo.account(ctx.now, true),
            programs: input.programs,
            sharesInterest: input.sharesInterest,
          }
        : once(ctx, "operator.recruiting.saveAccount", input, () =>
            service.saveAccount(club(ctx), input),
          ),
    ),
  /** Duna AI looks up the association and divisions of this college. */
  checkCollege: manage
    .use(researchRuns)
    .input(z.object({ idempotencyKey: z.uuid() }))
    .output(recruitingAccountOutput)
    .mutation(async ({ ctx, input }) => {
      if (usesDemoData()) return demo.account(ctx.now, true);
      if (!service.hasResearchCredential()) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Duna AI isn't set up here yet.",
        });
      }
      return once(ctx, "operator.recruiting.checkCollege", input, async () => {
        const own = await service.findAccount(ctx.actor!.organizationId!);
        if (!own) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "This is not a college account.",
          });
        }
        await service.checkAffiliation(own.universityId, ctx.now);
        return service.account(club(ctx));
      });
    }),
  askToJoin: protectedProcedure
    .use(familyWrites)
    .input(recruitingAskToJoinInputSchema)
    .output(recruitingDoneOutput)
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? done
        : once(ctx, "operator.recruiting.askToJoin", input, () =>
            service.askToJoin(person(ctx), input),
          ),
    ),
  answerJoin: manage
    .use(operatorWrites)
    .input(recruitingAnswerJoinInputSchema)
    .output(recruitingAccountOutput)
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? { ...demo.account(ctx.now, true), joinRequests: [] }
        : once(ctx, "operator.recruiting.answerJoin", input, () =>
            service.answerJoin(club(ctx), input),
          ),
    ),

  /* A club's board. */
  board: coach
    .output(recruitingClubBoardOutput)
    .query(({ ctx }) =>
      usesDemoData() ? demo.board(ctx.now) : service.clubBoard(club(ctx)),
    ),
  saveContact: manage
    .use(operatorWrites)
    .input(recruitingSaveClubContactInputSchema)
    .output(recruitingClubBoardOutput)
    .mutation(({ input, ctx }) => {
      const { idempotencyKey, ...contact } = input;
      void idempotencyKey;
      return usesDemoData()
        ? { ...demo.board(ctx.now), contact }
        : once(ctx, "operator.recruiting.saveContact", input, () =>
            service.saveClubContact(club(ctx), contact),
          );
    }),

  /* A college's players. */
  search: coach
    .input(recruitingSearchInputSchema)
    .output(recruitingSearchResultsOutput)
    .query(({ input, ctx }) =>
      usesDemoData()
        ? demo.search(input, ctx.now)
        : service.search(club(ctx), input),
    ),
  player: coach
    .input(recruitingPlayerInputSchema)
    .output(recruitingPlayerOutput)
    .query(({ input, ctx }) =>
      usesDemoData()
        ? demo.player(input.personId, ctx.now)
        : service.player(club(ctx), input.personId),
    ),
  /** A mutation, because looking is written down. */
  contact: coach
    .use(contactReads)
    .input(recruitingContactInputSchema)
    .output(recruitingContactOutput)
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? demo.contact(input.personId, ctx.now)
        : service.contact(club(ctx), input.personId),
    ),
  /** A mutation too: every play is checked again and written down. */
  playFilm: coach
    .use(limit("recruiting-film", "organization", 120))
    .input(recruitingPlayFilmInputSchema)
    .output(recruitingFilmPlaybackOutput)
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? demo.playFilm(input, ctx.now)
        : service.playFilm(club(ctx), input),
    ),
  favorite: coach
    .use(operatorWrites)
    .input(recruitingFavoriteInputSchema)
    .output(recruitingDoneOutput)
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? done
        : once(ctx, "operator.recruiting.favorite", input, () =>
            service.favorite(club(ctx), input),
          ),
    ),
  saveList: coach
    .use(operatorWrites)
    .input(recruitingSaveListInputSchema)
    .output(recruitingListsOutput)
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) {
        const { lists } = demo.lists();
        return {
          lists: input.id
            ? lists.map((list) =>
                list.id === input.id ? { ...list, name: input.name } : list,
              )
            : [
                ...lists,
                { id: input.idempotencyKey, name: input.name, players: 0 },
              ],
        };
      }
      return once(ctx, "operator.recruiting.saveList", input, () =>
        service.saveList(club(ctx), input),
      );
    }),
  deleteList: coach
    .use(operatorWrites)
    .input(recruitingDeleteListInputSchema)
    .output(recruitingListsOutput)
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? { lists: demo.lists().lists.filter((list) => list.id !== input.id) }
        : once(ctx, "operator.recruiting.deleteList", input, () =>
            service.deleteList(club(ctx), input.id),
          ),
    ),
  setListPlayer: coach
    .use(operatorWrites)
    .input(recruitingListPlayerInputSchema)
    .output(recruitingListsOutput)
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? demo.lists()
        : once(ctx, "operator.recruiting.setListPlayer", input, () =>
            service.setListPlayer(club(ctx), input),
          ),
    ),
  tournaments: coach
    .input(recruitingTournamentsInputSchema)
    .output(recruitingTournamentsOutput)
    .query(({ input, ctx }) =>
      usesDemoData()
        ? demo.tournaments(ctx.now, input)
        : service.tournaments(club(ctx), input),
    ),
});

export const recruitingPublicRouter = router({
  colleges: publicProcedure
    .use(publicReads)
    .input(recruitingCollegeSearchInputSchema)
    .output(recruitingCollegeResultsOutput)
    .query(({ input }) =>
      usesDemoData() ? demo.colleges(input) : service.searchColleges(input),
    ),
  /** When a program may do what with a class, with its sources. */
  rules: publicProcedure
    .use(publicReads)
    .input(recruitingRulesInputSchema)
    .output(recruitingRulesOutput)
    .query(({ input, ctx }) => service.rulesView({ ...input, now: ctx.now })),
  players: publicProcedure
    .use(publicReads)
    .input(recruitingPublicPlayersInputSchema)
    .output(recruitingPublicPlayersOutput)
    .query(({ input, ctx }) =>
      usesDemoData()
        ? demo.publicPlayers(input, ctx.now)
        : service.publicPlayers(input),
    ),
});

export const recruitingAdminRouter = router({
  overview: adminProcedure
    .output(recruitingAdminOutput)
    .query(({ ctx }) =>
      usesDemoData() ? demo.admin(ctx.now) : service.adminOverview(ctx.now),
    ),
  reviewAccount: adminProcedure
    .input(recruitingReviewAccountInputSchema)
    .output(recruitingDoneOutput)
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? done
        : once(ctx, "admin.recruiting.reviewAccount", input, async () => {
            await service.reviewAccount(person(ctx), input);
            return done;
          }),
    ),
  reviewRules: adminProcedure
    .input(recruitingReviewRulesInputSchema)
    .output(recruitingDoneOutput)
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? done
        : once(ctx, "admin.recruiting.reviewRules", input, async () => {
            await service.reviewRules(person(ctx), input);
            return done;
          }),
    ),
  checkRules: adminProcedure
    .use(researchRuns)
    .input(recruitingCheckRulesInputSchema)
    .output(recruitingDoneOutput)
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? done
        : once(ctx, "admin.recruiting.checkRules", input, async () => {
            await service.checkRulesNow(input.key, ctx.now);
            return done;
          }),
    ),
  confirmProgram: adminProcedure
    .input(recruitingConfirmProgramInputSchema)
    .output(recruitingDoneOutput)
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? done
        : once(ctx, "admin.recruiting.confirmProgram", input, async () => {
            await service.confirmProgram(person(ctx), input);
            return done;
          }),
    ),
});
