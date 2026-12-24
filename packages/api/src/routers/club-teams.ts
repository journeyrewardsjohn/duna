/**
 * Router seam: the club's own teams. Mounted once in ../router.ts as
 * `operator.clubTeams`. Shapes: ../contracts/club-teams.ts. Rules:
 * docs/product/club-teams.md.
 *
 * Reads need "members:read"; changes, rosters and invitations
 * "members:write". A person confirms every send. The functions this file
 * shares with ./club-entries.ts sit at its top.
 */
import {
  clubEntriesDemoDraft,
  clubEntriesDemoIds,
  clubEntriesDemoInvitations,
  clubEntriesDemoOnDuna,
  clubEntriesDemoSources,
  clubEntriesDemoTeams,
} from "@duna/core/demo/club-entries";
import { rosterProblems } from "@duna/core/club-roster-draft";
import { demoOrganization } from "@duna/core/demo";
import { TRPCError } from "@trpc/server";
import { organizationProcedure, rateLimitMiddleware, router } from "../auth";
import { CheckoutError } from "../checkout";
import type { ApiContext } from "../context";
import {
  type ClubInvitationList,
  clubInvitationAddressInputSchema,
  clubInvitationListInputSchema,
  clubInvitationListSchema,
  clubInvitationSendInputSchema,
  clubInvitationSendResultSchema,
} from "../contracts/club-entries";
import {
  clubRosterApplyInputSchema,
  type ClubRosterApplyResult,
  clubRosterApplyResultSchema,
  clubRosterCloseInputSchema,
  type ClubRosterDraft,
  clubRosterDraftSchema,
  type ClubRosterImport,
  clubRosterImportSchema,
  clubRosterReadInputSchema,
  clubRosterSaveInputSchema,
  clubTeamsAddMemberInputSchema,
  clubTeamsArchiveInputSchema,
  clubTeamsDetailSchema,
  type ClubTeamsDetail,
  clubTeamsEndMemberInputSchema,
  clubTeamsGetInputSchema,
  clubTeamsListSchema,
  clubTeamsSaveInputSchema,
  clubTeamsUpdateMemberInputSchema,
} from "../contracts/club-teams";
import {
  executeIdempotent,
  IdempotencyConflictError,
  IdempotencyInProgressError,
} from "../idempotency";
import {
  listInvitations,
  saveInvitationAddress,
  sendInvitations,
} from "../services/club-invitations";
import { invitationEmail } from "../services/club-invitations/email";
import {
  addRosterSource,
  applyRosterImport,
  closeRosterImport,
  openRosterImport,
  saveRosterDraft,
} from "../services/club-rosters";
import {
  type ClubContext,
  ClubError,
  type PersonContext,
} from "../services/club-teams/access";
import {
  addClubTeamMember,
  archiveClubTeam,
  endClubTeamMember,
  getClubTeam,
  listClubTeams,
  saveClubTeam,
  updateClubTeamMember,
} from "../services/club-teams/teams";
import { usesDemoData } from "../services/data-source";
import { canonicalPublicWebUrl } from "../public-web-url";

/** The signed-in person, with what the audit log keeps about the request. */
export const personOf = (
  ctx: ApiContext,
): PersonContext & { readonly userAgent?: string } => ({
  actor: ctx.actor!,
  now: ctx.now,
  requestId: ctx.requestId,
  ipAddress: ctx.ipAddress,
  userAgent: ctx.userAgent,
});

const clubOf = (ctx: ApiContext): ClubContext => ({
  ...personOf(ctx),
  organizationId: ctx.actor!.organizationId!,
});

const CHECKOUT_CODES = {
  DATABASE_REQUIRED: "PRECONDITION_FAILED",
  EVENT_NOT_FOUND: "NOT_FOUND",
  EVENT_NOT_CHECKOUT_ELIGIBLE: "PRECONDITION_FAILED",
  STRIPE_REQUIRED: "PRECONDITION_FAILED",
  CHECKOUT_UNAVAILABLE: "PRECONDITION_FAILED",
} as const;

