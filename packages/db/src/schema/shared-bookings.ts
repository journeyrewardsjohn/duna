/**
 * Schema: shared court bookings, join requests and open-match court holds
 * (owner: SPLIT; contract: docs/product/shared-bookings.md). Additive only.
 *
 * - `shared_booking_settings`: a club's switches and timers. No row means
 *   the defaults in `@duna/core` (`SHARED_BOOKING_DEFAULTS`).
 * - `shared_booking_terms`: one row per court booking made under the owner
 *   guarantee: the deadline, the consent words exactly as shown, and the
 *   most the owner can ever be charged. A split booking WITHOUT a row here
 *   was made before this rule and keeps the rule it was made under (it is
 *   never charged to its owner).
 * - `shared_booking_settlements`: what happened at the deadline, one row
 *   per booking: who was covered, the one automatic charge, a failed
 *   charge's grace period, a balance owed and a waiver.
 * - `shared_booking_notices`: every reminder and notice of this domain, in
 *   the app and by push. The dedupe key makes a repeat queue a no-op;
 *   delivery claims rows by status, so two passes send once.
 * - `match_join_requests` / `match_join_request_votes`: a request to join a
 *   match from outside its Duna Rating range, and who approved or declined.
 * - `open_match_courts`: the court state of an open match (not held, held
 *   until, released, locked, cancelled).
 *
 * Enumerations are varchar plus CHECK, as in the W3 files.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import {
  courtBookings,
  courts,
  orders,
  organizations,
  people,
  pickupSessions,
  venues,
} from "../schema";
import {
  at,
  createdAtColumn,
  currencyColumn,
  nullOrOneOf,
  oneOf,
  updatedAtColumn,
} from "./_columns";

export const sharedBookingSettings = pgTable(
  "shared_booking_settings",
  {
    organizationId: uuid("organization_id")
      .primaryKey()
      .references(() => organizations.id, { onDelete: "cascade" }),
    sharedPaymentEnabled: boolean("shared_payment_enabled")
      .notNull()
      .default(true),
    graceHours: integer("grace_hours").notNull().default(48),
    halfHoldHours: integer("half_hold_hours").notNull().default(12),
    lastSeatHoldHours: integer("last_seat_hold_hours").notNull().default(4),
    autoCancelHours: integer("auto_cancel_hours").notNull().default(1),
    updatedByPersonId: uuid("updated_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    check(
      "shared_booking_settings_ranges",
      sql`${table.graceHours} BETWEEN 1 AND 168 AND ${table.halfHoldHours} BETWEEN 2 AND 72 AND ${table.lastSeatHoldHours} BETWEEN 1 AND 48 AND ${table.autoCancelHours} BETWEEN 1 AND 24 AND ${table.halfHoldHours} >= ${table.lastSeatHoldHours} AND ${table.lastSeatHoldHours} >= ${table.autoCancelHours}`,
    ),
  ],
);

export const sharedBookingRules = ["owner-guarantee"] as const;

export const sharedBookingTerms = pgTable(
  "shared_booking_terms",
  {
    bookingId: uuid("booking_id")
      .primaryKey()
      .references(() => courtBookings.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    ownerPersonId: uuid("owner_person_id")
      .notNull()
      .references(() => people.id),
    rule: varchar("rule", { length: 24 }).notNull().default("owner-guarantee"),
    /** Two hours after the scheduled end. */
    shareDeadlineAt: at("share_deadline_at").notNull(),
    /** A covered player may still pay until then; the owner is refunded. */
    latePayUntil: at("late_pay_until").notNull(),
    /** The words the owner agreed to, exactly as shown. */
    consentText: text("consent_text").notNull(),
    consentTextHash: varchar("consent_text_hash", { length: 128 }).notNull(),
    /** The most that can ever be charged automatically (before sales tax). */
    capMinor: integer("cap_minor").notNull(),
    currency: currencyColumn(),
    acceptedAt: at("accepted_at").notNull(),
    acceptedByPersonId: uuid("accepted_by_person_id")
      .notNull()
      .references(() => people.id),
    ipAddress: varchar("ip_address", { length: 64 }),
    /** The club's grace period when the booking was made. */
    graceHours: integer("grace_hours").notNull().default(48),
    /** Set when the owner opened this private booking to the public. */
    openedToPublicAt: at("opened_to_public_at"),
    /** The owner's one nudge of unpaid players. */
    nudgedAt: at("nudged_at"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index("shared_booking_terms_deadline_idx").on(table.shareDeadlineAt),
    index("shared_booking_terms_owner_idx").on(
      table.ownerPersonId,
      table.organizationId,
    ),
    check(
      "shared_booking_terms_rule_valid",
      oneOf(table.rule, sharedBookingRules),
    ),
    check("shared_booking_terms_cap_valid", sql`${table.capMinor} >= 0`),
    check(
      "shared_booking_terms_window_valid",
      sql`${table.latePayUntil} >= ${table.shareDeadlineAt}`,
    ),
  ],
);

