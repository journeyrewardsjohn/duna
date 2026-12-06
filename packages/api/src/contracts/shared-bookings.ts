/**
 * Contracts: shared court bookings, join requests and open-match court
 * holds (docs/product/shared-bookings.md). Amounts are integer minor units
 * and are absent (not zero) for a viewer who may not see them.
 */
import { z } from "zod";

const id = z.string().uuid();
const minor = z.number().int().nonnegative();
const when = z.iso.datetime();
const idempotencyKey = z.string().uuid();

export const sharedBookingSettingsSchema = z.object({
  sharedPaymentEnabled: z.boolean(),
  graceHours: z.number().int().min(1).max(168),
  halfHoldHours: z.number().int().min(2).max(72),
  lastSeatHoldHours: z.number().int().min(1).max(48),
  autoCancelHours: z.number().int().min(1).max(24),
});
export const sharedBookingSettingsOutputSchema =
  sharedBookingSettingsSchema.extend({
    /** Fixed by Duna, shown beside the club's own values. */
    fixed: z.object({
      shareDeadlineHoursAfterEnd: z.number(),
      lateShareWindowDays: z.number(),
      finalReminderMinutesBeforeDeadline: z.number(),
    }),
    defaults: sharedBookingSettingsSchema,
  });
export const setSharedBookingSettingsInputSchema = sharedBookingSettingsSchema
  .partial()
  .extend({ idempotencyKey });

export const sharedPaymentOfferSchema = z.object({
  offered: z.boolean(),
  capMinor: minor,
  shareDeadlineAt: when,
  consentText: z.string(),
  graceHours: z.number().int(),
  balanceOwedMinor: minor,
});

const shareStateSchema = z.enum([
  "paid",
  "unpaid",
  "paying",
  "removed",
  "covered",
]);
const settlementStatusSchema = z.enum([
  "charging",
  "charged",
  "nothing-due",
  "action-required",
  "owed",
  "cleared",
  "waived",
]);

export const sharedBookingStatusSchema = z.object({
  bookingId: id,
  venueName: z.string(),
  courtName: z.string(),
  startsAt: when,
  endsAt: when,
  timeZone: z.string(),
  bookingStatus: z.string(),
  rule: z.enum(["owner-guarantee", "legacy-split", "full"]),
  viewerRole: z.enum(["owner", "player", "staff"]),
  currency: z.string().length(3),
  shares: z
    .array(
      z.object({
        participantId: id,
        displayName: z.string(),
        owner: z.boolean(),
        isViewer: z.boolean(),
        state: shareStateSchema.optional(),
        shareMinor: minor.optional(),
        paidAt: when.optional(),
      }),
    )
    .readonly(),
  paidCount: z.number().int().optional(),
  unpaidCount: z.number().int().optional(),
  totalMinor: minor.optional(),
  paidMinor: minor.optional(),
  unpaidMinor: minor.optional(),
  shareDeadlineAt: when.optional(),
  latePayUntil: when.optional(),
  afterDeadline: z.boolean(),
  ownerGuarantee: z
    .object({ consentText: z.string(), capMinor: minor, acceptedAt: when })
    .optional(),
  settlement: z
    .object({
      status: settlementStatusSchema,
      amountMinor: minor.optional(),
      chargedMinor: minor.optional(),
      graceEndsAt: when.optional(),
      waiveReason: z.string().optional(),
    })
    .optional(),
  whatHappensNext: z.string(),
  nextAction: z.object({
    kind: z.enum(["pay-share", "pay-balance", "nudge", "invite", "none"]),
    label: z.string(),
    amountMinor: minor.optional(),
    inviteToken: z.string().optional(),
  }),
  canNudge: z.boolean(),
  openedToPublic: z.boolean(),
  match: z
    .object({
      pickupSessionId: id,
      slug: z.string(),
      title: z.string(),
      visibility: z.string(),
    })
    .optional(),
});
export const sharedBookingStatusListSchema = z
  .array(sharedBookingStatusSchema)
  .readonly();