/** Runs a club service and hands its refusals on in words. */
export async function answer<Result>(
  execute: () => Promise<Result>,
): Promise<Result> {
  try {
    return await execute();
  } catch (error) {
    const code =
      error instanceof ClubError
        ? error.code
        : error instanceof CheckoutError
          ? CHECKOUT_CODES[error.code]
          : error instanceof IdempotencyConflictError
            ? "CONFLICT"
            : error instanceof IdempotencyInProgressError
              ? "TOO_MANY_REQUESTS"
              : undefined;
    if (!code) throw error;
    throw new TRPCError({
      code,
      message: (error as Error).message,
      cause: error,
    });
  }
}

/** The same key twice gives the first answer, not a second change. */
export function once<Result extends object>(
  ctx: ApiContext,
  procedure: string,
  input: { readonly idempotencyKey: string },
  execute: () => Promise<Result>,
): Promise<Result> {
  const { idempotencyKey, ...request } = input;
  return answer(
    async () =>
      (
        await executeIdempotent({
          key: idempotencyKey,
          procedure,
          personId: ctx.actor?.personId,
          organizationId: ctx.actor?.organizationId,
          request: JSON.parse(JSON.stringify(request)),
          now: ctx.now,
          execute,
        })
      ).result,
  );
}

/** The demo shows every screen and saves nothing. */
export function refuseInDemo(): void {
  if (!usesDemoData()) return;
  throw new TRPCError({
    code: "PRECONDITION_FAILED",
    message:
      "This is the demo. Changes are saved once the club's own data is connected.",
  });
}

export function demoRoster(
  now: Date,
  changed?: { readonly version: number; readonly draft: ClubRosterDraft },
): ClubRosterImport {
  const draft =
    changed?.draft ?? clubRosterDraftSchema.parse(clubEntriesDemoDraft());
  return {
    id: clubEntriesDemoIds.import,
    status: "review",
    version: (changed?.version ?? 0) + 1,
    sources: [...clubEntriesDemoSources],
    draft,
    problems: rosterProblems(draft, now),
    onDuna: [...clubEntriesDemoOnDuna],
    readsDocuments: true,
    readsWebsites: true,
  };
}

export function demoRosterApplied(): ClubRosterApplyResult {
  const { teams } = clubEntriesDemoDraft();
  return {
    teams: teams.length,
    players: teams
      .flatMap((team) => team.people)
      .filter((person) => person.role === "player").length,
    rostersSubmitted: teams.length,
  };
}

export const demoInvitations = (
  event?: Parameters<typeof invitationEmail>[0]["event"],
): ClubInvitationList => ({
  people: clubEntriesDemoInvitations(),
  emailReady: true,
  preview: invitationEmail({
    recipient: "guardian",
    playerName: "Bree Colton",
    inviterName: "Sage Whitlock",
    clubName: demoOrganization.name,
    teamName: "16 Gold",
    event,
    link: canonicalPublicWebUrl("/join/club/preview"),
  }),
});

/** Reading a file or a site costs more than a save. */
export const rosterReads = rateLimitMiddleware({
  id: "club-roster-reads",
  capacity: 30,
  refillPerMinute: 6,
});
/** An address answers "is this person on Duna", so it can't be tried freely. */
export const addressChecks = rateLimitMiddleware({
  id: "club-address-checks",
  capacity: 240,
  refillPerMinute: 60,
});
export const invitationSends = rateLimitMiddleware({
  id: "club-invitation-sends",
  capacity: 20,
  refillPerMinute: 4,
});

const read = organizationProcedure("members:read");
const write = organizationProcedure("members:write").use(
  rateLimitMiddleware({
    id: "club-teams",
    capacity: 120,
    refillPerMinute: 60,
    scope: "organization",
  }),
);

function change(
  ctx: ApiContext,
  procedure: string,
  input: { readonly idempotencyKey: string },
  execute: (context: ClubContext) => Promise<ClubTeamsDetail>,
): Promise<ClubTeamsDetail> {
  refuseInDemo();
  return once(ctx, `operator.clubTeams.${procedure}`, input, () =>
    execute(clubOf(ctx)),
  );
}