/**
 * - `charging`: the unpaid shares are fixed and the owner's charge is being
 *   attempted (a crash here is resumed by the next run).
 * - `charged`: the owner paid them (automatically or with the pay-now link).
 * - `nothing-due`: everyone had paid.
 * - `action-required`: every saved method failed or needs the owner; they
 *   have until `grace_ends_at`.
 * - `owed`: the grace period passed; a balance owed to the club that blocks
 *   the owner's new bookings there.
 * - `cleared`: the covered players paid it all themselves, late.
 * - `waived`: staff waived what was owed, with a reason.
 */
export const sharedBookingSettlementStatuses = [
  "charging",
  "charged",
  "nothing-due",
  "action-required",
  "owed",
  "cleared",
  "waived",
] as const;

export interface SharedBookingCoveredShare {
  readonly participantId: string;
  readonly shareMinor: number;
}

export const sharedBookingSettlements = pgTable(
  "shared_booking_settlements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bookingId: uuid("booking_id")
      .notNull()
      .references(() => courtBookings.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    ownerPersonId: uuid("owner_person_id")
      .notNull()
      .references(() => people.id),
    status: varchar("status", { length: 24 }).notNull(),
    /** The shares nobody had paid at the deadline. Never changes. */
    covered: jsonb("covered")
      .notNull()
      .$type<readonly SharedBookingCoveredShare[]>()
      .default([]),
    /** What is asked of the owner now (unpaid covered shares, ≤ cap). */
    amountMinor: integer("amount_minor").notNull(),
    /** What the owner's payment actually took for the shares (no tax). */
    chargedMinor: integer("charged_minor").notNull().default(0),
    capMinor: integer("cap_minor").notNull(),
    currency: currencyColumn(),
    orderId: uuid("order_id").references(() => orders.id),
    attemptCount: integer("attempt_count").notNull().default(0),
    /** The processor's decline code of the last failure; no card details. */
    lastFailureCode: varchar("last_failure_code", { length: 64 }),
    graceEndsAt: at("grace_ends_at"),
    owedAt: at("owed_at"),
    resolvedAt: at("resolved_at"),
    waivedByPersonId: uuid("waived_by_person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    waiveReason: text("waive_reason"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("shared_booking_settlement_booking_unique").on(table.bookingId),
    index("shared_booking_settlement_owner_idx").on(
      table.ownerPersonId,
      table.organizationId,
      table.status,
    ),
    index("shared_booking_settlement_open_idx").on(
      table.organizationId,
      table.status,
    ),
    check(
      "shared_booking_settlement_status_valid",
      oneOf(table.status, sharedBookingSettlementStatuses),
    ),
    // The stored guarantee: nothing is ever asked or taken beyond the cap.
    check(
      "shared_booking_settlement_within_cap",
      sql`${table.amountMinor} >= 0 AND ${table.amountMinor} <= ${table.capMinor} AND ${table.chargedMinor} >= 0 AND ${table.chargedMinor} <= ${table.capMinor}`,
    ),
    check(
      "shared_booking_settlement_waiver_valid",
      sql`${table.status} <> 'waived' OR (${table.waiveReason} IS NOT NULL AND length(btrim(${table.waiveReason})) >= 3)`,
    ),
  ],
);

export const sharedBookingNoticeKinds = [
  // To an unpaid player.
  "share-invited",
  "share-day-of",
  "share-before-start",
  "share-ended",
  "share-final",
  "share-nudge",
  "share-covered",
  // To the owner.
  "owner-summary",
  "owner-charged",
  "owner-action-required",
  "owner-owed",
  "owner-refunded",
  "owner-waived",
  // Join requests.
  "join-requested",
  "join-approved",
  "join-declined",
  "join-expired",
  // Open-match court changes, to everyone in the match.
  "court-held",
  "court-released",
  "court-at-risk",
  "court-locked",
  "match-cancelled",
] as const;

export const sharedBookingNoticePushStatuses = [
  "scheduled",
  "queued",
  "sending",
  "sent",
  "in-app",
  "not-configured",
  "no-device",
  "skipped",
  "failed",
] as const;

export const sharedBookingNotices = pgTable(
  "shared_booking_notices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    bookingId: uuid("booking_id").references(() => courtBookings.id, {
      onDelete: "cascade",
    }),
    pickupSessionId: uuid("pickup_session_id").references(
      () => pickupSessions.id,
      { onDelete: "cascade" },
    ),
    /**
     * Null for an invited player without a Duna account: the notice goes to
     * the e-mail the owner supplied for that participant.
     */
    recipientPersonId: uuid("recipient_person_id").references(() => people.id, {
      onDelete: "cascade",
    }),
    /** The court booking participant a share reminder is about. */
    participantId: uuid("participant_id"),
    joinRequestId: uuid("join_request_id"),
    kind: varchar("kind", { length: 32 }).notNull(),
    dedupeKey: varchar("dedupe_key", { length: 200 }).notNull(),
    /** Amounts, counts and times the words are built from. No card data. */
    data: jsonb("data")
      .notNull()
      .$type<Record<string, string | number | boolean | null>>()
      .default({}),
    /** Not shown or pushed before this time. */
    scheduledFor: at("scheduled_for").notNull(),
    pushStatus: varchar("push_status", { length: 16 })
      .notNull()
      .default("scheduled"),
    sentAt: at("sent_at"),
    readAt: at("read_at"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("shared_booking_notice_dedupe_unique").on(table.dedupeKey),
    index("shared_booking_notice_recipient_idx").on(
      table.recipientPersonId,
      table.scheduledFor,
    ),
    index("shared_booking_notice_due_idx").on(
      table.pushStatus,
      table.scheduledFor,
    ),
    index("shared_booking_notice_booking_idx").on(table.bookingId),
    check(
      "shared_booking_notice_kind_valid",
      oneOf(table.kind, sharedBookingNoticeKinds),
    ),
    check(
      "shared_booking_notice_push_status_valid",
      oneOf(table.pushStatus, sharedBookingNoticePushStatuses),
    ),
  ],
);

