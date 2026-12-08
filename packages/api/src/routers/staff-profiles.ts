/**
 * Router seam: staff profiles (owner: STAFF-PROFILE). A team member's photo,
 * their playing and coaching gallery (also in the club media library) and
 * the Duna player profile they connected.
 *
 * Mounted in ../router.ts:
 *   operator.staffProfiles  reads need `members:read`; every change is
 *                           checked again in the service (the member, or an
 *                           owner or manager; a player link only by the
 *                           member) and writes an audit row.
 *   player.staffProfiles    the player account opens and confirms a link.
 *   public.staffProfiles    what a public coach page adds.
 *
 * Demo mode has no database: reads answer an empty profile and changes say
 * nothing was changed.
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
import { loadPublicCoach } from "../catalog-service";
import {
  clubMediaLibraryInputSchema,
  clubMediaLibrarySchema,
  publicCoachShowcaseInputSchema,
  publicCoachShowcaseSchema,
  staffAddMediaInputSchema,
  staffConfirmLinkResultSchema,
  staffLinkInvitationSchema,
  staffLinkTokenInputSchema,
  staffMediaIdInputSchema,
  staffMediaUploadContextSchema,
  staffProfileMediaItemSchema,
  staffProfilePersonInputSchema,
  staffProfileShowcaseSchema,
  staffReorderMediaInputSchema,
  staffSetPortraitInputSchema,
  staffStartPlayerLinkInputSchema,
  staffStartPlayerLinkResultSchema,
  staffUpdateMediaInputSchema,
} from "../contracts/staff-profiles";
import type { ApiActor } from "../context";
import { usesDemoData } from "../services/data-source";
import {
  addStaffMedia,
  canManageTeam,
  confirmStaffLink,
  loadClubMediaLibrary,
  loadPublicCoachShowcase,
  loadStaffLinkInvitation,
  loadStaffShowcase,
  removeStaffMedia,
  removeStaffPortrait,
  reorderStaffMedia,
  restoreStaffMedia,
  setStaffPortrait,
  STAFF_GALLERY_LIMIT,
  staffUploadContext,
  startStaffPlayerLink,
  unlinkStaffPlayer,
  updateStaffMedia,
  type StaffProfileViewer,
} from "../services/staff-profiles";

interface Ctx {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}

function viewerOf(ctx: Ctx): StaffProfileViewer {
  return {
    personId: ctx.actor.personId,
    scopes: ctx.actor.scopes,
    organizationId: ctx.organizationId,
    requestId: ctx.requestId,
    ipAddress: ctx.ipAddress,
    now: ctx.now,
  };
}

function noDemo(): void {
  if (usesDemoData()) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "This is demo data, so nothing was changed.",
    });
  }
}

const read = organizationProcedure("members:read");
const change = organizationProcedure("members:read").use(
  rateLimitMiddleware({
    id: "operator-staff-profile-change",
    capacity: 60,
    refillPerMinute: 30,
    scope: "organization",
  }),
);

export const staffProfilesOperatorRouter = router({
  /** A member's photo, gallery and player link, and what the viewer may do. */
  showcase: read
    .input(staffProfilePersonInputSchema)
    .output(staffProfileShowcaseSchema)
    .query(({ ctx, input }) => {
      if (usesDemoData()) {
        const isSelf = ctx.actor.personId === input.personId;
        return {
          organizationId: ctx.organizationId,
          staffProfileId: input.personId,
          personId: input.personId,
          isSelf,
          canEdit: isSelf || canManageTeam(ctx.actor.scopes),
          canUnlink: isSelf || canManageTeam(ctx.actor.scopes),
          isMinor: false,
          portrait: null,
          gallery: [],
          playerLink: { state: "none" as const },
          selfHasPlayerProfile: false,
          galleryLimit: STAFF_GALLERY_LIMIT,
        };
      }
      return loadStaffShowcase(viewerOf(ctx), input.personId);
    }),

  /**
   * The club media library (gallery photos and clips, tagged with the team
   * member they show), for reuse on the club's site and offerings.
   */
  mediaLibrary: read
    .input(clubMediaLibraryInputSchema)
    .output(clubMediaLibrarySchema)
    .query(({ ctx, input }) => {
      if (usesDemoData()) return { items: [] };
      return loadClubMediaLibrary(ctx.organizationId, input);
    }),

  /** Where an upload may go; asked before the storage token is made. */
  uploadContext: change
    .input(staffProfilePersonInputSchema)
    .output(staffMediaUploadContextSchema)
    .query(({ ctx, input }) => {
      noDemo();
      return staffUploadContext(viewerOf(ctx), input.personId);
    }),

  setPortrait: change
    .input(staffSetPortraitInputSchema)
    .output(z.object({ id: z.string().uuid(), url: z.string() }))
    .mutation(({ ctx, input }) => {
      noDemo();
      return setStaffPortrait(viewerOf(ctx), input);
    }),

  removePortrait: change
    .input(staffProfilePersonInputSchema)
    .output(z.object({ removed: z.boolean() }))
    .mutation(({ ctx, input }) => {
      noDemo();
      return removeStaffPortrait(viewerOf(ctx), input.personId);
    }),

  addMedia: change
    .input(staffAddMediaInputSchema)
    .output(staffProfileMediaItemSchema)
    .mutation(({ ctx, input }) => {
      noDemo();
      return addStaffMedia(viewerOf(ctx), input);
    }),

  updateMedia: change
    .input(staffUpdateMediaInputSchema)
    .output(staffProfileMediaItemSchema)
    .mutation(({ ctx, input }) => {
      noDemo();
      return updateStaffMedia(viewerOf(ctx), input);
    }),

  reorderMedia: change
    .input(staffReorderMediaInputSchema)
    .output(z.object({ order: z.array(z.string().uuid()).readonly() }))
    .mutation(({ ctx, input }) => {
      noDemo();
      return reorderStaffMedia(viewerOf(ctx), input);
    }),

  removeMedia: change
    .input(staffMediaIdInputSchema)
    .output(z.object({ removed: z.literal(true) }))
    .mutation(({ ctx, input }) => {
      noDemo();
      return removeStaffMedia(viewerOf(ctx), input);
    }),

  restoreMedia: change
    .input(staffMediaIdInputSchema)
    .output(z.object({ restored: z.boolean() }))
    .mutation(({ ctx, input }) => {
      noDemo();
      return restoreStaffMedia(viewerOf(ctx), input);
    }),

  /** Only the member themselves; checked in the service. */
  startPlayerLink: change
    .input(staffStartPlayerLinkInputSchema)
    .output(staffStartPlayerLinkResultSchema)
    .mutation(({ ctx, input }) => {
      noDemo();
      return startStaffPlayerLink(viewerOf(ctx), input);
    }),

  unlinkPlayer: change
    .input(staffProfilePersonInputSchema)
    .output(z.object({ unlinked: z.boolean() }))
    .mutation(({ ctx, input }) => {
      noDemo();
      return unlinkStaffPlayer(viewerOf(ctx), input.personId);
    }),
});