export const sharedNoticeSchema = z.object({
  id,
  kind: z.string(),
  title: z.string(),
  body: z.string(),
  at: when,
  read: z.boolean(),
  bookingId: id.optional(),
  pickupSessionId: id.optional(),
  joinRequestId: id.optional(),
  conversationId: id.optional(),
  deepLink: z.string(),
});
export const sharedNoticeListSchema = z.array(sharedNoticeSchema).readonly();

export const joinRequestSchema = z.object({
  id,
  pickupSessionId: id,
  conversationId: id.optional(),
  messageId: id.optional(),
  matchTitle: z.string(),
  matchSlug: z.string(),
  startsAt: when,
  status: z.enum(["requested", "approved", "declined", "expired", "cancelled"]),
  decidedBy: z.enum(["owner", "players", "system"]).optional(),
  requester: z.object({
    personId: id,
    displayName: z.string(),
    avatarUrl: z.string().optional(),
    junior: z.boolean(),
  }),
  note: z.string().optional(),
  rating: z.number(),
  ratingRange: z.tuple([z.number(), z.number()]).readonly().optional(),
  approvals: z.number().int(),
  declines: z.number().int(),
  votesNeeded: z.number().int(),
  tally: z.string(),
  myVote: z.enum(["approve", "decline"]).optional(),
  mayDecide: z.boolean(),
  viewerIsOwner: z.boolean(),
  viewerIsRequester: z.boolean(),
  createdAt: when,
});
export const joinRequestListSchema = z.array(joinRequestSchema).readonly();

export const openMatchCourtSchema = z.object({
  pickupSessionId: id,
  origin: z.enum(["open", "private"]),
  state: z.enum(["not-held", "held", "released", "locked", "cancelled"]),
  requiredPlayers: z.number().int(),
  confirmedPlayers: z.number().int(),
  playersNeeded: z.number().int(),
  playersToHold: z.number().int().optional(),
  holdUntil: when.optional(),
  cancelAt: when.optional(),
  cancelReason: z.enum(["not-full", "no-court"]).optional(),
  courtName: z.string().optional(),
  timeZone: z.string(),
  line: z.string(),
});

export const matchStatusSchema = z.object({
  pickupSessionId: id,
  viewerHasPlace: z.boolean().optional(),
  placePriceMinor: minor.optional(),
  currency: z.string().length(3).optional(),
  court: openMatchCourtSchema.optional(),
  joinRequests: joinRequestListSchema,
  nextAction: z.object({
    kind: z.enum(["decide-request", "confirm-place", "invite", "none"]),
    label: z.string(),
    joinRequestId: id.optional(),
  }),
});

export const settlementPaymentSchema = z.object({
  mode: z.enum(["native", "hosted"]),
  amountMinor: minor,
  currency: z.string().length(3),
  capMinor: minor,
  checkoutUrl: z.url().optional(),
  checkoutSessionId: z.string().optional(),
  paymentSheet: z
    .object({
      publishableKey: z.string(),
      paymentIntentId: z.string(),
      paymentIntentClientSecret: z.string(),
      customerId: z.string(),
      customerSessionClientSecret: z.string(),
    })
    .optional(),
  charge: z
    .object({
      lines: z
        .array(z.object({ label: z.string(), amountMinor: minor }))
        .readonly(),
      taxMinor: minor,
      totalMinor: minor,
      currency: z.string(),
    })
    .optional(),
});

export const balanceOwedRowSchema = z.object({
  bookingId: id,
  status: z.enum(["owed", "action-required", "waived"]),
  amountMinor: minor,
  currency: z.string().length(3),
  ownerPersonId: id,
  ownerName: z.string(),
  unpaidShares: z.number().int(),
  bookingStartsAt: when,
  venueName: z.string(),
  courtName: z.string(),
  timeZone: z.string(),
  graceEndsAt: when.optional(),
  owedAt: when.optional(),
  waiveReason: z.string().optional(),
  resolvedAt: when.optional(),
});
export const balanceOwedListSchema = z.array(balanceOwedRowSchema).readonly();

