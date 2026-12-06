/**
 * Shared bookings: every reminder and notice, in the app and by push.
 *
 * - Rows are queued with a dedupe key, so queueing twice is a no-op.
 * - A row is shown in the app and pushed once its `scheduled_for` has come.
 *   Delivery claims due rows by status (scheduled → sending) in one
 *   statement, so overlapping passes push once. A row left in `sending` by
 *   a crash is released after 15 minutes and tried again.
 * - A share reminder is checked again at send time: a player who has paid,
 *   or a booking that was cancelled, gets nothing more.
 * - Without push credentials rows are recorded `not-configured` and the
 *   in-app notice stands. Logs carry counts and kinds only.
 * - E-mail goes with the final reminder and the owner's money notices only
 *   (transactional). No text messages are sent from here; the invitation
 *   text of the booking flow is unchanged.
 */
import {
  courtBookingParticipants,
  courtBookings,
  getDatabase,
  messagingPushDevices,
  people,
  sharedBookingNotices,
  venues,
} from "@duna/db";
import { formatMoneyMinor, formatVenueClock } from "@duna/core";
import { log, report } from "@duna/observability";
import { and, desc, eq, inArray, isNull, lt, lte, ne, sql } from "drizzle-orm";
import { isDemoOrganization } from "../../demo-workspaces";
import {
  sendExpoPushMessages,
  type ExpoPushMessage,
} from "../../messaging-notifications";
import { providerStatus } from "../../provider-readiness";
import { canonicalPublicWebUrl } from "../../public-web-url";
import { sendTransactionalEmail } from "../../resend";

export type SharedNoticeKind =
  (typeof import("@duna/db").sharedBookingNoticeKinds)[number];

type NoticeData = Record<string, string | number | boolean | null>;

export interface QueuedNotice {
  readonly organizationId?: string | null;
  readonly bookingId?: string | null;
  readonly pickupSessionId?: string | null;
  /** Null: an invited player without an account, reached by e-mail. */
  readonly recipientPersonId: string | null;
  readonly participantId?: string | null;
  readonly joinRequestId?: string | null;
  readonly kind: SharedNoticeKind;
  readonly dedupeKey: string;
  readonly data: NoticeData;
  readonly scheduledFor: Date;
}

type Queryable = Pick<ReturnType<typeof getDatabase>, "insert">;

/** Inserts notices; a repeat of a dedupe key is ignored. Returns how many are new. */
export async function queueSharedNotices(
  notices: readonly QueuedNotice[],
  now: Date,
  database: Queryable = getDatabase(),
): Promise<number> {
  if (notices.length === 0) return 0;
  const inserted = await database
    .insert(sharedBookingNotices)
    .values(
      notices.map((notice) => ({
        organizationId: notice.organizationId ?? null,
        bookingId: notice.bookingId ?? null,
        pickupSessionId: notice.pickupSessionId ?? null,
        recipientPersonId: notice.recipientPersonId,
        participantId: notice.participantId ?? null,
        joinRequestId: notice.joinRequestId ?? null,
        kind: notice.kind,
        dedupeKey: notice.dedupeKey.slice(0, 200),
        data: notice.data,
        scheduledFor: notice.scheduledFor,
        pushStatus: "scheduled",
        createdAt: now,
        updatedAt: now,
      })),
    )
    .onConflictDoNothing({ target: sharedBookingNotices.dedupeKey })
    .returning({ id: sharedBookingNotices.id });
  return inserted.length;
}

const text = (value: unknown, fallback = "") =>
  typeof value === "string" && value ? value : fallback;
const money = (data: NoticeData, key = "amountMinor") =>
  formatMoneyMinor(Number(data[key] ?? 0), text(data.currency, "USD"));
const clock = (data: NoticeData, key: string) =>
  typeof data[key] === "string"
    ? formatVenueClock(new Date(String(data[key])), text(data.timeZone, "UTC"))
    : "";
const players = (count: number) =>
  `${count} more ${count === 1 ? "player" : "players"}`;

