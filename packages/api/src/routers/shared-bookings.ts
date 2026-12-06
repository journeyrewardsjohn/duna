/**
 * Router seam: shared court bookings, join requests and open-match court
 * holds (SPLIT). Shapes in ../contracts/shared-bookings.ts; rules in
 * ../services/shared-bookings/ and @duna/core; the reference is
 * docs/product/shared-bookings.md.
 *
 * Mounted once in ../router.ts:
 *   player.sharedBookings    protectedProcedure (adultProcedure for money).
 *   operator.sharedBookings  organizationProcedure("sessions:read") for the
 *     split state on the schedule (money only for those who may see it,
 *     decided here from the actor); `payments:read` for the balance-owed
 *     list; `payments:write` to waive or change the settings;
 *     `payments:collect` to record a share paid at the desk (the existing
 *     desk payment scope).
 *
 * Every write carries an idempotency key, is role-checked and is audited.
 */
import {
  FINAL_REMINDER_MINUTES_BEFORE_DEADLINE,
  LATE_SHARE_WINDOW_DAYS,
  SHARED_BOOKING_DEFAULTS,
  SHARE_DEADLINE_HOURS_AFTER_END,
  type SharedBookingSettings,
} from "@duna/core";
import {
  demoBalancesOwed,
  demoCreateOpenMatch,
  demoOpenMatchQuote,
  demoJoinRequests,
  demoMarkNoticesRead,
  demoMatchStatus,
  demoMySharedBooking,
  demoMySharedBookings,
  demoNudge,
  demoOperatorSharedBooking,
  demoOperatorSharedBookings,
  demoPayBalance,
  demoRemovePlayer,
  demoRequestToJoin,
  demoSetSharedBookingSettings,
  demoSharedBookingSettings,
  demoSharedNotices,
  demoVoteOnJoinRequest,
  demoWaiveBalance,
} from "@duna/core/demo/shared-bookings";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  adultProcedure,
  organizationProcedure,
  protectedProcedure,
  rateLimitMiddleware,
  router,
} from "../auth";
import type { ApiActor, ApiContext } from "../context";
import {
  attachOpenMatchInputSchema,
  createOpenMatchInputSchema,
  createdOpenMatchSchema,
  deskShareQuoteInputSchema,
  deskShareQuoteSchema,
  openMatchQuoteSchema,
  quoteOpenMatchInputSchema,
  balanceOwedListSchema,
  balancesInputSchema,
  bookingInputSchema,
  deskShareInputSchema,
  joinRequestListSchema,
  joinRequestSchema,
  markNoticesReadInputSchema,
  matchInputSchema,
  matchStatusSchema,
  nudgeInputSchema,
  openMatchCourtSchema,
  openToPublicInputSchema,
  operatorSharedListInputSchema,
  payBalanceInputSchema,
  removePlayerInputSchema,
  requestToJoinInputSchema,
  setSharedBookingSettingsInputSchema,
  settlementPaymentSchema,
  sharedBookingSettingsOutputSchema,
  sharedBookingStatusListSchema,
  sharedBookingStatusSchema,
  sharedNoticeListSchema,
  voteJoinRequestInputSchema,
  waiveBalanceInputSchema,
} from "../contracts/shared-bookings";
import {
  IdempotencyConflictError,
  IdempotencyInProgressError,
  executeIdempotent,
} from "../idempotency";
import { moneyVisibilityFor, type MoneyVisibility } from "../money-visibility";
import { usesDemoData } from "../services/data-source";
import {
  SharedBookingError,
  attachOpenMatchCourt,
  createOpenMatch,
  deskShareQuote,
  quoteOpenMatch,
  listBalancesOwed,
  listJoinRequests,
  listMySharedBookings,
  listMySharedNotices,
  listOperatorSharedBookings,
  loadMatchStatus,
  loadMySharedBooking,
  loadOperatorSharedBooking,
  loadSharedBookingSettings,
  markSharedNoticesRead,
  nudgeUnpaidPlayers,
  openPrivateBookingToPublic,
  recordDeskSharePayment,
  removeSharedBookingPlayer,
  requestToJoinMatch,
  saveSharedBookingSettings,
  startSettlementPayment,
  voteOnJoinRequest,
  waiveSharedBookingBalance,
} from "../services/shared-bookings";

