/**
 * Open matches: when the court is held, released, locked, and when the
 * match is cancelled (docs/product/shared-bookings.md, section C; the rule
 * itself is `decideOpenMatchCourt` in @duna/core).
 *
 * An open match's court state lives in `open_match_courts`. While the match
 * holds or has locked a court there is a `court_bookings` row for it: held
 * with `hold_expires_at` = the release time, or confirmed once full. The
 * database's own no-overlap constraint decides whether a court can be
 * taken, so two matches can never hold the same court.
 *
 * `evaluateOpenMatch` is idempotent: it reads the facts (players, time,
 * courts) and moves the state to where the rule says it should be. It runs
 * from the job every five minutes and after a place is paid. Each notice
 * has a dedupe key, so everyone in the match is told once per change.
 *
 * A private booking the owner opened to the public has `origin = private`:
 * its court is never freed and it is never cancelled here; the owner stays
 * responsible for unfilled spots under the shared payment rule.
 */
import {
  auditLog,
  courtBookings,
  courts,
  getDatabase,
  matchJoinRequests,
  openMatchCourts,
  orders,
  pickupParticipants,
  pickupSessions,
  sharedBookingTerms,
  venues,
} from "@duna/db";
import {
  decideOpenMatchCourt,
  openMatchCourtLine,
  requiredPlayersForFormat,
  type OpenMatchCourtDecision,
} from "@duna/core";
import { log, report } from "@duna/observability";
import { and, eq, gt, inArray, lte, ne, sql } from "drizzle-orm";
import { refundOrganizationOrder } from "../../catalog-service";
import type { ApiActor } from "../../context";
import { SharedBookingError } from "./errors";
import { expireJoinRequests } from "./join-requests";
import { queueSharedNotices, type QueuedNotice } from "./notices";
import { loadSharedBookingSettings } from "./terms";

type OpenMatch = typeof openMatchCourts.$inferSelect;
type Pickup = typeof pickupSessions.$inferSelect;

const AT_RISK_HOURS_BEFORE_CANCEL = 3;

const cancelReasonOf = (match: OpenMatch): "not-full" | "no-court" =>
  match.cancelReason === "no-court" ? "no-court" : "not-full";

async function playersOf(pickupSessionId: string) {
  const rows = await getDatabase()
    .select()
    .from(pickupParticipants)
    .where(eq(pickupParticipants.pickupSessionId, pickupSessionId));
  const confirmed = rows.filter(
    (row) => row.status === "confirmed" || row.status === "checked-in",
  );
  return { rows, confirmed };
}

/** Courts of the venue that nobody else holds or has booked for the time. */
async function freeCourtIds(input: {
  readonly venueId: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly now: Date;
  readonly preferredCourtId?: string | null;
}): Promise<readonly string[]> {
  const result = await getDatabase().execute(sql`
    select c.id
      from courts c
     where c.venue_id = ${input.venueId}::uuid
       and c.status = 'active'
       and not exists (
         select 1 from court_bookings b
          where b.court_id = c.id
            and (b.status = 'confirmed' or (b.status = 'held' and b.hold_expires_at > ${input.now}))
            and duna_court_booking_occupied_range(b.starts_at, b.ends_at, b.buffer_before_minutes, b.buffer_after_minutes)
                && duna_court_booking_occupied_range(${input.startsAt}::timestamptz, ${input.endsAt}::timestamptz, c.buffer_before_minutes, c.buffer_after_minutes))
     order by (c.id = ${input.preferredCourtId ?? null}::uuid) desc nulls last, c.name`);
  return (result.rows as { id: string }[]).map((row) => row.id);
}