/** The words of a notice. Plain, and the same in the app and on a lock screen. */
export function sharedNoticeCopy(input: {
  readonly kind: SharedNoticeKind;
  readonly data: NoticeData;
}): { readonly title: string; readonly body: string } {
  const { data } = input;
  const owner = text(data.ownerName, "The booking owner");
  const where = text(data.where, "your court booking");
  const deadline = clock(data, "deadlineAt");
  const share = money(data, "shareMinor");
  const unpaid = `${owner} will be charged your share if it is still unpaid at ${deadline}.`;
  switch (input.kind) {
    case "share-invited":
      return {
        title: `${owner} invited you: your share is ${share}`,
        body: `${where}. Pay by ${deadline} on ${text(data.deadlineDay, "the day")}. ${unpaid}`,
      };
    case "share-day-of":
      return {
        title: `Your share of ${share} is still unpaid`,
        body: `${where}. ${unpaid}`,
      };
    case "share-before-start":
      return {
        title: `You play soon: ${share} still to pay`,
        body: `${where}. ${unpaid}`,
      };
    case "share-ended":
      return {
        title: `Good game. Your share of ${share} is due by ${deadline}`,
        body: unpaid,
      };
    case "share-final":
      return {
        title: `30 minutes left to pay your ${share}`,
        body: `At ${deadline}, ${owner} is charged your share of ${where}.`,
      };
    case "share-nudge":
      return {
        title: `${owner} asked you to pay your share`,
        body: `${share} for ${where}. ${unpaid}`,
      };
    case "share-covered":
      return {
        title: `${owner} covered your share`,
        body: `Your ${share} for ${where} was not paid in time, so ${owner} was charged. You can still pay it until ${text(data.lateUntilDay, "next week")}; ${owner} is refunded when you do.`,
      };
    case "owner-summary": {
      const count = Number(data.unpaidCount ?? 0);
      return {
        title: `${count} ${count === 1 ? "share" : "shares"} unpaid: you will be charged ${money(data)} at ${deadline}`,
        body: `Unless they pay first. Nudge ${count === 1 ? "them" : "the players who have not paid"} from the booking.`,
      };
    }
    case "owner-charged":
      return {
        title: `You were charged ${money(data)} for unpaid shares`,
        body: `${where}. Not paid by: ${text(data.names, "your invited players")}. If they pay late, you are refunded automatically.`,
      };
    case "owner-action-required":
      return {
        title: `We could not charge ${money(data)} for unpaid shares`,
        body: `${where}. Pay now to keep booking at this club. After ${text(data.graceEndsDay, "the grace period")} it becomes a balance owed to the club.`,
      };
    case "owner-owed":
      return {
        title: `You owe ${money(data)} to ${text(data.clubName, "the club")}`,
        body: `Unpaid shares of ${where}. New bookings at this club are paused until it is paid.`,
      };
    case "owner-refunded":
      return {
        title: `${text(data.payerName, "A player")} paid late: ${money(data)} is on its way back to you`,
        body: `${where}. Refunds usually show within 5 to 10 days.`,
      };
    case "owner-waived":
      return {
        title: `${text(data.clubName, "The club")} waived ${money(data)}`,
        body: `You owe nothing more for ${where}, and you can book again.`,
      };
    case "join-requested":
      return {
        title: `${text(data.requesterName, "A player")} asked to join your match`,
        body: `Sand Rating ${text(data.rating)} is outside the match's ${text(data.range)} range. The owner, or two players, can approve.`,
      };
    case "join-approved":
      return {
        title: "You are in. Welcome to the match",
        body: `${text(data.matchTitle, "Your match")}: confirm your place${data.shareMinor ? ` and pay ${share}` : ""} to lock it.`,
      };
    case "join-declined":
      return {
        title: "Not this match, this time",
        body: `${text(data.matchTitle, "The match")} is keeping to its Sand Rating range. There are other games near your level.`,
      };
    case "join-expired":
      return {
        title: "Your request to join was not answered in time",
        body: `${text(data.matchTitle, "The match")} has started or filled. There are other games near your level.`,
      };
    case "court-held":
      return {
        title: `Court held until ${clock(data, "holdUntil")}`,
        body: `${text(data.matchTitle, "Your match")}: ${players(Number(data.playersNeeded ?? 0))} to lock it.`,
      };
    case "court-released":
      return {
        title: "Your match's court was released",
        body: `${text(data.matchTitle, "Your match")} is still listed. ${players(Number(data.playersToHold ?? 0))} to take a court again, if one is free.`,
      };
    case "court-at-risk":
      return {
        title: `Your match is cancelled at ${clock(data, "cancelAt")} unless it fills`,
        body: `${text(data.matchTitle, "Your match")} needs ${players(Number(data.playersNeeded ?? 0))}. Invite someone to keep it. Everyone is refunded in full if it is cancelled.`,
      };
    case "court-locked":
      return {
        title: "Match full: your court is locked and confirmed",
        body: text(data.matchTitle, "Your match"),
      };
    case "match-cancelled":
      return {
        title: "Your match was cancelled and refunded",
        body:
          data.reason === "no-court"
            ? `${text(data.matchTitle, "The match")}: every court for that time was taken. Everyone is refunded in full.`
            : `${text(data.matchTitle, "The match")} did not fill in time. Everyone is refunded in full.`,
      };
  }
}