export function sharedBookingTrpcError(error: SharedBookingError): TRPCError {
  const code =
    error.code === "NOT_FOUND"
      ? "NOT_FOUND"
      : error.code === "FORBIDDEN"
        ? "FORBIDDEN"
        : error.code === "INVALID"
          ? "BAD_REQUEST"
          : error.code === "ALREADY_DECIDED" ||
              error.code === "PAYMENT_IN_PROGRESS"
            ? "CONFLICT"
            : "PRECONDITION_FAILED";
  return new TRPCError({ code, message: error.message, cause: error });
}

async function guarded<T>(execute: () => Promise<T>): Promise<T> {
  try {
    return await execute();
  } catch (error) {
    if (error instanceof SharedBookingError) {
      throw sharedBookingTrpcError(error);
    }
    if (error instanceof IdempotencyConflictError) {
      throw new TRPCError({ code: "CONFLICT", message: error.message });
    }
    if (error instanceof IdempotencyInProgressError) {
      throw new TRPCError({
        code: "TOO_MANY_REQUESTS",
        message: error.message,
      });
    }
    throw error;
  }
}

async function idempotent<T extends object>(input: {
  readonly ctx: ApiContext;
  readonly procedure: string;
  readonly key: string;
  readonly request: Readonly<Record<string, unknown>>;
  readonly execute: () => Promise<T>;
}): Promise<T> {
  return guarded(
    async () =>
      (
        await executeIdempotent({
          key: input.key,
          procedure: `sharedBookings.${input.procedure}`,
          personId: input.ctx.actor?.personId,
          organizationId: input.ctx.actor?.organizationId,
          request: JSON.parse(JSON.stringify(input.request)),
          now: input.ctx.now,
          execute: input.execute,
        })
      ).result,
  );
}

const writes = rateLimitMiddleware({
  id: "shared-bookings-write",
  capacity: 20,
  refillPerMinute: 10,
});
const ok = z.object({ ok: z.literal(true) });

