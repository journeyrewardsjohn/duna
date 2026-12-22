/**
 * Router seam: training-teams (TEAMS-A). Tryouts on a training program, the
 * team builder, publishing, the reveal and the team page. Shapes in
 * ../contracts/training-teams.ts; behaviour in docs/plan/tryouts-teams.md.
 *
 * Mounted once in ../router.ts:
 *   operator.trainingTeams  organizationProcedure("training:write"), and the
 *                           service checks the program-manage permission
 *                           (owner, manager, the program's lead coach);
 *                           `myTeams` (Pro) needs "training:read" only.
 *   player.trainingTeams    protectedProcedure: the caller, or a junior they
 *                           are the verified guardian of.
 *
 * Every procedure returns its fixture from @duna/core/demo/training-teams in
 * demo mode (nothing is saved) and calls ../services/training-teams
 * otherwise.
 */
import {
  trainingTeamsDemo as demo,
  trainingTeamsDemoIds,
  trainingTeamsDemoPreview,
} from "@duna/core/demo/training-teams";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  organizationProcedure,
  protectedProcedure,
  rateLimitMiddleware,
  router,
} from "../auth";
import type { ApiActor } from "../context";
import {
  trainingTeamsAttendeeInputSchema,
  trainingTeamsAttendeeOutput,
  trainingTeamsAttendeesOutput,
  trainingTeamsCancelTryoutInputSchema,
  trainingTeamsChangesOutput,
  trainingTeamsCreateTeamInputSchema,
  trainingTeamsCreateTryoutInputSchema,
  trainingTeamsDeclineInputSchema,
  trainingTeamsDraftOutput,
  trainingTeamsDraftWriteOutput,
  trainingTeamsMarkAttendanceInputSchema,
  trainingTeamsMovePlayerInputSchema,
  trainingTeamsMyResultsOutput,
  trainingTeamsMyTeamsOutput,
  trainingTeamsNoticeInputSchema,
  trainingTeamsNoticesOutput,
  trainingTeamsOpenTryoutOutput,
  trainingTeamsOpenTryoutsInputSchema,
  trainingTeamsOpenTryoutsOutput,
  trainingTeamsPlacePlayerInputSchema,
  trainingTeamsProgramInputSchema,
  trainingTeamsPublishCheckOutput,
  trainingTeamsPublishNowInputSchema,
  trainingTeamsRecolourTeamInputSchema,
  trainingTeamsRegisterInputSchema,
  trainingTeamsRegistrationOutput,
  trainingTeamsRemoveCoachInputSchema,
  trainingTeamsRenameTeamInputSchema,
  trainingTeamsResultInputSchema,
  trainingTeamsRevealOutput,
  trainingTeamsRevealPreviewInputSchema,
  trainingTeamsRevealPreviewOutput,
  trainingTeamsSchedulePublishInputSchema,
  trainingTeamsScoreAttendeeInputSchema,
  trainingTeamsSetCoachInputSchema,
  trainingTeamsSetInvitationInputSchema,
  trainingTeamsSetStepDownInputSchema,
  trainingTeamsSetTeamLimitInputSchema,
  trainingTeamsSignUpInputSchema,
  trainingTeamsStepDownInputSchema,
  trainingTeamsStepDownOutput,
  trainingTeamsTeamInputSchema,
  trainingTeamsTeamPageInputSchema,
  trainingTeamsTeamPageOutput,
  trainingTeamsTryoutInputSchema,
  trainingTeamsTryoutOutput,
  trainingTeamsTryoutsOutput,
  trainingTeamsUnplacePlayerInputSchema,
  trainingTeamsUpdateTryoutInputSchema,
  trainingTeamsVersionInputSchema,
} from "../contracts/training-teams";
import { usesDemoData } from "../services/data-source";
import * as service from "../services/training-teams";

const manage = organizationProcedure("training:write");
const coachRead = organizationProcedure("training:read");
const familyWrites = rateLimitMiddleware({
  id: "training-teams-family-write",
  capacity: 30,
  refillPerMinute: 15,
});
const NOW = "2026-12-02T18:00:00.000Z";

function context(ctx: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly requestId: string;
  readonly now: Date;
  readonly ipAddress?: string;
}): service.TrainingContext {
  return {
    actor: ctx.actor,
    organizationId: ctx.organizationId,
    requestId: ctx.requestId,
    now: ctx.now,
    ...(ctx.ipAddress ? { ipAddress: ctx.ipAddress } : {}),
  };
}

function requireActor(actor: ApiActor | undefined): ApiActor {
  if (!actor) throw new TRPCError({ code: "UNAUTHORIZED" });
  return actor;
}