const EMAILED: ReadonlySet<string> = new Set([
  "share-final",
  "owner-charged",
  "owner-action-required",
  "owner-owed",
]);
const SHARE_REMINDERS: ReadonlySet<string> = new Set([
  "share-day-of",
  "share-before-start",
  "share-ended",
  "share-final",
  "share-nudge",
]);

function deepLink(row: typeof sharedBookingNotices.$inferSelect): string {
  // A join request opens in the match's conversation, where it is decided.
  if (
    row.kind === "join-requested" &&
    typeof row.data.conversationId === "string"
  ) {
    return `duna://messages/${row.data.conversationId}`;
  }
  if (row.pickupSessionId) return `duna://match/pickup-${row.pickupSessionId}`;
  if (row.bookingId) return `duna://booking/${row.bookingId}`;
  return "duna://play";
}

export interface NoticeDeliverySummary {
  readonly sent: number;
  readonly inApp: number;
  readonly skipped: number;
  readonly failed: number;
}

/** Pushes every notice whose time has come. Safe to run from overlapping jobs. */
export async function deliverDueSharedNotices(input: {
  readonly now: Date;
  readonly limit?: number;
}): Promise<NoticeDeliverySummary> {
  const database = getDatabase();
  // A pass that crashed mid-send leaves rows in `sending`: release them.
  await database
    .update(sharedBookingNotices)
    .set({ pushStatus: "scheduled", updatedAt: input.now })
    .where(
      and(
        eq(sharedBookingNotices.pushStatus, "sending"),
        lt(
          sharedBookingNotices.updatedAt,
          new Date(input.now.getTime() - 15 * 60_000),
        ),
      ),
    );
  const claimedRows = await database
    .update(sharedBookingNotices)
    .set({ pushStatus: "sending", updatedAt: input.now })
    .where(
      inArray(
        sharedBookingNotices.id,
        sql`(select ${sharedBookingNotices.id} from ${sharedBookingNotices}
              where ${sharedBookingNotices.pushStatus} = 'scheduled'
                and ${sharedBookingNotices.scheduledFor} <= ${input.now}
              order by ${sharedBookingNotices.scheduledFor}
              limit ${input.limit ?? 200}
              for update skip locked)`,
      ),
    )
    .returning();
  if (claimedRows.length === 0)
    return { sent: 0, inApp: 0, skipped: 0, failed: 0 };
  const settle = async (
    ids: readonly string[],
    pushStatus: string,
    sentAt?: Date,
  ) => {
    if (ids.length === 0) return;
    await database
      .update(sharedBookingNotices)
      .set({ pushStatus, sentAt: sentAt ?? null, updatedAt: input.now })
      .where(
        and(
          inArray(sharedBookingNotices.id, [...ids]),
          eq(sharedBookingNotices.pushStatus, "sending"),
        ),
      );
  };

  // A demo club never sends: its notices settle as skipped.
  const demoNotices = new Set(
    (
      await Promise.all(
        claimedRows.map(async (row) =>
          (await isDemoOrganization(row.organizationId)) ? row.id : undefined,
        ),
      )
    ).filter((id): id is string => Boolean(id)),
  );
  await settle([...demoNotices], "skipped");
  const claimed = claimedRows.filter((row) => !demoNotices.has(row.id));

  // Share reminders are dropped for a player who paid or a booking that ended.
  const reminderRows = claimed.filter(
    (row) => SHARE_REMINDERS.has(row.kind) && row.participantId,
  );
  const stillDue = new Set<string>();
  if (reminderRows.length > 0) {
    const due = await database
      .select({ id: courtBookingParticipants.id })
      .from(courtBookingParticipants)
      .innerJoin(
        courtBookings,
        eq(courtBookings.id, courtBookingParticipants.bookingId),
      )
      .where(
        and(
          inArray(
            courtBookingParticipants.id,
            reminderRows.map((row) => row.participantId!),
          ),
          ne(courtBookingParticipants.status, "paid"),
          ne(courtBookingParticipants.status, "declined"),
          eq(courtBookings.status, "confirmed"),
        ),
      );
    for (const row of due) stillDue.add(row.id);
  }
  const dropped = reminderRows
    .filter((row) => !stillDue.has(row.participantId!))
    .map((row) => row.id);
  await settle(dropped, "skipped");
  // Invited players without a Duna account: by e-mail to the address the
  // owner supplied, with the pay link (the existing invitation channel).
  const guests = claimed.filter(
    (row) => !row.recipientPersonId && !dropped.includes(row.id),
  );
  if (guests.length > 0) {
    const contacts = await database
      .select({
        id: courtBookingParticipants.id,
        email: courtBookingParticipants.invitedEmail,
        token: courtBookingParticipants.inviteToken,
      })
      .from(courtBookingParticipants)
      .where(
        inArray(
          courtBookingParticipants.id,
          guests.flatMap((row) =>
            row.participantId ? [row.participantId] : [],
          ),
        ),
      );
    const contactOf = new Map(contacts.map((row) => [row.id, row]));
    for (const row of guests) {
      const contact = row.participantId
        ? contactOf.get(row.participantId)
        : undefined;
      if (!contact?.email) {
        await settle([row.id], "skipped");
        continue;
      }
      const copy = sharedNoticeCopy({
        kind: row.kind as SharedNoticeKind,
        data: row.data,
      });
      try {
        await sendTransactionalEmail({
          to: contact.email,
          subject: copy.title,
          text: `${copy.body}\n\nPay your share here: ${canonicalPublicWebUrl(`/app/booking-invite/${contact.token}`)}`,
          idempotencyKey: `shared-notice:${row.id}`,
        });
        await settle([row.id], "sent", input.now);
      } catch {
        await settle([row.id], "failed");
        log.warn("shared-bookings.guest_notice_failed", { kind: row.kind });
      }
    }
  }
  const live = claimed.filter(
    (row) => row.recipientPersonId && !dropped.includes(row.id),
  );
  if (live.length === 0) {
    return { sent: 0, inApp: 0, skipped: dropped.length, failed: 0 };
  }

  const recipients = [...new Set(live.map((row) => row.recipientPersonId!))];
  const [devices, contacts] = await Promise.all([
    database
      .select({
        personId: messagingPushDevices.personId,
        token: messagingPushDevices.expoPushToken,
      })
      .from(messagingPushDevices)
      .where(
        and(
          inArray(messagingPushDevices.personId, recipients),
          eq(messagingPushDevices.app, "player"),
          eq(messagingPushDevices.enabled, true),
          isNull(messagingPushDevices.disabledAt),
        ),
      ),
    database
      .select({ id: people.id, email: people.email })
      .from(people)
      .where(inArray(people.id, recipients)),
  ]);
  const emailOf = new Map(contacts.map((row) => [row.id, row.email]));
  for (const row of live.filter((candidate) => EMAILED.has(candidate.kind))) {
    const email = emailOf.get(row.recipientPersonId!);
    if (!email) continue;
    const copy = sharedNoticeCopy({
      kind: row.kind as SharedNoticeKind,
      data: row.data,
    });
    try {
      await sendTransactionalEmail({
        to: email,
        subject: copy.title,
        text: `${copy.body}\n\nOpen Duna to see the booking and pay: https://duna.coach/app/play`,
        idempotencyKey: `shared-notice:${row.id}`,
      });
    } catch {
      log.warn("shared-bookings.notice_email_failed", { kind: row.kind });
    }
  }
  if (providerStatus("push") === "not-configured") {
    await settle(
      live.map((row) => row.id),
      "not-configured",
    );
    return {
      sent: 0,
      inApp: live.length,
      skipped: dropped.length,
      failed: 0,
    };
  }
  const tokensOf = new Map<string, string[]>();
  for (const device of devices) {
    tokensOf.set(device.personId, [
      ...(tokensOf.get(device.personId) ?? []),
      device.token,
    ]);
  }
  const outgoing: { rowId: string; message: ExpoPushMessage }[] = [];
  const noDevice: string[] = [];
  for (const row of live) {
    const tokens = tokensOf.get(row.recipientPersonId!) ?? [];
    if (tokens.length === 0) {
      noDevice.push(row.id);
      continue;
    }
    const copy = sharedNoticeCopy({
      kind: row.kind as SharedNoticeKind,
      data: row.data,
    });
    for (const token of tokens) {
      outgoing.push({
        rowId: row.id,
        message: {
          to: token,
          title: copy.title,
          body: copy.body,
          channelId: "default",
          collapseId: `shared-booking-${row.id}`,
          data: {
            type: "duna.shared-booking",
            kind: row.kind,
            noticeId: row.id,
            ...(row.bookingId ? { bookingId: row.bookingId } : {}),
            ...(row.pickupSessionId
              ? { pickupSessionId: row.pickupSessionId }
              : {}),
            ...(row.joinRequestId ? { joinRequestId: row.joinRequestId } : {}),
            deepLink: deepLink(row),
          },
        },
      });
    }
  }
  await settle(noDevice, "no-device");
  if (outgoing.length === 0) {
    return {
      sent: 0,
      inApp: noDevice.length,
      skipped: dropped.length,
      failed: 0,
    };
  }
  let outcomes: Awaited<ReturnType<typeof sendExpoPushMessages>>;
  try {
    outcomes = await sendExpoPushMessages(
      "player",
      outgoing.map((item) => item.message),
    );
  } catch (error) {
    report(error, { event: "shared-bookings.notices.failed" });
    const failed = [...new Set(outgoing.map((item) => item.rowId))];
    await settle(failed, "failed");
    return {
      sent: 0,
      inApp: noDevice.length,
      skipped: dropped.length,
      failed: failed.length,
    };
  }
  const ok = new Set<string>();
  const all = new Set<string>();
  outgoing.forEach((item, index) => {
    all.add(item.rowId);
    if (outcomes[index]?.ok) ok.add(item.rowId);
  });
  const failed = [...all].filter((id) => !ok.has(id));
  await settle([...ok], "sent", input.now);
  await settle(failed, "failed");
  log.info("shared-bookings.notices.delivered", {
    sent: ok.size,
    noDevice: noDevice.length,
    skipped: dropped.length,
    failed: failed.length,
  });
  return {
    sent: ok.size,
    inApp: noDevice.length,
    skipped: dropped.length,
    failed: failed.length,
  };
}