/** Takes a court for the match if one is free. Returns the booking id. */
async function takeCourt(input: {
  readonly match: OpenMatch;
  readonly pickup: Pickup;
  readonly status: "held" | "confirmed";
  readonly holdUntil?: Date;
  readonly now: Date;
}): Promise<string | undefined> {
  const database = getDatabase();
  const candidates = await freeCourtIds({
    venueId: input.match.venueId,
    startsAt: input.pickup.startsAt,
    endsAt: input.pickup.endsAt,
    now: input.now,
    preferredCourtId: input.match.preferredCourtId,
  });
  for (const courtId of candidates) {
    const [court] = await database
      .select({
        before: courts.bufferBeforeMinutes,
        after: courts.bufferAfterMinutes,
      })
      .from(courts)
      .where(eq(courts.id, courtId));
    try {
      // A lapsed hold still occupies the constraint until it is ended.
      await database
        .update(courtBookings)
        .set({ status: "expired", updatedAt: input.now })
        .where(
          and(
            eq(courtBookings.courtId, courtId),
            eq(courtBookings.status, "held"),
            lte(courtBookings.holdExpiresAt, input.now),
            sql`${courtBookings.startsAt} < ${input.pickup.endsAt} and ${courtBookings.endsAt} > ${input.pickup.startsAt}`,
          ),
        );
      const [booking] = await database
        .insert(courtBookings)
        .values({
          organizationId: input.match.organizationId,
          venueId: input.match.venueId,
          courtId,
          personId: input.pickup.hostPersonId,
          startsAt: input.pickup.startsAt,
          endsAt: input.pickup.endsAt,
          bufferBeforeMinutes: court?.before ?? 0,
          bufferAfterMinutes: court?.after ?? 0,
          status: input.status,
          paymentMode: "full",
          totalAmountMinor: 0,
          fundedAmountMinor: 0,
          currency: input.pickup.currency,
          participantTarget: input.match.requiredPlayers,
          createMatch: true,
          holdExpiresAt: input.status === "held" ? input.holdUntil : null,
          idempotencyKey: `open-match:${input.pickup.id}:${crypto.randomUUID()}`,
          createdAt: input.now,
          updatedAt: input.now,
        })
        .returning({ id: courtBookings.id });
      if (booking) return booking.id;
    } catch (error) {
      // Someone took this court in the same moment: try the next one.
      if (!/court_bookings_no_overlap|23P01/.test(String(error))) throw error;
    }
  }
  return undefined;
}

function noticesFor(input: {
  readonly match: OpenMatch;
  readonly pickup: Pickup;
  readonly recipients: readonly string[];
  readonly kind: QueuedNotice["kind"];
  readonly key: string;
  readonly data: QueuedNotice["data"];
  readonly now: Date;
}): QueuedNotice[] {
  return [...new Set(input.recipients)].map((personId) => ({
    organizationId: input.match.organizationId,
    pickupSessionId: input.pickup.id,
    recipientPersonId: personId,
    kind: input.kind,
    dedupeKey: `${input.key}:${personId}`,
    data: { matchTitle: input.pickup.title, ...input.data },
    scheduledFor: input.now,
  }));
}

function systemActor(personId: string, organizationId: string): ApiActor {
  return {
    personId,
    displayName: "Duna",
    roles: ["player"],
    organizationId,
    scopes: [],
    ageBand: "adult",
    isDemo: false,
  };
}

