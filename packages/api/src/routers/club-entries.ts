/**
 * Router seam: a club enters its teams in a tournament. Mounted once in
 * ../router.ts as `player.clubEntries` (the director), `public.clubEntries`
 * (the tournament's offer, an invitation link) and `operator.clubEntries`
 * (the club running the event). Shapes: ../contracts/club-entries.ts. Rules:
 * docs/product/club-entries.md.
 *
 * The director works from the player site, so nothing here reads the
 * organization of their session: each call finds the club from the entry and
 * checks that they run it.
 */
import {
  clubEntriesDemoEntry,
  clubEntriesDemoLook,
  clubEntriesDemoEvent,
  clubEntriesDemoIds,
  clubEntriesDemoMyClubs,
  clubEntriesDemoOptions,
} from "@duna/core/demo/club-entries";
import { demoOrganization } from "@duna/core/demo";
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
  clubEntryCancelInputSchema,
  clubEntryCreateClubInputSchema,
  clubEntryFindLookInputSchema,
  clubEntryHostListInputSchema,
  clubEntryHostListSchema,
  clubEntryIdInputSchema,
  clubEntryKeepLookInputSchema,
  clubEntryLinkClubInputSchema,
  clubEntryListSchema,
  clubEntryLookSchema,
  clubEntryMyClubsSchema,
  type ClubEntryOptions,
  clubEntryOptionsInputSchema,
  clubEntryOptionsSchema,
  clubEntryQuoteInputSchema,
  type ClubEntryQuote,
  clubEntryQuoteSchema,
  clubEntryRefundInputSchema,
  clubEntryRefundResultSchema,
  clubEntrySchema,
  clubEntryStartInputSchema,
  clubEntryStartResultSchema,
  clubEntrySubmitRosterInputSchema,
  clubInvitationAddressInputSchema,
  clubInvitationClaimInputSchema,
  clubInvitationClaimResultSchema,
  clubInvitationListInputSchema,
  clubInvitationListSchema,
  type ClubInvitationPage,
  clubInvitationPageSchema,
  clubInvitationSendInputSchema,
  clubInvitationSendResultSchema,
  clubInvitationTokenInputSchema,
} from "../contracts/club-entries";
import {
  clubRosterApplyInputSchema,
  clubRosterApplyResultSchema,
  clubRosterCloseInputSchema,
  clubRosterImportSchema,
  clubRosterOpenInputSchema,
  clubRosterReadInputSchema,
  clubRosterSaveInputSchema,
} from "../contracts/club-teams";
import {
  cancelClubEntry,
  payClubEntry,
  quoteClubEntry,
  startClubEntry,
} from "../services/club-entries/checkout";
import {
  createClubForEntry,
  linkEntryToClub,
} from "../services/club-entries/club";
import {
  clubOfEntry,
  clubOfPlace,
  findClubLook,
  keepClubLook,
  placeRegistration,
  readClubLook,
} from "../services/club-entries/look";
import {
  clubEntryOptions,
  getClubEntry,
  hostEntries,
  myClubs,
  myEntries,
} from "../services/club-entries/read";
import { redactMoney } from "../money-visibility";
import { submitRoster } from "../services/club-entries/roster";
import { withdrawClubPlace } from "../services/club-entries/withdraw";
import {
  claimInvitation,
  invitationPage,
  listInvitations,
  saveInvitationAddress,
  sendInvitations,
} from "../services/club-invitations";
import {
  addRosterSource,
  applyRosterImport,
  closeRosterImport,
  clubOfImport,
  openRosterImport,
  saveRosterDraft,
} from "../services/club-rosters";
import { ClubError } from "../services/club-teams/access";
import { usesDemoData } from "../services/data-source";
import {
  addressChecks,
  answer,
  demoInvitations,
  demoRoster,
  demoRosterApplied,
  invitationSends,
  once,
  personOf,
  refuseInDemo,
  rosterReads,
} from "./club-teams";

/** Money and a club's agreement are an adult's to give. */
function assertNotJunior(ctx: ApiContext): void {
  if (ctx.actor?.ageBand === "teen" || ctx.actor?.ageBand === "under-13") {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "An adult who runs the club enters its teams.",
    });
  }
}