export const sharedBookingsPlayerRouter = router({
  /** The shared bookings I am on that still need something. */
  mine: protectedProcedure
    .output(sharedBookingStatusListSchema)
    .query(({ ctx }) =>
      usesDemoData()
        ? demoMySharedBookings(ctx.now)
        : guarded(() =>
            listMySharedBookings({
              personId: ctx.actor!.personId,
              now: ctx.now,
            }),
          ),
    ),
  booking: protectedProcedure
    .input(bookingInputSchema)
    .output(sharedBookingStatusSchema)
    .query(({ ctx, input }) =>
      usesDemoData()
        ? demoMySharedBooking(input.bookingId, ctx.now)
        : guarded(() =>
            loadMySharedBooking({
              personId: ctx.actor!.personId,
              bookingId: input.bookingId,
              now: ctx.now,
            }),
          ),
    ),
  notices: protectedProcedure
    .output(sharedNoticeListSchema)
    .query(({ ctx }) =>
      usesDemoData()
        ? demoSharedNotices(ctx.now)
        : listMySharedNotices({ personId: ctx.actor!.personId, now: ctx.now }),
    ),
  markNoticesRead: protectedProcedure
    .input(markNoticesReadInputSchema)
    .output(ok)
    .mutation(async ({ ctx, input }) => {
      if (usesDemoData()) return demoMarkNoticesRead(input.noticeIds);
      await markSharedNoticesRead({
        personId: ctx.actor!.personId,
        noticeIds: input.noticeIds,
        now: ctx.now,
      });
      return { ok: true as const };
    }),
  nudge: adultProcedure
    .use(writes)
    .input(nudgeInputSchema)
    .output(z.object({ nudged: z.number().int() }))
    .mutation(({ ctx, input }) =>
      usesDemoData()
        ? demoNudge()
        : idempotent({
            ctx,
            procedure: "nudge",
            key: input.idempotencyKey,
            request: input,
            execute: () =>
              nudgeUnpaidPlayers({
                actor: ctx.actor!,
                bookingId: input.bookingId,
                traceId: ctx.requestId,
                now: ctx.now,
              }),
          }),
    ),
  removePlayer: adultProcedure
    .use(writes)
    .input(removePlayerInputSchema)
    .output(
      z.object({
        removed: z.literal(true),
        ownerNowCoversMinor: z.number().int(),
      }),
    )
    .mutation(({ ctx, input }) =>
      usesDemoData()
        ? demoRemovePlayer(input.participantId)
        : idempotent({
            ctx,
            procedure: "removePlayer",
            key: input.idempotencyKey,
            request: input,
            execute: () =>
              removeSharedBookingPlayer({
                actor: ctx.actor!,
                bookingId: input.bookingId,
                participantId: input.participantId,
                traceId: ctx.requestId,
                now: ctx.now,
              }),
          }),
    ),
  /** "Pay now" for what an automatic charge could not take. */
  payBalance: adultProcedure
    .use(writes)
    .input(payBalanceInputSchema)
    .output(settlementPaymentSchema)
    .mutation(({ ctx, input }) =>
      usesDemoData()
        ? demoPayBalance()
        : idempotent({
            ctx,
            procedure: "payBalance",
            key: input.idempotencyKey,
            request: input,
            execute: () =>
              startSettlementPayment({
                actor: ctx.actor!,
                bookingId: input.bookingId,
                paymentSurface: input.paymentSurface,
                successUrl: input.successUrl,
                cancelUrl: input.cancelUrl,
                idempotencyKey: input.idempotencyKey,
                now: ctx.now,
              }),
          }),
    ),
  openToPublic: adultProcedure
    .use(writes)
    .input(openToPublicInputSchema)
    .output(z.object({ pickupSessionId: z.string().uuid(), slug: z.string() }))
    .mutation(({ ctx, input }) =>
      usesDemoData()
        ? {
            pickupSessionId: input.bookingId,
            slug: `pickup-${input.bookingId}`,
          }
        : idempotent({
            ctx,
            procedure: "openToPublic",
            key: input.idempotencyKey,
            request: input,
            execute: () =>
              openPrivateBookingToPublic({
                actor: ctx.actor!,
                bookingId: input.bookingId,
                traceId: ctx.requestId,
                now: ctx.now,
              }),
          }),
    ),
  /** A match's court state, join requests and my next action. */
  match: protectedProcedure
    .input(matchInputSchema)
    .output(matchStatusSchema)
    .query(({ ctx, input }) =>
      usesDemoData()
        ? demoMatchStatus(input.pickupSessionId, ctx.now)
        : guarded(() =>
            loadMatchStatus({
              personId: ctx.actor!.personId,
              pickupSessionId: input.pickupSessionId,
              now: ctx.now,
            }),
          ),
    ),
  /** Requests I can decide, and my own: the Messages "Match requests" thread. */
  joinRequests: protectedProcedure
    .output(joinRequestListSchema)
    .query(({ ctx }) =>
      usesDemoData()
        ? demoJoinRequests(ctx.now)
        : listJoinRequests({ personId: ctx.actor!.personId, now: ctx.now }),
    ),
  requestToJoin: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "match-join-request",
        capacity: 6,
        refillPerMinute: 2,
      }),
    )
    .input(requestToJoinInputSchema)
    .output(z.object({ id: z.string().uuid(), status: z.string() }))
    .mutation(({ ctx, input }) =>
      usesDemoData()
        ? demoRequestToJoin(input.pickupSessionId)
        : idempotent({
            ctx,
            procedure: "requestToJoin",
            key: input.idempotencyKey,
            request: input,
            execute: () =>
              requestToJoinMatch({
                actor: ctx.actor!,
                pickupSessionId: input.pickupSessionId,
                subjectPersonId: input.subjectPersonId,
                note: input.note,
                traceId: ctx.requestId,
                ipAddress: ctx.ipAddress,
                now: ctx.now,
              }),
          }),
    ),
  voteOnJoinRequest: protectedProcedure
    .use(writes)
    .input(voteJoinRequestInputSchema)
    .output(joinRequestSchema)
    .mutation(({ ctx, input }) =>
      usesDemoData()
        ? demoVoteOnJoinRequest(input.requestId, input.vote, ctx.now)
        : idempotent({
            ctx,
            procedure: "voteOnJoinRequest",
            key: input.idempotencyKey,
            request: input,
            execute: () =>
              voteOnJoinRequest({
                actor: ctx.actor!,
                requestId: input.requestId,
                vote: input.vote,
                traceId: ctx.requestId,
                ipAddress: ctx.ipAddress,
                now: ctx.now,
              }),
          }),
    ),
  /** What a place in a new open match at this court and time would cost. */
  quoteOpenMatch: adultProcedure
    .input(quoteOpenMatchInputSchema)
    .output(openMatchQuoteSchema)
    .query(({ ctx, input }) =>
      usesDemoData()
        ? demoOpenMatchQuote(input.format)
        : guarded(() => quoteOpenMatch({ actor: ctx.actor!, ...input })),
    ),
  /**
   * A public match at a club's bookable court. Every player, the host
   * included, pays a place when they join (the existing match checkout).
   */
  createOpenMatch: adultProcedure
    .use(writes)
    .input(createOpenMatchInputSchema)
    .output(createdOpenMatchSchema)
    .mutation(({ ctx, input }) =>
      usesDemoData()
        ? demoCreateOpenMatch(input.format)
        : idempotent({
            ctx,
            procedure: "createOpenMatch",
            key: input.idempotencyKey,
            request: input,
            execute: async () => {
              const quote = await quoteOpenMatch({
                actor: ctx.actor!,
                ...input,
              });
              if (quote.placePriceMinor !== input.expectedPlacePriceMinor) {
                throw new SharedBookingError(
                  "NOT_AVAILABLE",
                  "The price of a place changed. Nothing was created. Review the new price and confirm again.",
                );
              }
              return createOpenMatch({
                actor: ctx.actor!,
                courtId: input.courtId,
                localStartsAt: input.localStartsAt,
                durationMinutes: input.durationMinutes,
                format: input.format,
                title: input.title,
                matchType: input.matchType,
                genderPreference: input.genderPreference,
                ratingMinimum: input.ratingMinimum,
                ratingMaximum: input.ratingMaximum,
                note: input.note,
                traceId: ctx.requestId,
                ipAddress: ctx.ipAddress,
                now: ctx.now,
              });
            },
          }),
    ),
  attachOpenMatchCourt: adultProcedure
    .use(writes)
    .input(attachOpenMatchInputSchema)
    .output(z.object({ court: openMatchCourtSchema.optional() }))
    .mutation(({ ctx, input }) =>
      usesDemoData()
        ? { court: demoMatchStatus(input.pickupSessionId, ctx.now).court }
        : idempotent({
            ctx,
            procedure: "attachOpenMatchCourt",
            key: input.idempotencyKey,
            request: input,
            execute: async () => {
              await attachOpenMatchCourt({
                actor: ctx.actor!,
                pickupSessionId: input.pickupSessionId,
                preferredCourtId: input.preferredCourtId,
                traceId: ctx.requestId,
                now: ctx.now,
              });
              const status = await loadMatchStatus({
                personId: ctx.actor!.personId,
                pickupSessionId: input.pickupSessionId,
                now: ctx.now,
              });
              return { court: status.court };
            },
          }),
    ),
});

