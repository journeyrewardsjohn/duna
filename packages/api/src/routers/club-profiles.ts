/**
 * Router seam: club player profiles. Mounted once in ../router.ts as
 * `operator.clubProfiles`, `player.clubProfiles` and `public.clubProfiles`.
 * Shapes: ../contracts/club-profiles.ts. Rules:
 * docs/product/club-profiles.md.
 *
 * Reads need "members:read" (a coach reads the players they coach); fields,
 * asking the family and leaving need an owner or a manager; the page itself
 * also its coaches ("training:write"). A player procedure answers for the
 * caller or a junior they are the verified guardian of. Every procedure has
 * a demo branch that saves nothing.
 */
import {
  clubProfilesDemoFields,
  demoClubProfile,
  demoMyClubProfiles,
} from "@duna/core/demo/club-profiles";
import { cleanClubFieldValue, clubSharingState } from "@duna/core";
import { demoPlayer } from "@duna/core/demo";
import { TRPCError } from "@trpc/server";
import {
  organizationProcedure,
  protectedProcedure,
  publicProcedure,
  rateLimitMiddleware,
  router,
} from "../auth";
import type { ApiContext } from "../context";
import {
  type ClubProfile,
  clubProfileAnswerSharingInputSchema,
  clubProfileAskInputSchema,
  type ClubProfileFields,
  clubProfileFillInputSchema,
  clubProfileGetInputSchema,
  clubProfileLeftInputSchema,
  clubProfileOrderFieldsInputSchema,
  clubProfilePersonInputSchema,
  clubProfilePublicInputSchema,
  clubProfileRetireFieldInputSchema,
  clubProfileSaveFieldInputSchema,
  clubProfileSaveInputSchema,
} from "../contracts/club-profiles";
import { executeIdempotent } from "../idempotency";
import {
  clubProfileFieldsOutput,
  clubProfileMineOutput,
  clubProfileOutput,
  clubProfilePublicListOutput,
} from "../router-outputs";
import * as service from "../services/club-profiles";
import { usesDemoData } from "../services/data-source";
import type { TrainingContext } from "../services/training-programs";
import { isTrainingManager } from "../services/training-programs/shared";
import { toPeopleTrpcError } from "./people";

const read = organizationProcedure("members:read");
const manage = organizationProcedure("members:write");
const coach = organizationProcedure("training:write");
const writes = rateLimitMiddleware({
  id: "club-profile-write",
  capacity: 60,
  refillPerMinute: 30,
  scope: "organization",
});

function context(ctx: ApiContext): TrainingContext {
  return {
    actor: ctx.actor!,
    organizationId: ctx.actor!.organizationId!,
    now: ctx.now,
    requestId: ctx.requestId,
  };
}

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
        procedure: `operator.clubProfiles.${procedure}`,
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

/* Demo: what the real call would answer; nothing is kept. */

const demoFields = (
  fields: ClubProfileFields["fields"] = clubProfilesDemoFields,
): ClubProfileFields => ({ fields, canEdit: true });

function demoAnswers(
  page: ClubProfile,
  answers: readonly { fieldId: string; value: string }[],
): ClubProfile {
  const given = new Map(answers.map((item) => [item.fieldId, item.value]));
  return {
    ...page,
    answers: page.answers.map((field) => {
      const raw = given.get(field.id);
      if (raw === undefined) return field;
      const result = cleanClubFieldValue(field, raw);
      if ("problem" in result) {
        throw new TRPCError({ code: "BAD_REQUEST", message: result.problem });
      }
      return { ...field, value: result.value };
    }),
  };
}

function demoSharing(
  page: ClubProfile,
  answer: "yes" | "no" | "stop",
  now: Date,
): ClubProfile {
  const { asked, newer, canAnswer } = page.sharing;
  const shared = answer === "yes" ? asked : undefined;
  return {
    ...page,
    sharing: {
      newer,
      canAnswer,
      state: clubSharingState({
        asked: false,
        shared: Boolean(shared),
        declined: answer !== "yes",
      }),
      ...(shared ? { shared, sharedAt: now.toISOString() } : {}),
    },
  };
}

const demoStaffPage = (personId: string): ClubProfile =>
  demoClubProfile({
    reader: "staff",
    ...(personId === demoPlayer.id
      ? {}
      : {
          person: { personId, displayName: "Maya Chen", initials: "MC" },
        }),
  });

