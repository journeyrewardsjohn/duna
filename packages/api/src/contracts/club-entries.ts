/**
 * Contract: club-entries. A club enters its teams in a tournament, pays once,
 * hands in its rosters and invites its players. Procedures:
 * `player.clubEntries.*` (the director, signed in on the website or in the
 * app), `public.clubEntries.*` (what is on offer; the invitation page) and
 * `operator.clubEntries.*` (the club that runs the event).
 * Rules: docs/product/club-entries.md.
 */
import { clubInvitationRecipients } from "@duna/db/schema";
import { z } from "zod";
import {
  clubTeamsGenderSchema,
  clubTeamsInvitationStateSchema,
  clubTeamsJerseySchema,
} from "./club-teams";
import { w3DateTimeSchema, w3IdSchema } from "./w3-common";

const text = (max: number) => z.string().trim().min(1).max(max);
const currencySchema = z.string().regex(/^[A-Z]{3}$/);
const idempotencyKey = z.string().min(8).max(128);

/** Most teams one submission may enter; a larger club sends another. */
export const CLUB_ENTRY_MAX_TEAMS = 40;

export const clubEntryEventSchema = z.object({
  sessionId: w3IdSchema,
  slug: z.string(),
  title: z.string(),
  hostName: z.string(),
  startsAt: w3DateTimeSchema,
  endsAt: w3DateTimeSchema,
  timezone: z.string(),
  venue: z.string().optional(),
  registrationClosesAt: w3DateTimeSchema.optional(),
  /** The photograph its event page opens with. */
  imageUrl: z.string().optional(),
});
export type ClubEntryEvent = z.infer<typeof clubEntryEventSchema>;

export const clubEntryDivisionSchema = z.object({
  id: w3IdSchema,
  name: z.string(),
  ageLimit: z.number().int().optional(),
  gender: clubTeamsGenderSchema.optional(),
  /** For one team, whatever the club chose to price by. */
  teamPriceMinor: z.number().int().nonnegative(),
  currency: currencySchema,
  placesLeft: z.number().int().nonnegative(),
  maximumTeams: z.number().int().positive(),
  closed: z.enum(["full", "members-only"]).optional(),
});
export type ClubEntryDivision = z.infer<typeof clubEntryDivisionSchema>;

export const clubEntryPolicySchema = z.object({
  id: z.string(),
  title: z.string(),
  markdown: z.string(),
  required: z.boolean(),
  requireFullScroll: z.boolean(),
});

export const clubEntryOptionsInputSchema = z.object({ slug: text(96) });
export const clubEntryOptionsSchema = z.object({
  event: clubEntryEventSchema,
  divisions: z.array(clubEntryDivisionSchema),
  policies: z.array(clubEntryPolicySchema),
  /** Why no team can be entered at all right now. */
  closed: z
    .enum(["not-open", "registration-closed", "ended", "no-payments"])
    .optional(),
});
export type ClubEntryOptions = z.infer<typeof clubEntryOptionsSchema>;

/** Clubs the signed-in person runs, with the teams they could enter. */
export const clubEntryMyClubsSchema = z.object({
  clubs: z.array(
    z.object({
      id: w3IdSchema,
      name: z.string(),
      slug: z.string(),
      logoUrl: z.string().optional(),
      website: z.string().optional(),
      teams: z.array(
        z.object({
          id: w3IdSchema,
          name: z.string(),
          ageLimit: z.number().int().optional(),
          gender: clubTeamsGenderSchema.optional(),
          players: z.number().int().nonnegative(),
        }),
      ),
    }),
  ),
});
export type ClubEntryMyClubs = z.infer<typeof clubEntryMyClubsSchema>;

export const clubEntryTeamInputSchema = z.object({
  divisionId: w3IdSchema,
  name: text(80),
  clubTeamId: w3IdSchema.optional(),
});
export const clubEntryQuoteInputSchema = z.object({
  sessionId: w3IdSchema,
  teams: z.array(clubEntryTeamInputSchema).min(1).max(CLUB_ENTRY_MAX_TEAMS),
});
export const clubEntryQuoteSchema = z.object({
  lines: z.array(
    z.object({
      divisionId: w3IdSchema,
      divisionName: z.string(),
      teams: z.number().int().positive(),
      unitMinor: z.number().int().nonnegative(),
      amountMinor: z.number().int().nonnegative(),
    }),
  ),
  subtotalMinor: z.number().int().nonnegative(),
  feeMinor: z.number().int().nonnegative(),
  totalMinor: z.number().int().nonnegative(),
  currency: currencySchema,
  /** Tax, where the club charges it, is added on the payment page. */
  taxAtPayment: z.boolean(),
});
export type ClubEntryQuote = z.infer<typeof clubEntryQuoteSchema>;