export const matchJoinRequestStatuses = [
  "requested",
  "approved",
  "declined",
  "expired",
  "cancelled",
] as const;

export const matchJoinRequests = pgTable(
  "match_join_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pickupSessionId: uuid("pickup_session_id")
      .notNull()
      .references(() => pickupSessions.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    /** Who asked (the person, or a junior's verified guardian). */
    requestedByPersonId: uuid("requested_by_person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 16 }).notNull().default("requested"),
    note: varchar("note", { length: 140 }),
    /** The requester's Duna Rating and the match's range when they asked. */
    ratingAtRequest: doublePrecision("rating_at_request").notNull(),
    ratingMinimum: doublePrecision("rating_minimum"),
    ratingMaximum: doublePrecision("rating_maximum"),
    decidedBy: varchar("decided_by", { length: 16 }),
    decidedAt: at("decided_at"),
    /** The match's start: a request nobody decided expires then. */
    expiresAt: at("expires_at").notNull(),
    /** The match's conversation and the message there that carries this request. */
    conversationId: uuid("conversation_id"),
    messageId: uuid("message_id"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    // One request per person per match, for ever: a declined person cannot
    // ask again.
    uniqueIndex("match_join_request_person_unique").on(
      table.pickupSessionId,
      table.personId,
    ),
    index("match_join_request_open_idx").on(table.status, table.expiresAt),
    check(
      "match_join_request_status_valid",
      oneOf(table.status, matchJoinRequestStatuses),
    ),
    check(
      "match_join_request_decided_by_valid",
      nullOrOneOf(table.decidedBy, ["owner", "players", "system"]),
    ),
  ],
);

export const matchJoinRequestVotes = pgTable(
  "match_join_request_votes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requestId: uuid("request_id")
      .notNull()
      .references(() => matchJoinRequests.id, { onDelete: "cascade" }),
    voterPersonId: uuid("voter_person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    vote: varchar("vote", { length: 8 }).notNull(),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex("match_join_request_vote_unique").on(
      table.requestId,
      table.voterPersonId,
    ),
    check(
      "match_join_request_vote_valid",
      oneOf(table.vote, ["approve", "decline"]),
    ),
  ],
);

export const openMatchCourtStates = [
  "not-held",
  "held",
  "released",
  "locked",
  "cancelled",
] as const;

export const openMatchCourts = pgTable(
  "open_match_courts",
  {
    pickupSessionId: uuid("pickup_session_id")
      .primaryKey()
      .references(() => pickupSessions.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    venueId: uuid("venue_id")
      .notNull()
      .references(() => venues.id),
    /** The court the match would like; any free court of the venue will do. */
    preferredCourtId: uuid("preferred_court_id").references(() => courts.id, {
      onDelete: "set null",
    }),
    /** `open`: made as an open match. `private`: a private booking opened to the public; its court is never freed. */
    origin: varchar("origin", { length: 12 }).notNull().default("open"),
    /** Players the format needs. */
    requiredPlayers: integer("required_players").notNull(),
    state: varchar("state", { length: 12 }).notNull().default("not-held"),
    /** The booking that holds or locks the court, while there is one. */
    courtBookingId: uuid("court_booking_id").references(
      () => courtBookings.id,
      {
        onDelete: "set null",
      },
    ),
    holdUntil: at("hold_until"),
    everHeld: boolean("ever_held").notNull().default(false),
    cancelReason: varchar("cancel_reason", { length: 12 }),
    /** The last "at risk" warning sent, so it is sent once per state. */
    riskNoticeKey: varchar("risk_notice_key", { length: 64 }),
    evaluatedAt: at("evaluated_at"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index("open_match_court_state_idx").on(table.state),
    check(
      "open_match_court_state_valid",
      oneOf(table.state, openMatchCourtStates),
    ),
    check(
      "open_match_court_origin_valid",
      oneOf(table.origin, ["open", "private"]),
    ),
    check(
      "open_match_court_required_valid",
      sql`${table.requiredPlayers} >= 2`,
    ),
    check(
      "open_match_court_cancel_reason_valid",
      nullOrOneOf(table.cancelReason, ["not-full", "no-court"]),
    ),
    check(
      "open_match_court_held_has_booking",
      sql`${table.state} NOT IN ('held', 'locked') OR ${table.courtBookingId} IS NOT NULL`,
    ),
  ],
);