function familyContext(ctx: {
  readonly actor: ApiActor | undefined;
  readonly requestId: string;
  readonly now: Date;
  readonly ipAddress?: string;
}) {
  return {
    actor: requireActor(ctx.actor),
    requestId: ctx.requestId,
    now: ctx.now,
    ...(ctx.ipAddress ? { ipAddress: ctx.ipAddress } : {}),
  };
}

function demoProgram(programId: string) {
  if (programId !== trainingTeamsDemoIds.program) {
    throw new TRPCError({ code: "NOT_FOUND" });
  }
}

/**
 * Demo writes save nothing and, like the other demo domains, answer as if
 * they had: "saved", one version on from the one sent, so the next change
 * (sent with that version) saves too. Only a version older than the
 * fixture's is stale, so the stale path can still be shown.
 */
function demoWrite(input: { programId: string; version: number }) {
  demoProgram(input.programId);
  return input.version >= demo.draft.version
    ? {
        outcome: "saved" as const,
        draft: { ...demo.draft, version: input.version + 1 },
      }
    : { outcome: "stale" as const, draft: demo.draft };
}

/** The terms a demo write sent, as the saved tryout shows them. */
function demoTerms(input: {
  readonly feeMinor?: number | undefined;
  readonly capacity?: number | null | undefined;
  readonly bornFrom?: string | null | undefined;
  readonly bornTo?: string | null | undefined;
}) {
  return {
    ...(input.feeMinor !== undefined ? { feeMinor: input.feeMinor } : {}),
    ...(input.capacity ? { capacity: input.capacity } : {}),
    ...(input.bornFrom ? { bornFrom: input.bornFrom } : {}),
    ...(input.bornTo ? { bornTo: input.bornTo } : {}),
  };
}

const removedSchema = z.object({ removed: z.boolean() });
const readSchema = z.object({ read: z.boolean() });