function settingsOf(
  input: z.infer<typeof setSharedBookingSettingsInputSchema>,
): Partial<SharedBookingSettings> {
  // Only what was sent: an absent value keeps the club's current one.
  const { idempotencyKey, ...settings } = input;
  void idempotencyKey;
  return Object.fromEntries(
    Object.entries(settings).filter(([, value]) => value !== undefined),
  );
}

async function settingsOutput(organizationId: string) {
  return {
    ...(await loadSharedBookingSettings(organizationId)),
    fixed: {
      shareDeadlineHoursAfterEnd: SHARE_DEADLINE_HOURS_AFTER_END,
      lateShareWindowDays: LATE_SHARE_WINDOW_DAYS,
      finalReminderMinutesBeforeDeadline:
        FINAL_REMINDER_MINUTES_BEFORE_DEADLINE,
    },
    defaults: SHARED_BOOKING_DEFAULTS,
  };
}

/**
 * Who sees a shared booking's money (docs/product/money-visibility.md):
 * amounts with `payments:read` / `payments:write`; who has paid, without
 * amounts, for the front desk (`payments:collect`). Coaches and scorers see
 * participation only, even though a coach may collect for their own lessons.
 */
export function sharedBookingVisibility(
  actor: Pick<ApiActor, "scopes" | "roles">,
): MoneyVisibility {
  const money = moneyVisibilityFor(actor);
  const coachOrScorerOnly = actor.roles.every((role) =>
    ["coach", "scorekeeper", "player", "guardian"].includes(role),
  );
  return {
    amounts: money.amounts,
    paidState: money.amounts || (money.paidState && !coachOrScorerOnly),
  };
}