export const clubEntryStartInputSchema = clubEntryQuoteInputSchema.extend({
  /** One of the person's clubs on Duna. Absent: set up after paying. */
  organizationId: w3IdSchema.optional(),
  clubName: text(120),
  clubWebsite: z.string().trim().max(2_000).optional(),
  acceptedPolicyIds: z.array(z.string().max(128)).max(40).default([]),
  readPolicyIds: z.array(z.string().max(128)).max(40).default([]),
  /** The version of Duna's Terms of Service the person agreed to. */
  acceptedTermsVersion: z.string().max(32),
  /** Its own box, unticked: optional email from Duna. */
  marketingEmail: z.boolean().default(false),
  /** The total the person saw; a different one is refused, never charged. */
  expectedTotalMinor: z.number().int().nonnegative(),
  origin: z.url(),
  idempotencyKey,
});
export const clubEntryStartResultSchema = z.object({
  entryId: w3IdSchema,
  /** Go here to pay; absent when nothing is due. */
  checkoutUrl: z.url().optional(),
  demoPaymentSimulated: z.boolean().optional(),
});
export type ClubEntryStartResult = z.infer<typeof clubEntryStartResultSchema>;

/** One team's place, read from its registration. */
export const clubEntryTeamStatusSchema = z.enum([
  "held",
  "entered",
  "waitlisted",
  "released",
  "withdrawn",
]);
export const clubEntryTeamSchema = z.object({
  id: w3IdSchema,
  name: z.string(),
  divisionId: w3IdSchema,
  divisionName: z.string(),
  amountMinor: z.number().int().nonnegative(),
  status: clubEntryTeamStatusSchema,
  clubTeamId: w3IdSchema.optional(),
  rosterSubmittedAt: w3DateTimeSchema.optional(),
  players: z.array(
    z.object({
      personId: w3IdSchema,
      displayName: z.string(),
      jerseyNumber: clubTeamsJerseySchema.optional(),
      position: z.string().optional(),
      isCaptain: z.boolean(),
      onDuna: z.boolean(),
    }),
  ),
});
export type ClubEntryTeam = z.infer<typeof clubEntryTeamSchema>;

export const clubEntrySchema = z.object({
  id: w3IdSchema,
  event: clubEntryEventSchema,
  clubName: z.string(),
  clubWebsite: z.string().optional(),
  club: z
    .object({
      id: w3IdSchema,
      name: z.string(),
      slug: z.string(),
      logoUrl: z.string().optional(),
      primaryColor: z.string().optional(),
    })
    .optional(),
  payment: z.enum(["paid", "waiting", "released", "nothing-due", "refunded"]),
  /** Held places are released then. */
  holdExpiresAt: w3DateTimeSchema.optional(),
  totalMinor: z.number().int().nonnegative(),
  currency: currencySchema,
  teams: z.array(clubEntryTeamSchema),
  invitations: z.object({
    ready: z.number().int().nonnegative(),
    needEmail: z.number().int().nonnegative(),
    sent: z.number().int().nonnegative(),
    joined: z.number().int().nonnegative(),
  }),
});
export type ClubEntry = z.infer<typeof clubEntrySchema>;

export const clubEntryIdInputSchema = z.object({ entryId: w3IdSchema });
export const clubEntryCancelInputSchema = clubEntryIdInputSchema;
export const clubEntryListSchema = z.object({
  entries: z.array(clubEntrySchema),
});

export const clubEntryCreateClubInputSchema = z.object({
  entryId: w3IdSchema,
  name: text(120),
  website: z.string().trim().max(2_000).optional(),
  volleyballTypes: z
    .array(z.enum(["beach", "indoor"]))
    .min(1)
    .max(2),
  acceptTerms: z.literal(true),
});
export const clubEntryLinkClubInputSchema = z.object({
  entryId: w3IdSchema,
  organizationId: w3IdSchema,
});
export const clubEntrySubmitRosterInputSchema = z.object({
  entryTeamId: w3IdSchema,
  clubTeamId: w3IdSchema,
  idempotencyKey,
});

// ---------------------------------------------------------------------------
// The club's look, coaches and teams, found on its website
// ---------------------------------------------------------------------------

/** A coach or a team the website names, before the director keeps it. */
export const clubEntryLookItemSchema = z.object({
  id: w3IdSchema,
  name: z.string(),
  detail: z.string().optional(),
  /** Set when another website said it. */
  note: z.string().optional(),
});
export type ClubEntryLookItem = z.infer<typeof clubEntryLookItemSchema>;
export const clubEntryLookSchema = z.object({
  status: z.enum([
    "none",
    "reading",
    "found",
    "nothing-found",
    "needs-permission",
    "failed",
    "saved",
    "not-configured",
  ]),
  message: z.string().optional(),
  logoUrl: z.string().optional(),
  /** For the top of the club's page, and the mood of its card video. */
  photoUrl: z.string().optional(),
  videoUrl: z.string().optional(),
  primaryColor: z.string().optional(),
  accentColor: z.string().optional(),
  /** While it reads: pages done, and how many there are so far. */
  progress: z
    .object({ read: z.number().int(), total: z.number().int() })
    .optional(),
  coaches: z.array(clubEntryLookItemSchema).optional(),
  teams: z.array(clubEntryLookItemSchema).optional(),
});
export type ClubEntryLook = z.infer<typeof clubEntryLookSchema>;
export const clubEntryFindLookInputSchema = z.object({
  entryId: w3IdSchema,
  website: z.string().trim().min(4).max(2_000),
  allowReading: z.boolean().optional(),
});
export const clubEntryKeepLookInputSchema = z.object({
  entryId: w3IdSchema,
  logo: z.boolean(),
  photo: z.boolean(),
  video: z.boolean().default(false),
  colors: z.boolean(),
  coachIds: z.array(w3IdSchema).max(200).default([]),
  teamIds: z.array(w3IdSchema).max(200).default([]),
  idempotencyKey,
});