export const trainingTeamsOperatorRouter = router({
  // ------------------------------------------------------------- tryouts
  tryouts: manage
    .input(trainingTeamsProgramInputSchema)
    .output(trainingTeamsTryoutsOutput)
    .query(async ({ input, ctx }) => {
      if (usesDemoData()) {
        demoProgram(input.programId);
        return demo.tryouts;
      }
      return service.listTryouts(context(ctx), input.programId);
    }),

  createTryout: manage
    .input(trainingTeamsCreateTryoutInputSchema)
    .output(trainingTeamsTryoutOutput)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) {
        demoProgram(input.programId);
        return {
          ...demo.tryout,
          title: input.title ?? demo.tryout.title,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          signupOpen: input.signupOpen,
          ...demoTerms(input),
          counts: { signedUp: 0, attended: 0, absent: 0, paying: 0 },
        };
      }
      return service.createTryout(context(ctx), input);
    }),

  updateTryout: manage
    .input(trainingTeamsUpdateTryoutInputSchema)
    .output(trainingTeamsTryoutOutput)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) {
        return {
          ...demo.tryout,
          ...(input.title ? { title: input.title } : {}),
          ...(input.signupOpen !== undefined
            ? { signupOpen: input.signupOpen }
            : {}),
          ...demoTerms(input),
        };
      }
      return service.updateTryout(context(ctx), input);
    }),

  cancelTryout: manage
    .input(trainingTeamsCancelTryoutInputSchema)
    .output(trainingTeamsTryoutOutput)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) {
        return {
          ...demo.tryout,
          status: "cancelled" as const,
          signupOpen: false,
          cancellationReason: input.reason,
        };
      }
      return service.cancelTryout(context(ctx), input);
    }),

  /** Staff-only: the list with attendance, score and note. */
  attendees: manage
    .input(trainingTeamsTryoutInputSchema)
    .output(trainingTeamsAttendeesOutput)
    .query(async ({ input, ctx }) => {
      if (usesDemoData())
        return { ...demo.attendees, tryoutId: input.tryoutId };
      return service.listAttendees(context(ctx), input.tryoutId);
    }),

  addAttendee: manage
    .input(trainingTeamsAttendeeInputSchema)
    .output(trainingTeamsAttendeeOutput)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) {
        return {
          ...demo.attendees.items[0]!,
          person: {
            ...demo.attendees.items[0]!.person,
            personId: input.personId,
          },
          source: "staff" as const,
          attendance: "unmarked" as const,
          signedUpAt: NOW,
        };
      }
      return service.addAttendee(context(ctx), input);
    }),

  removeAttendee: manage
    .input(trainingTeamsAttendeeInputSchema)
    .output(removedSchema)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) return { removed: true };
      return service.removeAttendee(context(ctx), input);
    }),

  markAttendance: manage
    .input(trainingTeamsMarkAttendanceInputSchema)
    .output(trainingTeamsAttendeeOutput)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) {
        const attendee =
          demo.attendees.items.find(
            (item) => item.person.personId === input.personId,
          ) ?? demo.attendees.items[0]!;
        return { ...attendee, attendance: input.attendance };
      }
      return service.markAttendance(context(ctx), input);
    }),

  /** Staff-only score (1–5, half steps) and note. */
  scoreAttendee: manage
    .input(trainingTeamsScoreAttendeeInputSchema)
    .output(trainingTeamsAttendeeOutput)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) {
        const attendee =
          demo.attendees.items.find(
            (item) => item.person.personId === input.personId,
          ) ?? demo.attendees.items[0]!;
        const { score, note, ...rest } = attendee as typeof attendee & {
          score?: number;
          note?: string;
        };
        const nextScore =
          input.score === undefined ? score : (input.score ?? undefined);
        const nextNote =
          input.note === undefined ? note : (input.note ?? undefined);
        return {
          ...rest,
          ...(nextScore !== undefined ? { score: nextScore } : {}),
          ...(nextNote ? { note: nextNote } : {}),
        };
      }
      return service.scoreAttendee(context(ctx), input);
    }),

  // --------------------------------------------------------------- draft
  /** The team builder; `version` 0 means no change has been saved yet. */
  draft: manage
    .input(trainingTeamsProgramInputSchema)
    .output(trainingTeamsDraftOutput)
    .query(async ({ input, ctx }) => {
      if (usesDemoData()) {
        demoProgram(input.programId);
        return demo.draft;
      }
      return service.getDraft(context(ctx), input.programId);
    }),

  createTeam: manage
    .input(trainingTeamsCreateTeamInputSchema)
    .output(trainingTeamsDraftWriteOutput)
    .mutation(async ({ input, ctx }) =>
      usesDemoData()
        ? demoWrite(input)
        : service.createTeam(context(ctx), input),
    ),

  renameTeam: manage
    .input(trainingTeamsRenameTeamInputSchema)
    .output(trainingTeamsDraftWriteOutput)
    .mutation(async ({ input, ctx }) =>
      usesDemoData()
        ? demoWrite(input)
        : service.renameTeam(context(ctx), input),
    ),

  recolourTeam: manage
    .input(trainingTeamsRecolourTeamInputSchema)
    .output(trainingTeamsDraftWriteOutput)
    .mutation(async ({ input, ctx }) =>
      usesDemoData()
        ? demoWrite(input)
        : service.recolourTeam(context(ctx), input),
    ),

  setTeamLimit: manage
    .input(trainingTeamsSetTeamLimitInputSchema)
    .output(trainingTeamsDraftWriteOutput)
    .mutation(async ({ input, ctx }) =>
      usesDemoData()
        ? demoWrite(input)
        : service.setTeamLimit(context(ctx), input),
    ),

  /** The team offered to a family that declines over cost or travel. */
  setStepDownTeam: manage
    .input(trainingTeamsSetStepDownInputSchema)
    .output(trainingTeamsDraftWriteOutput)
    .mutation(async ({ input, ctx }) =>
      usesDemoData()
        ? demoWrite(input)
        : service.setStepDownTeam(context(ctx), input),
    ),

  /** Whether families accept their place, and until when. */
  setInvitation: manage
    .input(trainingTeamsSetInvitationInputSchema)
    .output(trainingTeamsDraftWriteOutput)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) {
        const write = demoWrite(input);
        return {
          ...write,
          draft: { ...write.draft, asksToAccept: input.asksToAccept },
        };
      }
      return service.setInvitation(context(ctx), input);
    }),

  /** Draft only. */
  deleteTeam: manage
    .input(trainingTeamsTeamInputSchema)
    .output(trainingTeamsDraftWriteOutput)
    .mutation(async ({ input, ctx }) =>
      usesDemoData()
        ? demoWrite(input)
        : service.deleteTeam(context(ctx), input),
    ),

  /** Club staff only; a new head makes the previous head an assistant. */
  setCoach: manage
    .input(trainingTeamsSetCoachInputSchema)
    .output(trainingTeamsDraftWriteOutput)
    .mutation(async ({ input, ctx }) =>
      usesDemoData() ? demoWrite(input) : service.setCoach(context(ctx), input),
    ),

  removeCoach: manage
    .input(trainingTeamsRemoveCoachInputSchema)
    .output(trainingTeamsDraftWriteOutput)
    .mutation(async ({ input, ctx }) =>
      usesDemoData()
        ? demoWrite(input)
        : service.removeCoach(context(ctx), input),
    ),

  /** Draft: place. Published: add (the player gets a reveal). */
  placePlayer: manage
    .input(trainingTeamsPlacePlayerInputSchema)
    .output(trainingTeamsDraftWriteOutput)
    .mutation(async ({ input, ctx }) =>
      usesDemoData()
        ? demoWrite(input)
        : service.placePlayer(context(ctx), input),
    ),

  /** Published: a quiet notice, no second reveal. */
  movePlayer: manage
    .input(trainingTeamsMovePlayerInputSchema)
    .output(trainingTeamsDraftWriteOutput)
    .mutation(async ({ input, ctx }) =>
      usesDemoData()
        ? demoWrite(input)
        : service.movePlayer(context(ctx), input),
    ),

  /** Published: removal, with a required staff-only note. */
  unplacePlayer: manage
    .input(trainingTeamsUnplacePlayerInputSchema)
    .output(trainingTeamsDraftWriteOutput)
    .mutation(async ({ input, ctx }) =>
      usesDemoData()
        ? demoWrite(input)
        : service.unplacePlayer(context(ctx), input),
    ),

  // ------------------------------------------------------------- publish
  publishCheck: manage
    .input(trainingTeamsProgramInputSchema)
    .output(trainingTeamsPublishCheckOutput)
    .query(async ({ input, ctx }) => {
      if (usesDemoData()) {
        demoProgram(input.programId);
        return demo.publishCheck;
      }
      return service.publishCheck(context(ctx), input.programId);
    }),

  publishNow: manage
    .input(trainingTeamsPublishNowInputSchema)
    .output(trainingTeamsDraftWriteOutput)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) {
        const write = demoWrite(input);
        return write.outcome === "saved"
          ? {
              outcome: "saved" as const,
              draft: { ...demo.published, version: write.draft.version },
            }
          : write;
      }
      return service.publishNow(context(ctx), input);
    }),

  schedulePublish: manage
    .input(trainingTeamsSchedulePublishInputSchema)
    .output(trainingTeamsDraftWriteOutput)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) {
        const write = demoWrite(input);
        return write.outcome === "saved"
          ? {
              outcome: "saved" as const,
              draft: {
                ...write.draft,
                status: "scheduled" as const,
                publishAt: input.publishAt,
              },
            }
          : write;
      }
      return service.schedulePublish(context(ctx), input);
    }),

  unschedulePublish: manage
    .input(trainingTeamsVersionInputSchema)
    .output(trainingTeamsDraftWriteOutput)
    .mutation(async ({ input, ctx }) =>
      usesDemoData()
        ? demoWrite(input)
        : service.unschedulePublish(context(ctx), input),
    ),

  /**
   * Staff only: what one placed player would see from the current draft
   * (team, coaches, teammates as that player sees them, first practice).
   */
  previewReveal: manage
    .input(trainingTeamsRevealPreviewInputSchema)
    .output(trainingTeamsRevealPreviewOutput)
    .query(async ({ input, ctx }) => {
      if (usesDemoData()) {
        demoProgram(input.programId);
        const preview = trainingTeamsDemoPreview(input.personId);
        if (!preview) throw new TRPCError({ code: "NOT_FOUND" });
        return preview;
      }
      return service.previewReveal(context(ctx), input);
    }),

  /** After-publish changes with who and when (notes are staff-only). */
  changes: manage
    .input(trainingTeamsProgramInputSchema)
    .output(trainingTeamsChangesOutput)
    .query(async ({ input, ctx }) => {
      if (usesDemoData()) {
        demoProgram(input.programId);
        return demo.changes;
      }
      return service.listChanges(context(ctx), input.programId);
    }),

  /** Pro: published teams the caller coaches (roster, coaches, practices). */
  myTeams: coachRead
    .output(trainingTeamsMyTeamsOutput)
    .query(async ({ ctx }) => {
      if (usesDemoData()) return demo.myTeams;
      return service.myTeams(context(ctx));
    }),
});