/** Cancels the match and refunds every paid place in full. */
async function cancelOpenMatch(input: {
  readonly match: OpenMatch;
  readonly pickup: Pickup;
  readonly reason: "not-full" | "no-court";
  readonly now: Date;
}): Promise<void> {
  const database = getDatabase();
  const [moved] = await database
    .update(pickupSessions)
    .set({ status: "cancelled", updatedAt: input.now })
    .where(
      and(
        eq(pickupSessions.id, input.pickup.id),
        eq(pickupSessions.status, "active"),
      ),
    )
    .returning({ id: pickupSessions.id });
  const { rows } = await playersOf(input.pickup.id);
  const words =
    input.reason === "no-court"
      ? "The open match was cancelled because every court for its time was taken."
      : "The open match was cancelled because it did not fill in time.";
  let refundFailures = 0;
  for (const participant of rows) {
    if (participant.orderId) {
      const order = await database.query.orders.findFirst({
        where: eq(orders.id, participant.orderId),
      });
      if (
        order &&
        (order.status === "paid" || order.status === "partially-refunded") &&
        order.totalMinor > 0
      ) {
        try {
          // The existing refund path; its request id makes a repeat a no-op.
          const refund = await refundOrganizationOrder({
            actor: systemActor(order.buyerPersonId, input.match.organizationId),
            orderId: order.id,
            amountMinor: order.totalMinor,
            disposition: "original-payment",
            reason: words,
            requestId: `open-match-cancel:${participant.id}`,
            now: input.now,
          });
          if (refund.status === "failed") refundFailures += 1;
        } catch (error) {
          refundFailures += 1;
          report(error, { event: "shared-bookings.open_match.refund_failed" });
        }
      }
    }
    await database
      .update(pickupParticipants)
      .set({ status: "cancelled", updatedAt: input.now })
      .where(
        and(
          eq(pickupParticipants.id, participant.id),
          ne(pickupParticipants.status, "cancelled"),
        ),
      );
  }
  if (input.match.courtBookingId) {
    await database
      .update(courtBookings)
      .set({ status: "cancelled", holdExpiresAt: null, updatedAt: input.now })
      .where(
        and(
          eq(courtBookings.id, input.match.courtBookingId),
          inArray(courtBookings.status, ["held", "confirmed"]),
        ),
      );
  }
  // A failed refund keeps the match "cancelling": the next run tries again.
  if (refundFailures === 0) {
    await database
      .update(openMatchCourts)
      .set({
        state: "cancelled",
        cancelReason: input.reason,
        holdUntil: null,
        evaluatedAt: input.now,
        updatedAt: input.now,
      })
      .where(eq(openMatchCourts.pickupSessionId, input.pickup.id));
  }
  await database
    .update(matchJoinRequests)
    .set({
      status: "cancelled",
      decidedBy: "system",
      decidedAt: input.now,
      updatedAt: input.now,
    })
    .where(
      and(
        eq(matchJoinRequests.pickupSessionId, input.pickup.id),
        eq(matchJoinRequests.status, "requested"),
      ),
    );
  if (moved) {
    await database.insert(auditLog).values({
      organizationId: input.match.organizationId,
      actorType: "system",
      action: "match.open_match_cancelled",
      entityType: "pickup-session",
      entityId: input.pickup.id,
      reason: `${words} Every paid place is refunded in full.`,
      traceId: `open-match-cancel:${input.pickup.id}`,
      createdAt: input.now,
    });
  }
  await queueSharedNotices(
    noticesFor({
      ...input,
      recipients: [
        input.pickup.hostPersonId,
        ...rows
          .filter(
            (row) => row.status !== "cancelled" && row.status !== "refunded",
          )
          .map((row) => row.personId),
      ],
      kind: "match-cancelled",
      key: `match-cancelled:${input.pickup.id}`,
      data: { reason: input.reason },
    }),
    input.now,
  );
  log.info("shared-bookings.open_match.cancelled", {
    pickupSessionId: input.pickup.id,
    reason: input.reason,
    refundFailures,
  });
}