const schedule = organizationProcedure("sessions:read");
const collect = organizationProcedure("payments:collect");
const moneyRead = organizationProcedure("payments:read");
const moneyWrite = organizationProcedure("payments:write");

/**
 * "Who still owes for tonight?" (Ask Duna reads this, as HQ and Pro do):
 * the shared bookings of one day with who has and has not paid, and the
 * club's open balances. Amounts appear only for roles that may see money;
 * `payments:collect` sees who has paid; others see participation only.
 */
export const whoStillOwesProcedure = schedule
  .input(
    z
      .object({
        /** Start of the window (default: now minus 12 hours). */
        from: z.iso.datetime().optional(),
        /** End of the window (default: `from` plus 36 hours). */
        to: z.iso.datetime().optional(),
      })
      .optional(),
  )
  .output(
    z.object({
      moneyVisible: z.boolean(),
      bookings: sharedBookingStatusListSchema,
      balancesOwed: balanceOwedListSchema.optional(),
    }),
  )
  .query(async ({ ctx, input }) => {
    const money = sharedBookingVisibility(ctx.actor!);
    const from = input?.from
      ? new Date(input.from)
      : new Date(ctx.now.getTime() - 12 * 3_600_000);
    const to = input?.to
      ? new Date(input.to)
      : new Date(from.getTime() + 36 * 3_600_000);
    const bookings = usesDemoData()
      ? demoOperatorSharedBookings(ctx.now, money)
      : await listOperatorSharedBookings({
          organizationId: ctx.organizationId,
          from,
          to,
          money,
          now: ctx.now,
        });
    return {
      moneyVisible: money.amounts,
      bookings: bookings.filter(
        (booking) => money.paidState && (booking.unpaidCount ?? 0) > 0,
      ),
      balancesOwed: !money.amounts
        ? undefined
        : usesDemoData()
          ? demoBalancesOwed(ctx.now).filter((row) => row.status !== "waived")
          : await listBalancesOwed({ organizationId: ctx.organizationId }),
    };
  });