const openMatchSlotSchema = z.object({
  courtId: id,
  localStartsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
  durationMinutes: z.number().int().min(15).max(480),
  format: z.enum(["2s", "3s", "4s", "6s"]),
});
export const quoteOpenMatchInputSchema = openMatchSlotSchema;
export const openMatchQuoteSchema = z.object({
  /** What each player, the host included, pays to join. */
  placePriceMinor: minor,
  courtRateMinor: minor,
  currency: z.string().length(3),
  requiredPlayers: z.number().int(),
  halfHoldHours: z.number().int(),
  lastSeatHoldHours: z.number().int(),
  autoCancelHours: z.number().int(),
});
export const createOpenMatchInputSchema = openMatchSlotSchema.extend({
  title: z.string().trim().max(80).optional(),
  matchType: z.enum(["competitive", "casual"]).optional(),
  genderPreference: z.enum(["open", "mens", "womens", "mixed"]).optional(),
  ratingMinimum: z.number().min(1).max(8).optional(),
  ratingMaximum: z.number().min(1).max(8).optional(),
  note: z.string().trim().max(500).optional(),
  /** The place price the host saw; a different price refuses the create. */
  expectedPlacePriceMinor: minor,
  idempotencyKey,
});
export const createdOpenMatchSchema = z.object({
  pickupSessionId: id,
  /** The match page, where the host pays their own place first. */
  slug: z.string(),
  placePriceMinor: minor,
  currency: z.string().length(3),
  requiredPlayers: z.number().int(),
});
export const deskShareQuoteInputSchema = z.object({
  bookingId: id,
  participantId: id,
});
export const deskShareQuoteSchema = z.object({
  participantId: id,
  displayName: z.string(),
  amountMinor: minor,
  currency: z.string().length(3),
  payable: z.boolean(),
});

export const bookingInputSchema = z.object({ bookingId: id });
export const matchInputSchema = z.object({ pickupSessionId: id });
export const nudgeInputSchema = z.object({ bookingId: id, idempotencyKey });
export const removePlayerInputSchema = z.object({
  bookingId: id,
  participantId: id,
  idempotencyKey,
});
export const payBalanceInputSchema = z.object({
  bookingId: id,
  paymentSurface: z.enum(["hosted", "native"]).default("hosted"),
  successUrl: z.url(),
  cancelUrl: z.url(),
  idempotencyKey,
});
export const requestToJoinInputSchema = z.object({
  pickupSessionId: id,
  subjectPersonId: id.optional(),
  note: z.string().trim().max(140).optional(),
  idempotencyKey,
});
export const voteJoinRequestInputSchema = z.object({
  requestId: id,
  vote: z.enum(["approve", "decline"]),
  idempotencyKey,
});
export const attachOpenMatchInputSchema = z.object({
  pickupSessionId: id,
  preferredCourtId: id.optional(),
  idempotencyKey,
});
export const openToPublicInputSchema = z.object({
  bookingId: id,
  idempotencyKey,
});
export const markNoticesReadInputSchema = z.object({
  noticeIds: z.array(id).max(100),
});
export const waiveBalanceInputSchema = z.object({
  bookingId: id,
  reason: z.string().trim().min(3).max(500),
  idempotencyKey,
});
export const deskShareInputSchema = z.object({
  bookingId: id,
  participantId: id,
  method: z.enum(["cash", "card-at-desk-external", "other"]),
  note: z.string().trim().max(300).optional(),
  idempotencyKey,
});
export const operatorSharedListInputSchema = z.object({
  from: when,
  to: when,
});
export const balancesInputSchema = z
  .object({ includeResolved: z.boolean().optional() })
  .optional();

export type SharedBookingStatusOutput = z.infer<
  typeof sharedBookingStatusSchema
>;
export type JoinRequestOutput = z.infer<typeof joinRequestSchema>;
export type OpenMatchCourtOutput = z.infer<typeof openMatchCourtSchema>;
export type MatchStatusOutput = z.infer<typeof matchStatusSchema>;
export type SharedNoticeOutput = z.infer<typeof sharedNoticeSchema>;
export type BalanceOwedRow = z.infer<typeof balanceOwedRowSchema>;
export type SharedBookingSettingsOutput = z.infer<
  typeof sharedBookingSettingsOutputSchema
>;
export type SharedPaymentOfferOutput = z.infer<typeof sharedPaymentOfferSchema>;