/** Moves one open match's court to the state the rule says. Idempotent. */
export async function evaluateOpenMatch(input: {
  readonly pickupSessionId: string;
  readonly now: Date;
}): Promise<OpenMatchCourtDecision | undefined> {
  const database = getDatabase();
  const match = await database.query.openMatchCourts.findFirst({
    where: eq(openMatchCourts.pickupSessionId, input.pickupSessionId),
  });
  const pickup = await database.query.pickupSessions.findFirst({
    where: eq(pickupSessions.id, input.pickupSessionId),
  });
  if (!match || !pickup) return undefined;
  if (match.origin === "private" || match.state === "locked") {
    // Once locked (and always for a private booking) the court never frees.
    return { state: "locked", playersNeeded: 0 };
  }
  if (match.state === "cancelled") {
    return {
      state: "cancelled",
      cancelReason: cancelReasonOf(match),
      playersNeeded: 0,
    };
  }
  if (pickup.status !== "active") {
    if (pickup.status === "cancelled") {
      // Cancelled another way (or a refund failed last time): finish it.
      await cancelOpenMatch({
        match,
        pickup,
        reason: cancelReasonOf(match),
        now: input.now,
      });
    }
    return undefined;
  }
  if (pickup.startsAt <= input.now) return undefined;
  const [settings, players, booking] = await Promise.all([
    loadSharedBookingSettings(match.organizationId),
    playersOf(pickup.id),
    match.courtBookingId
      ? database.query.courtBookings.findFirst({
          where: eq(courtBookings.id, match.courtBookingId),
        })
      : Promise.resolve(undefined),
  ]);
  let holdsCourt = Boolean(
    booking &&
    (booking.status === "confirmed" ||
      (booking.status === "held" &&
        Boolean(booking.holdExpiresAt && booking.holdExpiresAt > input.now))),
  );
  const confirmed = players.confirmed.length;
  const decide = (courtAvailable: boolean, holds = holdsCourt) =>
    decideOpenMatchCourt({
      now: input.now,
      startsAt: pickup.startsAt,
      required: match.requiredPlayers,
      confirmed,
      holdsCourt: holds,
      everHeld: match.everHeld,
      courtAvailable,
      settings,
    });
  const courtAvailable =
    holdsCourt ||
    (
      await freeCourtIds({
        venueId: match.venueId,
        startsAt: pickup.startsAt,
        endsAt: pickup.endsAt,
        now: input.now,
        preferredCourtId: match.preferredCourtId,
      })
    ).length > 0;
  let decision = decide(courtAvailable);
  let courtBookingId = match.courtBookingId;
  if (
    (decision.state === "held" || decision.state === "locked") &&
    !holdsCourt
  ) {
    courtBookingId =
      (await takeCourt({
        match,
        pickup,
        status: decision.state === "locked" ? "confirmed" : "held",
        holdUntil: decision.holdUntil,
        now: input.now,
      })) ?? null;
    if (courtBookingId) holdsCourt = true;
    else decision = decide(false, false);
  }
  const recipients = [
    pickup.hostPersonId,
    ...players.confirmed.map((row) => row.personId),
  ];
  const notices: QueuedNotice[] = [];
  if (decision.state === "cancelled") {
    await cancelOpenMatch({
      match,
      pickup,
      reason: decision.cancelReason ?? "not-full",
      now: input.now,
    });
    return decision;
  }
  if (decision.state === "locked" || decision.state === "held") {
    await database
      .update(courtBookings)
      .set(
        decision.state === "locked"
          ? { status: "confirmed", holdExpiresAt: null, updatedAt: input.now }
          : {
              status: "held",
              holdExpiresAt: decision.holdUntil,
              updatedAt: input.now,
            },
      )
      .where(
        and(
          eq(courtBookings.id, courtBookingId!),
          inArray(courtBookings.status, ["held", "confirmed"]),
        ),
      );
    notices.push(
      ...(decision.state === "locked"
        ? noticesFor({
            match,
            pickup,
            recipients,
            kind: "court-locked",
            key: `court-locked:${pickup.id}`,
            data: {},
            now: input.now,
          })
        : noticesFor({
            match,
            pickup,
            recipients,
            kind: "court-held",
            key: `court-held:${pickup.id}:${decision.holdUntil!.toISOString()}`,
            data: {
              holdUntil: decision.holdUntil!.toISOString(),
              playersNeeded: decision.playersNeeded,
              timeZone: await venueTimeZone(match.venueId),
            },
            now: input.now,
          })),
    );
  } else if (booking && ["held", "confirmed"].includes(booking.status)) {
    // The hold has lapsed: the court goes back on the club's calendar.
    await database
      .update(courtBookings)
      .set({ status: "expired", updatedAt: input.now })
      .where(
        and(eq(courtBookings.id, booking.id), eq(courtBookings.status, "held")),
      );
    notices.push(
      ...noticesFor({
        match,
        pickup,
        recipients,
        kind: "court-released",
        key: `court-released:${pickup.id}:${booking.id}`,
        data: {
          playersToHold: decision.playersToHold ?? decision.playersNeeded,
        },
        now: input.now,
      }),
    );
  }
  if (
    decision.state !== "locked" &&
    decision.cancelAt &&
    input.now.getTime() >=
      decision.cancelAt.getTime() - AT_RISK_HOURS_BEFORE_CANCEL * 3_600_000
  ) {
    notices.push(
      ...noticesFor({
        match,
        pickup,
        recipients,
        kind: "court-at-risk",
        key: `court-at-risk:${pickup.id}`,
        data: {
          cancelAt: decision.cancelAt.toISOString(),
          playersNeeded: decision.playersNeeded,
          timeZone: await venueTimeZone(match.venueId),
        },
        now: input.now,
      }),
    );
  }
  const stillHolds = decision.state === "held" || decision.state === "locked";
  await database
    .update(openMatchCourts)
    .set({
      state: decision.state,
      courtBookingId: stillHolds ? courtBookingId : null,
      holdUntil: decision.state === "held" ? decision.holdUntil : null,
      everHeld: match.everHeld || stillHolds,
      evaluatedAt: input.now,
      updatedAt: input.now,
    })
    .where(
      and(
        eq(openMatchCourts.pickupSessionId, pickup.id),
        // Locked and cancelled are final.
        inArray(openMatchCourts.state, ["not-held", "held", "released"]),
      ),
    );
  if (decision.state !== match.state) {
    await database.insert(auditLog).values({
      organizationId: match.organizationId,
      actorType: "system",
      action: `match.court_${decision.state}`,
      entityType: "pickup-session",
      entityId: pickup.id,
      reason: `Open match court: ${match.state} to ${decision.state} with ${confirmed} of ${match.requiredPlayers} players.`,
      traceId: `open-match:${pickup.id}:${decision.state}:${input.now.toISOString()}`,
      createdAt: input.now,
    });
  }
  if (decision.state === "locked") {
    // A full match answers no more requests.
    await expireJoinRequests({
      now: input.now,
      pickupSessionId: pickup.id,
      force: true,
    });
  }
  await queueSharedNotices(notices, input.now);
  return decision;
}