// ---------------------------------------------------------------------------
// Invitations
// ---------------------------------------------------------------------------

export const clubInvitationPersonSchema = z.object({
  personId: w3IdSchema,
  displayName: z.string(),
  teamName: z.string(),
  jerseyNumber: clubTeamsJerseySchema.optional(),
  recipient: z.enum(clubInvitationRecipients),
  recipientName: z.string().optional(),
  email: z.string().optional(),
  state: clubTeamsInvitationStateSchema,
  /** The address belongs to a verified Duna account. */
  onDuna: z.boolean(),
  /** Can still be sent again. */
  canSend: z.boolean(),
  lastSentAt: w3DateTimeSchema.optional(),
});
export type ClubInvitationPerson = z.infer<typeof clubInvitationPersonSchema>;

export const clubInvitationListSchema = z.object({
  people: z.array(clubInvitationPersonSchema),
  /** False: Duna can't send email yet; links can still be copied. */
  emailReady: z.boolean(),
  preview: z.object({
    subject: z.string(),
    html: z.string(),
    text: z.string(),
  }),
});
export type ClubInvitationList = z.infer<typeof clubInvitationListSchema>;

/** The players of a tournament entry, or of one of the club's teams. */
const scope = {
  entryId: w3IdSchema.optional(),
  clubTeamId: w3IdSchema.optional(),
};
export const clubInvitationListInputSchema = z.object(scope);
export const clubInvitationAddressInputSchema = z.object({
  ...scope,
  personId: w3IdSchema,
  recipient: z.enum(clubInvitationRecipients),
  recipientName: z.string().trim().max(120).optional(),
  email: z.email().max(254),
});
export const clubInvitationSendInputSchema = z.object({
  ...scope,
  personIds: z.array(w3IdSchema).min(1).max(1_000),
  idempotencyKey,
});
export const clubInvitationSendResultSchema = z.object({
  sent: z.number().int().nonnegative(),
  queued: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
});
export type ClubInvitationSendResult = z.infer<
  typeof clubInvitationSendResultSchema
>;

export const clubInvitationTokenInputSchema = z.object({
  token: z.string().min(32).max(64),
});
/** What anyone holding the link sees: a first name, never an address. */
export const clubInvitationPageSchema = z.object({
  status: z.enum(["open", "claimed", "expired"]),
  recipient: z.enum(clubInvitationRecipients),
  playerFirstName: z.string(),
  inviterName: z.string(),
  club: z.object({
    name: z.string(),
    logoUrl: z.string().optional(),
    primaryColor: z.string().optional(),
  }),
  teamName: z.string().optional(),
  event: clubEntryEventSchema.optional(),
  /** What a parent agrees to for their child; guardians only. */
  consentText: z.string().optional(),
});
export type ClubInvitationPage = z.infer<typeof clubInvitationPageSchema>;

export const clubInvitationClaimInputSchema = z.object({
  token: z.string().min(32).max(64),
  /** The parent's child who already has a Duna profile. */
  childPersonId: w3IdSchema.optional(),
  /** Or, for a child new to Duna, what a parent says about them. */
  child: z
    .object({
      birthDate: z.iso.date(),
      relationship: text(48),
      consentConfirmed: z.literal(true),
    })
    .optional(),
});
export const clubInvitationClaimResultSchema = z.object({
  playerPersonId: w3IdSchema,
  eventSlug: z.string().optional(),
  /** Duna still checks that this adult is the child's guardian. */
  guardianReview: z.boolean(),
});
export type ClubInvitationClaimResult = z.infer<
  typeof clubInvitationClaimResultSchema
>;

// ---------------------------------------------------------------------------
// The club that runs the event
// ---------------------------------------------------------------------------

export const clubEntryHostListInputSchema = z.object({ sessionId: w3IdSchema });
export const clubEntryHostListSchema = z.object({
  entries: z.array(
    clubEntrySchema.extend({
      submittedBy: z.object({
        displayName: z.string(),
        email: z.string().optional(),
      }),
      // Absent for staff who may not see it (money-visibility.ts).
      totalMinor: clubEntrySchema.shape.totalMinor.optional(),
      payment: clubEntrySchema.shape.payment.optional(),
      teams: z.array(
        clubEntryTeamSchema.extend({
          amountMinor: clubEntryTeamSchema.shape.amountMinor.optional(),
        }),
      ),
    }),
  ),
});
export type ClubEntryHostList = z.infer<typeof clubEntryHostListSchema>;
export const clubEntryRefundInputSchema = z.object({
  entryTeamId: w3IdSchema,
  reason: text(300),
  idempotencyKey,
});
export const clubEntryRefundResultSchema = z.object({ status: z.string() });