export const clubProfilesOperatorRouter = router({
  fields: read
    .output(clubProfileFieldsOutput)
    .query(({ ctx }) =>
      usesDemoData()
        ? { ...demoFields(), canEdit: isTrainingManager(ctx.actor!) }
        : service.listFields(context(ctx)),
    ),
  saveField: manage
    .use(writes)
    .input(clubProfileSaveFieldInputSchema)
    .output(clubProfileFieldsOutput)
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) {
        const { idempotencyKey, id, ...values } = input;
        const saved = {
          ...values,
          id: id ?? idempotencyKey,
          retired: false,
          answers:
            clubProfilesDemoFields.find((f) => f.id === id)?.answers ?? 0,
        };
        return demoFields(
          id
            ? clubProfilesDemoFields.map((f) => (f.id === id ? saved : f))
            : [...clubProfilesDemoFields, saved],
        );
      }
      return once(ctx, "saveField", input, () =>
        service.saveField(context(ctx), input),
      );
    }),
  retireField: manage
    .use(writes)
    .input(clubProfileRetireFieldInputSchema)
    .output(clubProfileFieldsOutput)
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? demoFields(
            clubProfilesDemoFields.map((field) =>
              field.id === input.id
                ? { ...field, retired: input.retired }
                : field,
            ),
          )
        : once(ctx, "retireField", input, () =>
            service.retireField(context(ctx), input),
          ),
    ),
  orderFields: manage
    .use(writes)
    .input(clubProfileOrderFieldsInputSchema)
    .output(clubProfileFieldsOutput)
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? demoFields([
            ...input.ids.flatMap((id) =>
              clubProfilesDemoFields.filter((field) => field.id === id),
            ),
            ...clubProfilesDemoFields.filter((field) => field.retired),
          ])
        : once(ctx, "orderFields", input, () =>
            service.orderFields(context(ctx), input),
          ),
    ),
  person: read
    .input(clubProfilePersonInputSchema)
    .output(clubProfileOutput)
    .query(({ input, ctx }) =>
      usesDemoData()
        ? demoStaffPage(input.personId)
        : service.staffProfile(context(ctx), input.personId),
    ),
  save: coach
    .use(writes)
    .input(clubProfileSaveInputSchema)
    .output(clubProfileOutput)
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) {
        const page = demoAnswers(demoStaffPage(input.personId), input.answers);
        return {
          ...page,
          jerseyNumber: input.jerseyNumber ?? undefined,
          position: input.position || undefined,
          headline: input.headline || undefined,
          photoUrl: input.photoUrl ?? undefined,
          filmUrl: input.filmUrl ?? undefined,
          sharing: { ...page.sharing, newer: true },
        };
      }
      return once(ctx, "save", input, () =>
        service.saveProfile(context(ctx), input),
      );
    }),
  /** Asks the family for a yes to the page as it is now. */
  askToShare: manage
    .use(writes)
    .input(clubProfileAskInputSchema)
    .output(clubProfileOutput)
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? demoStaffPage(input.personId)
        : once(ctx, "askToShare", input, () =>
            service.askToShare(context(ctx), input),
          ),
    ),
  setLeft: manage
    .use(writes)
    .input(clubProfileLeftInputSchema)
    .output(clubProfileOutput)
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) {
        return {
          ...demoStaffPage(input.personId),
          sharing: { state: "private" as const, newer: true, canAnswer: false },
          canEdit: !input.left,
          ...(input.left ? { leftAt: ctx.now.toISOString() } : {}),
        };
      }
      return once(ctx, "setLeft", input, () =>
        service.setLeft(context(ctx), input),
      );
    }),
});

export const clubProfilesPlayerRouter = router({
  /** Every club page about the caller and their juniors, past clubs last. */
  mine: protectedProcedure
    .output(clubProfileMineOutput)
    .query(({ ctx }) =>
      usesDemoData() ? demoMyClubProfiles() : service.myProfiles(ctx.actor!),
    ),
  get: protectedProcedure
    .input(clubProfileGetInputSchema)
    .output(clubProfileOutput)
    .query(({ input, ctx }) =>
      usesDemoData()
        ? demoClubProfile({ reader: "family", ...input })
        : service.myProfile(ctx.actor!, input, ctx.now),
    ),
  fill: protectedProcedure
    .input(clubProfileFillInputSchema)
    .output(clubProfileOutput)
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? demoAnswers(
            demoClubProfile({
              reader: "family",
              organizationId: input.organizationId,
            }),
            input.answers,
          )
        : service.fillMine(ctx.actor!, input, ctx.now),
    ),
  /** Yes or no to showing the page on the club's website. */
  answerSharing: protectedProcedure
    .input(clubProfileAnswerSharingInputSchema)
    .output(clubProfileOutput)
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? demoSharing(
            demoClubProfile({ reader: "family" }),
            input.answer,
            ctx.now,
          )
        : service.answerSharing(ctx.actor!, input, ctx.now),
    ),
  stopSharing: protectedProcedure
    .input(clubProfileGetInputSchema)
    .output(clubProfileOutput)
    .mutation(({ input, ctx }) =>
      usesDemoData()
        ? demoSharing(demoClubProfile({ reader: "family" }), "stop", ctx.now)
        : service.stopSharing(ctx.actor!, input, ctx.now),
    ),
});

export const clubProfilesPublicRouter = router({
  /** Players whose family said yes, for the club's own website. */
  list: publicProcedure
    .use(
      rateLimitMiddleware({
        id: "club-profiles-public",
        capacity: 60,
        refillPerMinute: 30,
        scope: "ip",
      }),
    )
    .input(clubProfilePublicInputSchema)
    .output(clubProfilePublicListOutput)
    .query(({ input, ctx }) =>
      usesDemoData()
        ? { players: [] }
        : service.publicProfiles(input.organizationSlug, ctx.now),
    ),
});