async function venueTimeZone(venueId: string): Promise<string> {
  const [venue] = await getDatabase()
    .select({ timezone: venues.timezone })
    .from(venues)
    .where(eq(venues.id, venueId));
  return venue?.timezone ?? "UTC";
}

/** The job: every open match that has not started and is not final. */
export async function processOpenMatches(input: {
  readonly now: Date;
  readonly limit?: number;
}): Promise<{ readonly evaluated: number; readonly cancelled: number }> {
  const database = getDatabase();
  const due = await database
    .select({ id: openMatchCourts.pickupSessionId })
    .from(openMatchCourts)
    .innerJoin(
      pickupSessions,
      eq(pickupSessions.id, openMatchCourts.pickupSessionId),
    )
    .where(
      and(
        eq(openMatchCourts.origin, "open"),
        inArray(openMatchCourts.state, ["not-held", "held", "released"]),
        gt(pickupSessions.startsAt, input.now),
      ),
    )
    .limit(input.limit ?? 200);
  let cancelled = 0;
  for (const { id } of due) {
    try {
      const decision = await evaluateOpenMatch({
        pickupSessionId: id,
        now: input.now,
      });
      if (decision?.state === "cancelled") cancelled += 1;
    } catch (error) {
      report(error, { event: "shared-bookings.open_match.failed" });
    }
  }
  return { evaluated: due.length, cancelled };
}

/**
 * The host puts a club pickup under the open-match court rule: a court of
 * the venue is held for it when enough players have joined.
 */
export async function attachOpenMatchCourt(input: {
  readonly actor: ApiActor;
  readonly pickupSessionId: string;
  readonly preferredCourtId?: string;
  readonly traceId: string;
  readonly now: Date;
}): Promise<OpenMatchCourtDecision | undefined> {
  const database = getDatabase();
  const pickup = await database.query.pickupSessions.findFirst({
    where: eq(pickupSessions.id, input.pickupSessionId),
  });
  if (!pickup || pickup.hostPersonId !== input.actor.personId) {
    throw new SharedBookingError("NOT_FOUND", "Match was not found.");
  }
  if (!pickup.organizationId || !pickup.venueId) {
    throw new SharedBookingError(
      "NOT_AVAILABLE",
      "Only a match at a club's venue can hold one of its courts.",
    );
  }
  if (pickup.status !== "active" || pickup.startsAt <= input.now) {
    throw new SharedBookingError(
      "NOT_AVAILABLE",
      "This match has started or ended.",
    );
  }
  if (pickup.courtBookingId) {
    throw new SharedBookingError(
      "NOT_AVAILABLE",
      "This match already has its own court booking.",
    );
  }
  if (input.preferredCourtId) {
    const [court] = await database
      .select({ id: courts.id })
      .from(courts)
      .where(
        and(
          eq(courts.id, input.preferredCourtId),
          eq(courts.venueId, pickup.venueId),
          eq(courts.status, "active"),
        ),
      );
    if (!court) {
      throw new SharedBookingError(
        "NOT_FOUND",
        "That court is not at this venue.",
      );
    }
  }
  const [created] = await database
    .insert(openMatchCourts)
    .values({
      pickupSessionId: pickup.id,
      organizationId: pickup.organizationId,
      venueId: pickup.venueId,
      preferredCourtId: input.preferredCourtId ?? null,
      origin: "open",
      requiredPlayers: requiredPlayersForFormat(pickup.format, pickup.capacity),
      state: "not-held",
      createdAt: input.now,
      updatedAt: input.now,
    })
    .onConflictDoNothing()
    .returning({ id: openMatchCourts.pickupSessionId });
  if (created) {
    await database.insert(auditLog).values({
      organizationId: pickup.organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "match.open_match_started",
      entityType: "pickup-session",
      entityId: pickup.id,
      reason: "The host put this match under the open-match court rule.",
      traceId: input.traceId,
      createdAt: input.now,
    });
  }
  return evaluateOpenMatch({ pickupSessionId: pickup.id, now: input.now });
}