const starts = rateLimitMiddleware({
  id: "club-entry-starts",
  capacity: 12,
  refillPerMinute: 4,
});
/** A link is 32 random characters or more; this keeps guessing pointless. */
const links = rateLimitMiddleware({
  id: "club-invitation-links",
  capacity: 60,
  refillPerMinute: 30,
  scope: "ip",
});

function demoOptions(now: Date, slug: string): ClubEntryOptions {
  if (slug !== clubEntriesDemoIds.slug) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "This event was not found.",
    });
  }
  return clubEntriesDemoOptions(now);
}

function demoQuote(
  now: Date,
  teams: readonly { readonly divisionId: string }[],
): ClubEntryQuote {
  const lines = clubEntriesDemoOptions(now).divisions.flatMap((division) => {
    const count = teams.filter(
      (team) => team.divisionId === division.id,
    ).length;
    return count
      ? [
          {
            divisionId: division.id,
            divisionName: division.name,
            teams: count,
            unitMinor: division.teamPriceMinor,
            amountMinor: division.teamPriceMinor * count,
          },
        ]
      : [];
  });
  const subtotalMinor = lines.reduce((sum, line) => sum + line.amountMinor, 0);
  return {
    lines,
    subtotalMinor,
    feeMinor: 0,
    totalMinor: subtotalMinor,
    currency: "USD",
    taxAtPayment: false,
  };
}

const demoPage = (now: Date): ClubInvitationPage => ({
  status: "open",
  recipient: "guardian",
  playerFirstName: "Bree",
  inviterName: "Sage Whitlock",
  club: { name: demoOrganization.name },
  teamName: "16 Gold",
  event: clubEntriesDemoEvent(now),
  consentText:
    "I am this player's parent or legal guardian and I agree to Duna keeping their player profile.",
});

export const clubEntriesPublicRouter = router({
  /** Divisions, prices and places left for a club entering teams. */
  options: publicProcedure
    .input(clubEntryOptionsInputSchema)
    .output(clubEntryOptionsSchema)
    .query(({ ctx, input }) =>
      usesDemoData()
        ? demoOptions(ctx.now, input.slug)
        : answer(() => clubEntryOptions(input.slug, ctx.now)),
    ),
  invitation: publicProcedure
    .use(links)
    .input(clubInvitationTokenInputSchema)
    .output(clubInvitationPageSchema)
    .query(({ ctx, input }) =>
      usesDemoData()
        ? demoPage(ctx.now)
        : answer(() => invitationPage(input.token, ctx.now)),
    ),
});

/** An entry's players only: this router never answers for a bare team. */
async function clubOfScope(ctx: ApiContext, entryId: string | undefined) {
  if (!entryId) {
    throw new ClubError("BAD_REQUEST", "Name the tournament entry.");
  }
  return clubOfEntry(personOf(ctx), entryId);
}