export const clubTeamsOperatorRouter = router({
  list: read
    .output(clubTeamsListSchema)
    .query(({ ctx }) =>
      usesDemoData()
        ? { teams: clubEntriesDemoTeams(ctx.now).list, programs: [] }
        : listClubTeams(ctx.actor!.organizationId!, ctx.now),
    ),

  get: read
    .input(clubTeamsGetInputSchema)
    .output(clubTeamsDetailSchema)
    .query(({ ctx, input }) => {
      if (usesDemoData()) {
        const index = clubEntriesDemoIds.teams.findIndex(
          (id) => id === input.teamId,
        );
        if (index < 0) throw new TRPCError({ code: "NOT_FOUND" });
        return clubEntriesDemoTeams(ctx.now).detail(index);
      }
      return answer(() =>
        getClubTeam(ctx.actor!.organizationId!, input.teamId, ctx.now),
      );
    }),

  /** Adds a team or changes one. A program is optional. */
  save: write
    .input(clubTeamsSaveInputSchema)
    .output(clubTeamsDetailSchema)
    .mutation(({ ctx, input }) =>
      change(ctx, "save", input, (context) => saveClubTeam(context, input)),
    ),
  archive: write
    .input(clubTeamsArchiveInputSchema)
    .output(clubTeamsDetailSchema)
    .mutation(({ ctx, input }) =>
      change(ctx, "archive", input, (context) =>
        archiveClubTeam(context, input),
      ),
    ),
  addMember: write
    .input(clubTeamsAddMemberInputSchema)
    .output(clubTeamsDetailSchema)
    .mutation(({ ctx, input }) =>
      change(ctx, "addMember", input, (context) =>
        addClubTeamMember(context, input),
      ),
    ),
  updateMember: write
    .input(clubTeamsUpdateMemberInputSchema)
    .output(clubTeamsDetailSchema)
    .mutation(({ ctx, input }) =>
      change(ctx, "updateMember", input, (context) =>
        updateClubTeamMember(context, input),
      ),
    ),
  /** Ends somebody's time on a team; the team keeps that they were on it. */
  endMember: write
    .input(clubTeamsEndMemberInputSchema)
    .output(clubTeamsDetailSchema)
    .mutation(({ ctx, input }) =>
      change(ctx, "endMember", input, (context) =>
        endClubTeamMember(context, input),
      ),
    ),

  rosters: router({
    open: write
      .output(clubRosterImportSchema)
      .mutation(({ ctx }) =>
        usesDemoData()
          ? demoRoster(ctx.now)
          : answer(() => openRosterImport(clubOf(ctx))),
      ),
    addSource: write
      .use(rosterReads)
      .input(clubRosterReadInputSchema)
      .output(clubRosterImportSchema)
      .mutation(({ ctx, input }) =>
        usesDemoData()
          ? demoRoster(ctx.now)
          : answer(() => addRosterSource(clubOf(ctx), input)),
      ),
    save: write
      .use(addressChecks)
      .input(clubRosterSaveInputSchema)
      .output(clubRosterImportSchema)
      .mutation(({ ctx, input }) =>
        usesDemoData()
          ? demoRoster(ctx.now, input)
          : answer(() => saveRosterDraft(clubOf(ctx), input)),
      ),
    close: write
      .input(clubRosterCloseInputSchema)
      .mutation(async ({ ctx, input }) => {
        if (!usesDemoData()) {
          await answer(() => closeRosterImport(clubOf(ctx), input.importId));
        }
      }),
    keep: write
      .input(clubRosterApplyInputSchema)
      .output(clubRosterApplyResultSchema)
      .mutation(({ ctx, input }) =>
        usesDemoData()
          ? demoRosterApplied()
          : once(ctx, "operator.clubTeams.rosters.keep", input, () =>
              applyRosterImport(clubOf(ctx), input),
            ),
      ),
  }),

  invitations: router({
    list: write
      .input(clubInvitationListInputSchema)
      .output(clubInvitationListSchema)
      .query(({ ctx, input }) =>
        usesDemoData()
          ? demoInvitations()
          : answer(() => listInvitations(clubOf(ctx), input)),
      ),
    saveAddress: write
      .use(addressChecks)
      .input(clubInvitationAddressInputSchema)
      .output(clubInvitationListSchema)
      .mutation(({ ctx, input }) => {
        refuseInDemo();
        return answer(async () => {
          await saveInvitationAddress(clubOf(ctx), input);
          return listInvitations(clubOf(ctx), input);
        });
      }),
    send: write
      .use(invitationSends)
      .input(clubInvitationSendInputSchema)
      .output(clubInvitationSendResultSchema)
      .mutation(({ ctx, input }) => {
        refuseInDemo();
        return once(ctx, "operator.clubTeams.invitations.send", input, () =>
          sendInvitations(clubOf(ctx), input),
        );
      }),
  }),
});