/**
 * The owner opens a private court booking's match to the public. Its court
 * is never freed; unfilled spots stay the owner's under shared payment.
 */
export async function openPrivateBookingToPublic(input: {
  readonly actor: ApiActor;
  readonly bookingId: string;
  readonly traceId: string;
  readonly now: Date;
}): Promise<{ readonly pickupSessionId: string; readonly slug: string }> {
  const database = getDatabase();
  const booking = await database.query.courtBookings.findFirst({
    where: eq(courtBookings.id, input.bookingId),
  });
  if (!booking || booking.personId !== input.actor.personId) {
    throw new SharedBookingError("NOT_FOUND", "Booking was not found.");
  }
  const pickup = await database.query.pickupSessions.findFirst({
    where: eq(pickupSessions.courtBookingId, booking.id),
  });
  if (booking.status !== "confirmed" || !pickup || pickup.status !== "active") {
    throw new SharedBookingError(
      "NOT_AVAILABLE",
      "Only a confirmed booking with a match can be opened to the public.",
    );
  }
  if (pickup.startsAt <= input.now) {
    throw new SharedBookingError(
      "NOT_AVAILABLE",
      "This match has already started.",
    );
  }
  await database.batch([
    database
      .update(pickupSessions)
      .set({ visibility: "public", updatedAt: input.now })
      .where(eq(pickupSessions.id, pickup.id)),
    database
      .insert(openMatchCourts)
      .values({
        pickupSessionId: pickup.id,
        organizationId: booking.organizationId,
        venueId: booking.venueId,
        preferredCourtId: booking.courtId,
        origin: "private",
        requiredPlayers: requiredPlayersForFormat(
          pickup.format,
          pickup.capacity,
        ),
        state: "locked",
        courtBookingId: booking.id,
        everHeld: true,
        evaluatedAt: input.now,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .onConflictDoNothing(),
    database
      .update(sharedBookingTerms)
      .set({ openedToPublicAt: input.now, updatedAt: input.now })
      .where(eq(sharedBookingTerms.bookingId, booking.id)),
    database.insert(auditLog).values({
      organizationId: booking.organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "match.private_booking_opened",
      entityType: "pickup-session",
      entityId: pickup.id,
      reason:
        "The owner opened a private booking's match to the public; its court is never freed and the owner stays responsible for unfilled spots.",
      traceId: input.traceId,
      createdAt: input.now,
    }),
  ]);
  return { pickupSessionId: pickup.id, slug: `pickup-${pickup.id}` };
}

/** The court's state for a match screen or card, with the one-line words. */
export async function openMatchCourtView(input: {
  readonly pickupSessionId: string;
  readonly now: Date;
}) {
  const database = getDatabase();
  const match = await database.query.openMatchCourts.findFirst({
    where: eq(openMatchCourts.pickupSessionId, input.pickupSessionId),
  });
  const pickup = match
    ? await database.query.pickupSessions.findFirst({
        where: eq(pickupSessions.id, input.pickupSessionId),
      })
    : undefined;
  if (!match || !pickup) return undefined;
  const [settings, players, timeZone, court] = await Promise.all([
    loadSharedBookingSettings(match.organizationId),
    playersOf(pickup.id),
    venueTimeZone(match.venueId),
    match.courtBookingId
      ? database
          .select({ name: courts.name })
          .from(courtBookings)
          .innerJoin(courts, eq(courts.id, courtBookings.courtId))
          .where(eq(courtBookings.id, match.courtBookingId))
          .then((rows) => rows[0])
      : Promise.resolve(undefined),
  ]);
  const holds = match.state === "held" || match.state === "locked";
  const decision: OpenMatchCourtDecision =
    match.state === "cancelled"
      ? {
          state: "cancelled",
          cancelReason: cancelReasonOf(match),
          playersNeeded: 0,
        }
      : match.state === "locked"
        ? {
            state: "locked",
            playersNeeded: Math.max(
              0,
              match.requiredPlayers - players.confirmed.length,
            ),
          }
        : decideOpenMatchCourt({
            now: input.now,
            startsAt: pickup.startsAt,
            required: match.requiredPlayers,
            confirmed: players.confirmed.length,
            holdsCourt: holds,
            everHeld: match.everHeld,
            // The job is the one that finds out a court is gone.
            courtAvailable: true,
            settings,
          });
  return {
    pickupSessionId: pickup.id,
    origin: match.origin as "open" | "private",
    state: decision.state,
    requiredPlayers: match.requiredPlayers,
    confirmedPlayers: players.confirmed.length,
    playersNeeded: decision.playersNeeded,
    playersToHold: decision.playersToHold,
    holdUntil: decision.holdUntil?.toISOString(),
    cancelAt: decision.cancelAt?.toISOString(),
    cancelReason: decision.cancelReason,
    courtName: holds ? court?.name : undefined,
    timeZone,
    line:
      match.origin === "private"
        ? "Court booked by the owner. It stays booked whether or not the match fills."
        : openMatchCourtLine({ decision, timeZone }),
  };
}

/**
 * A new open match at a club's bookable court (rule C's main case). The
 * match is public and listed at once; no court is held for one player.
 * Every player, the host included, pays a place when they join, through
 * the existing match checkout (native sheet or web). A place costs the
 * court's rate for the time divided by the players the format needs,
 * rounded up to the cent, so the places always cover the court.
 */
export async function createOpenMatch(input: {
  readonly actor: ApiActor;
  readonly courtId: string;
  readonly localStartsAt: string;
  readonly durationMinutes: number;
  readonly format: "2s" | "3s" | "4s" | "6s";
  readonly title?: string;
  readonly matchType?: "competitive" | "casual";
  readonly genderPreference?: "open" | "mens" | "womens" | "mixed";
  readonly ratingMinimum?: number;
  readonly ratingMaximum?: number;
  readonly note?: string;
  readonly traceId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<{
  readonly pickupSessionId: string;
  readonly slug: string;
  readonly placePriceMinor: number;
  readonly currency: string;
  readonly requiredPlayers: number;
}> {
  if (input.actor.ageBand !== "adult") {
    throw new SharedBookingError(
      "FORBIDDEN",
      "A verified adult must host a match at a club court.",
    );
  }
  if (
    (input.ratingMinimum === undefined) !==
      (input.ratingMaximum === undefined) ||
    (input.ratingMinimum !== undefined &&
      input.ratingMaximum !== undefined &&
      input.ratingMaximum < input.ratingMinimum)
  ) {
    throw new SharedBookingError(
      "INVALID",
      "Give both ends of the Sand Rating range, lowest first.",
    );
  }
  const { assertNoBalanceOwed: assertNoBalance } = await import("./terms");
  const {
    checkoutResource,
    loadCourtAvailability,
    priceCourtRate,
    venueWallTimeToUtc,
  } = await import("../../court-checkout");
  const resource = await checkoutResource(input.courtId);
  if (!resource.durationOptionsMinutes.includes(input.durationMinutes)) {
    throw new SharedBookingError(
      "INVALID",
      "Choose one of the rental lengths this venue offers.",
    );
  }
  await assertNoBalance({
    personId: input.actor.personId,
    organizationId: resource.organizationId,
  });
  const startsAt = venueWallTimeToUtc(input.localStartsAt, resource.timezone);
  const endsAt = new Date(startsAt.getTime() + input.durationMinutes * 60_000);
  const availability = await loadCourtAvailability({
    venueId: resource.venueId,
    date: input.localStartsAt.slice(0, 10),
    durationMinutes: input.durationMinutes,
    now: input.now,
  });
  if (
    !availability.slots.some(
      (slot) =>
        slot.courtId === input.courtId &&
        slot.localStartsAt === input.localStartsAt,
    )
  ) {
    throw new SharedBookingError(
      "NOT_AVAILABLE",
      "That court time is no longer free. Choose another time.",
    );
  }
  const rate = await priceCourtRate({
    courtId: resource.courtId,
    organizationId: resource.organizationId,
    subjectPersonId: input.actor.personId,
    localDate: input.localStartsAt.slice(0, 10),
    durationMinutes: input.durationMinutes,
  });
  const requiredPlayers = requiredPlayersForFormat(input.format);
  const placePriceMinor = Math.ceil(rate.amountMinor / requiredPlayers);
  const database = getDatabase();
  const pickupSessionId = crypto.randomUUID();
  const day = new Intl.DateTimeFormat("en-US", {
    timeZone: resource.timezone,
    weekday: "long",
  }).format(startsAt);
  await database.batch([
    database.insert(pickupSessions).values({
      id: pickupSessionId,
      hostPersonId: input.actor.personId,
      organizationId: resource.organizationId,
      venueId: resource.venueId,
      venueLabel: resource.venueName,
      title:
        input.title?.trim() ||
        `${day} ${input.format === "2s" ? "doubles" : input.format} at ${resource.venueName}`,
      matchType: input.matchType ?? "competitive",
      genderPreference: input.genderPreference ?? "open",
      format: input.format,
      note: input.note?.trim() || null,
      startsAt,
      endsAt,
      capacity: requiredPlayers,
      ratingMinimum: input.ratingMinimum ?? null,
      ratingMaximum: input.ratingMaximum ?? null,
      visibility: "public",
      status: "active",
      locationConfidence: "confirmed",
      costMinor: placePriceMinor,
      currency: rate.currency,
      createdAt: input.now,
      updatedAt: input.now,
    }),
    database.insert(openMatchCourts).values({
      pickupSessionId,
      organizationId: resource.organizationId,
      venueId: resource.venueId,
      preferredCourtId: resource.courtId,
      origin: "open",
      requiredPlayers,
      state: "not-held",
      evaluatedAt: input.now,
      createdAt: input.now,
      updatedAt: input.now,
    }),
    database.insert(auditLog).values({
      organizationId: resource.organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "match.open_match_created",
      entityType: "pickup-session",
      entityId: pickupSessionId,
      reason:
        "An open match was created at a club court; every player pays a place and the court is held by the open-match rule.",
      traceId: input.traceId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  return {
    pickupSessionId,
    slug: `pickup-${pickupSessionId}`,
    placePriceMinor,
    currency: rate.currency,
    requiredPlayers,
  };
}

/** What a place would cost, before the host commits to anything. */
export async function quoteOpenMatch(input: {
  readonly actor: ApiActor;
  readonly courtId: string;
  readonly localStartsAt: string;
  readonly durationMinutes: number;
  readonly format: "2s" | "3s" | "4s" | "6s";
}) {
  const { checkoutResource, priceCourtRate } =
    await import("../../court-checkout");
  const resource = await checkoutResource(input.courtId);
  const rate = await priceCourtRate({
    courtId: resource.courtId,
    organizationId: resource.organizationId,
    subjectPersonId: input.actor.personId,
    localDate: input.localStartsAt.slice(0, 10),
    durationMinutes: input.durationMinutes,
  });
  const requiredPlayers = requiredPlayersForFormat(input.format);
  const settings = await loadSharedBookingSettings(resource.organizationId);
  return {
    placePriceMinor: Math.ceil(rate.amountMinor / requiredPlayers),
    courtRateMinor: rate.amountMinor,
    currency: rate.currency as string,
    requiredPlayers,
    halfHoldHours: settings.halfHoldHours,
    lastSeatHoldHours: settings.lastSeatHoldHours,
    autoCancelHours: settings.autoCancelHours,
  };
}