export const clubEntriesPlayerRouter = router({
  myClubs: protectedProcedure
    .output(clubEntryMyClubsSchema)
    .query(({ ctx }) =>
      usesDemoData() ? clubEntriesDemoMyClubs() : myClubs(personOf(ctx)),
    ),
  quote: protectedProcedure
    .input(clubEntryQuoteInputSchema)
    .output(clubEntryQuoteSchema)
    .query(({ ctx, input }) =>
      usesDemoData()
        ? demoQuote(ctx.now, input.teams)
        : answer(() => quoteClubEntry(personOf(ctx), input)),
    ),
  /** Holds every place and opens one payment for all of them. */
  start: protectedProcedure
    .use(starts)
    .input(clubEntryStartInputSchema)
    .output(clubEntryStartResultSchema)
    .mutation(({ ctx, input }) => {
      assertNotJunior(ctx);
      if (usesDemoData()) {
        return {
          entryId: clubEntriesDemoIds.entry,
          demoPaymentSimulated: true,
        };
      }
      return answer(() => startClubEntry(personOf(ctx), input));
    }),
  /** Back to the payment of places still held. */
  pay: protectedProcedure
    .use(starts)
    .input(clubEntryIdInputSchema)
    .output(clubEntryStartResultSchema)
    .mutation(({ ctx, input }) => {
      refuseInDemo();
      return answer(() => payClubEntry(personOf(ctx), input.entryId));
    }),
  cancel: protectedProcedure
    .input(clubEntryCancelInputSchema)
    .mutation(async ({ ctx, input }) => {
      refuseInDemo();
      await answer(() => cancelClubEntry(personOf(ctx), input.entryId));
    }),

  mine: protectedProcedure
    .output(clubEntryListSchema)
    .query(({ ctx }) =>
      usesDemoData()
        ? { entries: [clubEntriesDemoEntry(ctx.now)] }
        : myEntries(personOf(ctx)),
    ),
  get: protectedProcedure
    .input(clubEntryIdInputSchema)
    .output(clubEntrySchema)
    .query(({ ctx, input }) => {
      if (usesDemoData()) {
        if (input.entryId !== clubEntriesDemoIds.entry) {
          throw new TRPCError({ code: "NOT_FOUND" });
        }
        return clubEntriesDemoEntry(ctx.now);
      }
      return answer(() => getClubEntry(personOf(ctx), input.entryId));
    }),

  /** The club's free Duna organization, set up from the entry. */
  createClub: protectedProcedure
    .use(starts)
    .input(clubEntryCreateClubInputSchema)
    .output(clubEntrySchema)
    .mutation(({ ctx, input }) => {
      assertNotJunior(ctx);
      refuseInDemo();
      return answer(async () => {
        await createClubForEntry(personOf(ctx), input);
        return getClubEntry(personOf(ctx), input.entryId);
      });
    }),
  linkClub: protectedProcedure
    .input(clubEntryLinkClubInputSchema)
    .output(clubEntrySchema)
    .mutation(({ ctx, input }) => {
      refuseInDemo();
      return answer(async () => {
        await linkEntryToClub(personOf(ctx), input);
        return getClubEntry(personOf(ctx), input.entryId);
      });
    }),
  /** One of the club's teams, as it stands today, plays this place. */
  submitRoster: protectedProcedure
    .input(clubEntrySubmitRosterInputSchema)
    .output(clubEntrySchema)
    .mutation(({ ctx, input }) => {
      refuseInDemo();
      return answer(async () => {
        const club = await clubOfPlace(personOf(ctx), input.entryTeamId);
        const { entryId } = await submitRoster(club, input);
        return getClubEntry(personOf(ctx), entryId);
      });
    }),

  look: router({
    get: protectedProcedure
      .input(clubEntryIdInputSchema)
      .output(clubEntryLookSchema)
      .query(({ ctx, input }) =>
        usesDemoData()
          ? { status: "none" as const }
          : answer(async () =>
              readClubLook(await clubOfEntry(personOf(ctx), input.entryId)),
            ),
      ),
    /** Reads the club's website; `allowReading` is the director's yes. */
    find: protectedProcedure
      .use(rosterReads)
      .input(clubEntryFindLookInputSchema)
      .output(clubEntryLookSchema)
      .mutation(({ ctx, input }) =>
        usesDemoData()
          ? clubEntriesDemoLook()
          : answer(async () =>
              findClubLook(
                await clubOfEntry(personOf(ctx), input.entryId),
                input,
              ),
            ),
      ),
    keep: protectedProcedure
      .input(clubEntryKeepLookInputSchema)
      .output(clubEntryLookSchema)
      .mutation(({ ctx, input }) =>
        usesDemoData()
          ? { status: "saved" as const }
          : answer(async () =>
              keepClubLook(
                await clubOfEntry(personOf(ctx), input.entryId),
                input,
              ),
            ),
      ),
  }),

  rosters: router({
    open: protectedProcedure
      .input(clubRosterOpenInputSchema.required())
      .output(clubRosterImportSchema)
      .mutation(({ ctx, input }) =>
        usesDemoData()
          ? demoRoster(ctx.now)
          : answer(async () =>
              openRosterImport(
                await clubOfEntry(personOf(ctx), input.entryId),
                input.entryId,
              ),
            ),
      ),
    addSource: protectedProcedure
      .use(rosterReads)
      .input(clubRosterReadInputSchema)
      .output(clubRosterImportSchema)
      .mutation(({ ctx, input }) =>
        usesDemoData()
          ? demoRoster(ctx.now)
          : answer(async () =>
              addRosterSource(
                await clubOfImport(personOf(ctx), input.importId),
                input,
              ),
            ),
      ),
    save: protectedProcedure
      .use(addressChecks)
      .input(clubRosterSaveInputSchema)
      .output(clubRosterImportSchema)
      .mutation(({ ctx, input }) =>
        usesDemoData()
          ? demoRoster(ctx.now, input)
          : answer(async () =>
              saveRosterDraft(
                await clubOfImport(personOf(ctx), input.importId),
                input,
              ),
            ),
      ),
    close: protectedProcedure
      .input(clubRosterCloseInputSchema)
      .mutation(async ({ ctx, input }) => {
        if (usesDemoData()) return;
        await answer(async () =>
          closeRosterImport(
            await clubOfImport(personOf(ctx), input.importId),
            input.importId,
          ),
        );
      }),
    keep: protectedProcedure
      .input(clubRosterApplyInputSchema)
      .output(clubRosterApplyResultSchema)
      .mutation(({ ctx, input }) =>
        usesDemoData()
          ? demoRosterApplied()
          : once(ctx, "player.clubEntries.rosters.keep", input, async () =>
              applyRosterImport(
                await clubOfImport(personOf(ctx), input.importId),
                input,
              ),
            ),
      ),
  }),

  invitations: router({
    list: protectedProcedure
      .input(clubInvitationListInputSchema)
      .output(clubInvitationListSchema)
      .query(({ ctx, input }) =>
        usesDemoData()
          ? demoInvitations(clubEntriesDemoEvent(ctx.now))
          : answer(async () =>
              listInvitations(await clubOfScope(ctx, input.entryId), input),
            ),
      ),
    saveAddress: protectedProcedure
      .use(addressChecks)
      .input(clubInvitationAddressInputSchema)
      .output(clubInvitationListSchema)
      .mutation(({ ctx, input }) => {
        refuseInDemo();
        return answer(async () => {
          const club = await clubOfScope(ctx, input.entryId);
          await saveInvitationAddress(club, input);
          return listInvitations(club, input);
        });
      }),
    /** The director's yes: only the people named here are written to. */
    send: protectedProcedure
      .use(invitationSends)
      .input(clubInvitationSendInputSchema)
      .output(clubInvitationSendResultSchema)
      .mutation(({ ctx, input }) => {
        refuseInDemo();
        return once(
          ctx,
          "player.clubEntries.invitations.send",
          input,
          async () =>
            sendInvitations(await clubOfScope(ctx, input.entryId), input),
        );
      }),
    /** The player, or a parent for their child, joins the club. */
    claim: protectedProcedure
      .use(links)
      .input(clubInvitationClaimInputSchema)
      .output(clubInvitationClaimResultSchema)
      .mutation(({ ctx, input }) => {
        refuseInDemo();
        return answer(() => claimInvitation(personOf(ctx), input));
      }),
  }),
});