/** A person's notices of this domain, newest first, with their words. */
export async function listMySharedNotices(input: {
  readonly personId: string;
  readonly now: Date;
  readonly limit?: number;
}) {
  const rows = await getDatabase()
    .select()
    .from(sharedBookingNotices)
    .where(
      and(
        eq(sharedBookingNotices.recipientPersonId, input.personId),
        lte(sharedBookingNotices.scheduledFor, input.now),
        ne(sharedBookingNotices.pushStatus, "skipped"),
      ),
    )
    .orderBy(desc(sharedBookingNotices.scheduledFor))
    .limit(input.limit ?? 40);
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind as SharedNoticeKind,
    ...sharedNoticeCopy({ kind: row.kind as SharedNoticeKind, data: row.data }),
    at: row.scheduledFor.toISOString(),
    read: Boolean(row.readAt),
    bookingId: row.bookingId ?? undefined,
    pickupSessionId: row.pickupSessionId ?? undefined,
    joinRequestId: row.joinRequestId ?? undefined,
    conversationId:
      typeof row.data.conversationId === "string"
        ? row.data.conversationId
        : undefined,
    deepLink: deepLink(row),
  }));
}

export async function markSharedNoticesRead(input: {
  readonly personId: string;
  readonly noticeIds: readonly string[];
  readonly now: Date;
}): Promise<void> {
  if (input.noticeIds.length === 0) return;
  await getDatabase()
    .update(sharedBookingNotices)
    .set({ readAt: input.now, updatedAt: input.now })
    .where(
      and(
        eq(sharedBookingNotices.recipientPersonId, input.personId),
        inArray(sharedBookingNotices.id, [...input.noticeIds]),
        isNull(sharedBookingNotices.readAt),
      ),
    );
}

/** The place and time words every notice of a booking carries. */
export async function bookingNoticeContext(bookingId: string) {
  const [row] = await getDatabase()
    .select({
      bookingId: courtBookings.id,
      organizationId: courtBookings.organizationId,
      startsAt: courtBookings.startsAt,
      endsAt: courtBookings.endsAt,
      currency: courtBookings.currency,
      venueName: venues.name,
      timeZone: venues.timezone,
      ownerPersonId: courtBookings.personId,
      ownerName: people.displayName,
    })
    .from(courtBookings)
    .innerJoin(venues, eq(venues.id, courtBookings.venueId))
    .innerJoin(people, eq(people.id, courtBookings.personId))
    .where(eq(courtBookings.id, bookingId));
  if (!row) return undefined;
  const day = new Intl.DateTimeFormat("en-US", {
    timeZone: row.timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  return {
    ...row,
    ownerFirstName: row.ownerName.trim().split(/\s+/)[0] ?? row.ownerName,
    where: `${row.venueName}, ${day.format(row.startsAt)} at ${formatVenueClock(row.startsAt, row.timeZone)}`,
    day: (instant: Date) => day.format(instant),
  };
}
