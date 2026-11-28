import { z } from "zod";
import { currencySchema } from "../contracts";

/**
 * Reports (H-REPORTS): the answers a club owner asks for, for one period.
 * Shapes for `operator.reports.*` (../routers/reports.ts).
 *
 * Money (PRIV-2, docs/product/money-visibility.md): `earnings` is the only
 * money in this answer. It is present only for `payments:read` /
 * `payments:write` actors and absent (never zero) for everyone else; the
 * decision is `redactMoney("reports", …)` on the server.
 *
 * People: the rows naming a person (`newPeople.rows`, `slipping.rows`) are
 * present only for actors who may read members; a coach's rows are the
 * people they coach. Counts are whole-club figures with no names.
 */

export const reportsPeriodKeySchema = z.enum([
  "this-week",
  "this-month",
  "last-month",
  "last-90-days",
]);
export type ReportsPeriodKey = z.infer<typeof reportsPeriodKeySchema>;

export const reportsKindSchema = z.enum([
  "activity",
  "filling",
  "new-people",
  "slipping",
  "earnings",
]);
export type ReportsKind = z.infer<typeof reportsKindSchema>;

export const reportsOverviewInputSchema = z.object({
  period: reportsPeriodKeySchema.default("this-month"),
});

export const reportsPeriodSchema = z.object({
  key: reportsPeriodKeySchema,
  /** "November 2026", "This week", "Last 90 days". */
  label: z.string(),
  startsAt: z.iso.datetime(),
  /** Exclusive. */
  endsAt: z.iso.datetime(),
  previousStartsAt: z.iso.datetime(),
  previousEndsAt: z.iso.datetime(),
  /** The period is still running: its figures are to date. */
  toDate: z.boolean(),
  timeZone: z.string(),
});

export const reportsWeekSchema = z.object({
  /** Midnight on the Monday that starts the week, in the club's time zone. */
  startsAt: z.iso.datetime(),
});

export const reportsSessionRowSchema = z.object({
  sessionId: z.string().uuid(),
  title: z.string(),
  startsAt: z.iso.datetime(),
  capacity: z.number().int().nonnegative(),
  booked: z.number().int().nonnegative(),
  /** Recorded attendance only; absent when no one recorded it. */
  attended: z.number().int().nonnegative().optional(),
  noShows: z.number().int().nonnegative().optional(),
});

export const reportsActivitySchema = z.object({
  /** Places booked in sessions that run in the period (cancelled excluded). */
  bookings: z.number().int().nonnegative(),
  previousBookings: z.number().int().nonnegative(),
  sessions: z.number().int().nonnegative(),
  /** Absent when no attendance was recorded in the period. */
  attendance: z
    .object({
      attended: z.number().int().nonnegative(),
      noShows: z.number().int().nonnegative(),
    })
    .optional(),
  weekly: z
    .array(
      reportsWeekSchema.extend({ bookings: z.number().int().nonnegative() }),
    )
    .readonly(),
  rows: z.array(reportsSessionRowSchema).readonly(),
  truncated: z.boolean(),
});

export const reportsFillingSchema = z.object({
  capacity: z.number().int().nonnegative(),
  booked: z.number().int().nonnegative(),
  /** Absent when no session with places ran in the period. */
  fillPercent: z.number().min(0).max(100).optional(),
  previousFillPercent: z.number().min(0).max(100).optional(),
  /** Fullest first. */
  rows: z.array(reportsSessionRowSchema).readonly(),
  truncated: z.boolean(),
});

export const reportsRowsScopeSchema = z.enum(["club", "coached"]);

export const reportsNewPersonRowSchema = z.object({
  personId: z.string().uuid(),
  displayName: z.string(),
  joinedAt: z.iso.datetime(),
  relationship: z.enum(["player", "member", "guardian"]),
  /** Their first session at the club, if they have played. */
  firstSessionAt: z.iso.datetime().optional(),
});

export const reportsNewPeopleSchema = z.object({
  count: z.number().int().nonnegative(),
  previousCount: z.number().int().nonnegative(),
  /** Absent for actors who may not read members. */
  rows: z.array(reportsNewPersonRowSchema).readonly().optional(),
  rowsScope: reportsRowsScopeSchema.optional(),
  truncated: z.boolean(),
});

export const reportsSlippingRowSchema = z.object({
  personId: z.string().uuid(),
  displayName: z.string(),
  lastPlayedAt: z.iso.datetime(),
  daysQuiet: z.number().int().nonnegative(),
  /** Sessions they played in the twelve weeks before they went quiet. */
  sessionsBefore: z.number().int().nonnegative(),
});

export const reportsSlippingSchema = z.object({
  count: z.number().int().nonnegative(),
  rows: z.array(reportsSlippingRowSchema).readonly().optional(),
  rowsScope: reportsRowsScopeSchema.optional(),
  truncated: z.boolean(),
});

export const reportsEarningSourceSchema = z.enum([
  "sessions",
  "courts",
  "memberships",
  "shop",
  "other",
]);
export type ReportsEarningSource = z.infer<typeof reportsEarningSourceSchema>;

export const reportsEarningsSchema = z.object({
  currency: currencySchema,
  /** What paid orders in the period came to, before refunds (Money has refunds). */
  collectedMinor: z.number().int().nonnegative(),
  previousCollectedMinor: z.number().int().nonnegative(),
  bySource: z
    .array(
      z.object({
        source: reportsEarningSourceSchema,
        amountMinor: z.number().int().nonnegative(),
        sales: z.number().int().nonnegative(),
      }),
    )
    .readonly(),
  weekly: z
    .array(
      reportsWeekSchema.extend({
        amountMinor: z.number().int().nonnegative(),
      }),
    )
    .readonly(),
  rows: z
    .array(
      z.object({
        orderId: z.string().uuid(),
        paidAt: z.iso.datetime(),
        description: z.string(),
        source: reportsEarningSourceSchema,
        amountMinor: z.number().int().nonnegative(),
      }),
    )
    .readonly(),
  truncated: z.boolean(),
});

export const reportsOverviewSchema = z.object({
  period: reportsPeriodSchema,
  generatedAt: z.iso.datetime(),
  /** What this actor's answer includes, so a screen never guesses. */
  access: z.object({ money: z.boolean(), people: z.boolean() }),
  club: z.object({
    members: z.number().int().nonnegative(),
    courts: z.number().int().nonnegative(),
    /** Whether the club can take card payments yet (no amount). */
    paymentsReady: z.boolean(),
  }),
  activity: reportsActivitySchema,
  filling: reportsFillingSchema,
  newPeople: reportsNewPeopleSchema,
  slipping: reportsSlippingSchema,
  /** Money: present only for payments readers (see the file comment). */
  earnings: reportsEarningsSchema.optional(),
});
export type ReportsOverview = z.infer<typeof reportsOverviewSchema>;
export type ReportsSessionRow = z.infer<typeof reportsSessionRowSchema>;
export type ReportsEarnings = z.infer<typeof reportsEarningsSchema>;
export type ReportsPeriod = z.infer<typeof reportsPeriodSchema>;