export const sharedBookingsOperatorRouter = router({
  whoStillOwes: whoStillOwesProcedure,
  /** One booking's split state; money only for roles that may see it. */
  booking: schedule
    .input(bookingInputSchema)
    .output(sharedBookingStatusSchema)
    .query(({ ctx, input }) =>
      usesDemoData()
        ? demoOperatorSharedBooking(
            input.bookingId,
            ctx.now,
            sharedBookingVisibility(ctx.actor!),
          )
        : guarded(() =>
            loadOperatorSharedBooking({
              organizationId: ctx.organizationId,
              bookingId: input.bookingId,
              money: sharedBookingVisibility(ctx.actor!),
              now: ctx.now,
            }),
          ),
    ),
  /** Shared bookings in a window (a schedule day; "who still owes tonight?"). */
  list: schedule
    .input(operatorSharedListInputSchema)
    .output(sharedBookingStatusListSchema)
    .query(({ ctx, input }) =>
      usesDemoData()
        ? demoOperatorSharedBookings(
            ctx.now,
            sharedBookingVisibility(ctx.actor!),
          )
        : listOperatorSharedBookings({
            organizationId: ctx.organizationId,
            from: new Date(input.from),
            to: new Date(input.to),
            money: sharedBookingVisibility(ctx.actor!),
            now: ctx.now,
          }),
    ),
  settings: schedule
    .output(sharedBookingSettingsOutputSchema)
    .query(({ ctx }) =>
      usesDemoData()
        ? demoSharedBookingSettings()
        : settingsOutput(ctx.organizationId),
    ),
  setSettings: moneyWrite
    .input(setSharedBookingSettingsInputSchema)
    .output(sharedBookingSettingsOutputSchema)
    .mutation(({ ctx, input }) =>
      usesDemoData()
        ? demoSetSharedBookingSettings(settingsOf(input))
        : idempotent({
            ctx,
            procedure: "setSettings",
            key: input.idempotencyKey,
            request: input,
            execute: async () => {
              const settings = settingsOf(input);
              await saveSharedBookingSettings({
                organizationId: ctx.organizationId,
                actorPersonId: ctx.actor!.personId,
                settings,
                traceId: ctx.requestId,
                now: ctx.now,
              });
              return settingsOutput(ctx.organizationId);
            },
          }),
    ),
  balancesOwed: moneyRead
    .input(balancesInputSchema)
    .output(balanceOwedListSchema)
    .query(({ ctx, input }) =>
      usesDemoData()
        ? demoBalancesOwed(ctx.now).filter(
            (row) => input?.includeResolved || row.status !== "waived",
          )
        : listBalancesOwed({
            organizationId: ctx.organizationId,
            includeResolved: input?.includeResolved,
          }),
    ),
  waiveBalance: moneyWrite
    .input(waiveBalanceInputSchema)
    .output(
      z.object({
        status: z.literal("waived"),
        amountMinor: z.number().int(),
        currency: z.string(),
      }),
    )
    .mutation(({ ctx, input }) =>
      usesDemoData()
        ? demoWaiveBalance(input.bookingId)
        : idempotent({
            ctx,
            procedure: "waiveBalance",
            key: input.idempotencyKey,
            request: input,
            execute: () =>
              waiveSharedBookingBalance({
                organizationId: ctx.organizationId,
                actorPersonId: ctx.actor!.personId,
                bookingId: input.bookingId,
                reason: input.reason,
                traceId: ctx.requestId,
                ipAddress: ctx.ipAddress,
                now: ctx.now,
              }),
          }),
    ),
  /**
   * The amount of the one share being recorded at the desk, for the person
   * collecting it (`payments:collect`): that single figure and nothing else
   * of the booking's or the club's money.
   */
  deskShareQuote: collect
    .input(deskShareQuoteInputSchema)
    .output(deskShareQuoteSchema)
    .query(({ ctx, input }) =>
      usesDemoData()
        ? {
            participantId: input.participantId,
            displayName: "Jonah Kim",
            amountMinor: 2000,
            currency: "USD",
            payable: true,
          }
        : guarded(() =>
            deskShareQuote({
              organizationId: ctx.organizationId,
              bookingId: input.bookingId,
              participantId: input.participantId,
              now: ctx.now,
            }),
          ),
    ),
  recordDeskShare: collect
    .input(deskShareInputSchema)
    .output(
      z.object({
        orderId: z.string().uuid(),
        amountMinor: z.number().int(),
        currency: z.string(),
      }),
    )
    .mutation(({ ctx, input }) =>
      usesDemoData()
        ? { orderId: input.participantId, amountMinor: 2000, currency: "USD" }
        : idempotent({
            ctx,
            procedure: "recordDeskShare",
            key: input.idempotencyKey,
            request: input,
            execute: () =>
              recordDeskSharePayment({
                organizationId: ctx.organizationId,
                actorPersonId: ctx.actor!.personId,
                bookingId: input.bookingId,
                participantId: input.participantId,
                method: input.method,
                note: input.note,
                idempotencyKey: input.idempotencyKey,
                traceId: ctx.requestId,
                ipAddress: ctx.ipAddress,
                now: ctx.now,
              }),
          }),
    ),
});