export const trainingTeamsPlayerRouter = router({
  /** Tryouts open to the caller and the juniors they act for. */
  openTryouts: protectedProcedure
    .input(trainingTeamsOpenTryoutsInputSchema)
    .output(trainingTeamsOpenTryoutsOutput)
    .query(async ({ input, ctx }) => {
      if (usesDemoData()) return demo.openTryouts;
      return service.openTryouts(requireActor(ctx.actor), input, ctx.now);
    }),

  signUp: protectedProcedure
    .input(trainingTeamsSignUpInputSchema)
    .output(trainingTeamsOpenTryoutOutput)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) {
        const tryout = demo.openTryouts.items[0]!;
        return {
          ...tryout,
          people: tryout.people.map((person) => ({
            ...person,
            signedUp: true,
          })),
        };
      }
      return service.signUp(requireActor(ctx.actor), input, ctx.now);
    }),

  /**
   * Registers for a tryout with a fee, a waiver, a choice of program, a
   * birth date range or limited places. With a fee the place is held and the
   * answer carries the page that takes the payment.
   */
  register: protectedProcedure
    .use(familyWrites)
    .input(trainingTeamsRegisterInputSchema)
    .output(trainingTeamsRegistrationOutput)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) return demo.registration;
      return service.registerForTryout(familyContext(ctx), input);
    }),

  withdraw: protectedProcedure
    .input(trainingTeamsSignUpInputSchema)
    .output(trainingTeamsOpenTryoutOutput)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) return demo.openTryouts.items[0]!;
      return service.withdraw(requireActor(ctx.actor), input, ctx.now);
    }),

  /** Result cards: sealed (no team name), opened, or not placed. */
  myResults: protectedProcedure
    .output(trainingTeamsMyResultsOutput)
    .query(async ({ ctx }) => {
      if (usesDemoData()) return demo.myResults;
      return service.myResults(requireActor(ctx.actor));
    }),

  /** Opens (or replays) the reveal; the first open is recorded. */
  openResult: protectedProcedure
    .input(trainingTeamsResultInputSchema)
    .output(trainingTeamsRevealOutput)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) {
        if (input.resultId === trainingTeamsDemoIds.result) return demo.reveal;
        if (input.resultId === trainingTeamsDemoIds.notPlacedResult) {
          return demo.notPlacedReveal;
        }
        throw new TRPCError({ code: "NOT_FOUND" });
      }
      return service.openResult(
        requireActor(ctx.actor),
        input.resultId,
        ctx.now,
      );
    }),

  /** Says yes to a place on a published list that asks. */
  acceptInvitation: protectedProcedure
    .use(familyWrites)
    .input(trainingTeamsResultInputSchema)
    .output(trainingTeamsRevealOutput)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) {
        return {
          ...demo.reveal,
          invitation: { ...demo.invitation, answer: "accepted" as const },
        };
      }
      return service.acceptInvitation(familyContext(ctx), input.resultId);
    }),

  /** Cost or travel: the lower team to offer, while it has room. */
  stepDown: protectedProcedure
    .input(trainingTeamsStepDownInputSchema)
    .output(trainingTeamsStepDownOutput)
    .query(async ({ input, ctx }) => {
      if (usesDemoData()) {
        return input.reason === "cost" || input.reason === "travel"
          ? demo.stepDown
          : {};
      }
      return service.readStepDown(requireActor(ctx.actor), input, ctx.now);
    }),

  /** Says no, with the reason, and can take the lower place in one step. */
  declineInvitation: protectedProcedure
    .use(familyWrites)
    .input(trainingTeamsDeclineInputSchema)
    .output(trainingTeamsRevealOutput)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) {
        return {
          ...demo.reveal,
          invitation: {
            ...demo.invitation,
            answer: "declined" as const,
            declineReason: input.reason,
            ...(input.takeTeamId ? { steppedTo: demo.steppedTo } : {}),
          },
        };
      }
      return service.declineInvitation(familyContext(ctx), input);
    }),

  teamPage: protectedProcedure
    .input(trainingTeamsTeamPageInputSchema)
    .output(trainingTeamsTeamPageOutput)
    .query(async ({ input, ctx }) => {
      if (usesDemoData()) {
        if (input.teamId !== trainingTeamsDemoIds.tide) {
          throw new TRPCError({ code: "NOT_FOUND" });
        }
        return demo.teamPage;
      }
      return service.teamPage(requireActor(ctx.actor), input, ctx.now);
    }),

  notices: protectedProcedure
    .output(trainingTeamsNoticesOutput)
    .query(async ({ ctx }) => {
      if (usesDemoData()) return demo.notices;
      return service.myNotices(requireActor(ctx.actor));
    }),

  readNotice: protectedProcedure
    .input(trainingTeamsNoticeInputSchema)
    .output(readSchema)
    .mutation(async ({ input, ctx }) => {
      if (usesDemoData()) return { read: true };
      return service.readNotice(
        requireActor(ctx.actor),
        input.noticeId,
        ctx.now,
      );
    }),
});