export const clubEntriesOperatorRouter = router({
  /** Every club's teams at one of this club's events. */
  list: organizationProcedure("sessions:read")
    .input(clubEntryHostListInputSchema)
    .output(clubEntryHostListSchema)
    .query(async ({ ctx, input }) => {
      const list = usesDemoData()
        ? {
            entries: [
              {
                ...clubEntriesDemoEntry(ctx.now),
                submittedBy: {
                  displayName: "Sage Whitlock",
                  email: "sage@example.com",
                },
              },
            ],
          }
        : await answer(() =>
            hostEntries(ctx.actor!.organizationId!, input.sessionId, ctx.now),
          );
      return redactMoney("clubEntriesList", list, ctx.actor!);
    }),
  /** Takes one team out and gives back its share of the payment. */
  withdrawTeam: organizationProcedure("payments:write")
    .input(clubEntryRefundInputSchema)
    .output(clubEntryRefundResultSchema)
    .mutation(({ ctx, input }) => {
      refuseInDemo();
      return once(ctx, "operator.clubEntries.withdrawTeam", input, async () => {
        const result = await withdrawClubPlace(
          { ...personOf(ctx), organizationId: ctx.actor!.organizationId! },
          {
            registrationId: await placeRegistration(input.entryTeamId),
            reason: input.reason,
          },
        );
        return { status: result.status };
      });
    }),
});