const playerLink = protectedProcedure.use(
  rateLimitMiddleware({
    id: "player-staff-link",
    capacity: 20,
    refillPerMinute: 10,
  }),
);

export const staffProfilesPlayerRouter = router({
  /** What a coach link is, for the signed-in account that opened it. */
  linkInvitation: playerLink
    .input(staffLinkTokenInputSchema)
    .output(staffLinkInvitationSchema)
    .query(({ ctx, input }) => {
      if (usesDemoData()) throw new TRPCError({ code: "NOT_FOUND" });
      return loadStaffLinkInvitation(
        {
          personId: ctx.actor.personId,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
          now: ctx.now,
        },
        input.token,
      );
    }),

  /** The player account itself confirms; the account is never from input. */
  confirmLink: playerLink
    .input(staffLinkTokenInputSchema)
    .output(staffConfirmLinkResultSchema)
    .mutation(({ ctx, input }) => {
      noDemo();
      return confirmStaffLink(
        {
          personId: ctx.actor.personId,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
          now: ctx.now,
        },
        input.token,
      );
    }),
});

export const staffProfilesPublicRouter = router({
  /** The photo, chosen gallery and public player card of a public coach. */
  coachShowcase: publicProcedure
    .input(publicCoachShowcaseInputSchema)
    .output(publicCoachShowcaseSchema)
    .query(async ({ ctx, input }) => {
      if (usesDemoData())
        return { portraitUrl: null, gallery: [], player: null };
      // The same gate as the coach page: an adult, public coach, or nothing.
      const coach = await loadPublicCoach(input.handle, input.organizationSlug);
      if (!coach) throw new TRPCError({ code: "NOT_FOUND" });
      return loadPublicCoachShowcase({
        organizationId: coach.organizationId,
        personId: coach.personId,
        now: ctx.now,
      });
    }),
});
