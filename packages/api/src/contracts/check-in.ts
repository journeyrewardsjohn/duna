/**
 * Contracts: smart check-in (CHECKIN). One scan of a member's pass answers
 * who it is and what they can be checked in to right now; one confirm
 * records it through the attendance writer that already owns that kind of
 * thing. docs/product/check-in.md is the reference for every field, refusal
 * and default here.
 *
 * Money: a match may say that payment is owed (`payment`). The amount is
 * present only for roles that may see club money; see
 * `MONEY_PATHS.checkInResolve` in ../money-visibility.ts. Health never
 * appears.
 */
import { z } from "zod";

/** What a person can be checked in to. `id` is the thing itself. */
export const checkInTargetKindSchema = z.enum([
  /** A session, lesson or class from Offerings (a catalog occurrence). */
  "catalog-session",
  /** An event entry, open play or a programme session someone registered for. */
  "session",
  "court-booking",
  /** A match on the club's courts (a pickup game). */
  "match",
  /** Open play a member walks into on their membership, without a booking. */
  "member-entry",
  /** A coach arriving for the sessions they run today. `id` is the club. */
  "staff-arrival",
]);

export const checkInTargetSchema = z.object({
  kind: checkInTargetKindSchema,
  id: z.string().uuid(),
});

export const checkInBlockerCodeSchema = z.enum([
  "payment-owed",
  /** Something is unsettled, said to roles that may not know about payments. */
  "desk-hold",
  "waiver-unsigned",
  "membership-lapsed",
  "too-early",
  "too-late",
]);

/** What to do about a blocker; the screen turns it into one control. */
export const checkInBlockerActionSchema = z.discriminatedUnion("kind", [
  /** Open the existing desk payment for this booking in Schedule. */
  z.object({
    kind: z.literal("take-payment"),
    scheduleSource: z.enum([
      "court-booking",
      "pickup",
      "calendar-session",
      "catalog-occurrence",
    ]),
    scheduleItemId: z.string().uuid(),
    localDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  /** Show the member this address (as a QR) to sign on their own phone. */
  z.object({
    kind: z.literal("sign-waiver"),
    url: z.string().url(),
    documentTitle: z.string(),
  }),
  /** The person's memberships in People. */
  z.object({ kind: z.literal("renew-membership") }),
]);

export const checkInBlockerSchema = z.object({
  code: checkInBlockerCodeSchema,
  /** Plain words, no amount of money. */
  message: z.string(),
  action: checkInBlockerActionSchema.optional(),
});

export const checkInMatchSchema = z.object({
  target: checkInTargetSchema,
  /** What to call it on the card. */
  label: z.enum([
    "session",
    "lesson",
    "class",
    "event",
    "open-play",
    "court-booking",
    "match",
    "coaching",
  ]),
  title: z.string(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  placeId: z.string().uuid().optional(),
  placeName: z.string().optional(),
  courtName: z.string().optional(),
  role: z.enum(["player", "coach"]),
  booked: z.boolean(),
  /** `ready`: one tap. `blocked`: see `blockers`. `checked-in`: already done. */
  state: z.enum(["ready", "blocked", "checked-in"]),
  checkedInAt: z.iso.datetime().optional(),
  blockers: z.array(checkInBlockerSchema).readonly(),
  /**
   * Present when payment is owed and the role may know who has paid. The
   * amount is present only for roles that may see club money.
   */
  payment: z
    .object({
      amountMinor: z.number().int().positive().optional(),
      currency: z.string().length(3).optional(),
    })
    .optional(),
  /** A coach's arrival: how many sessions they run today. */
  sessionCount: z.number().int().positive().optional(),
});

export const checkInPersonSchema = z.object({
  id: z.string().uuid(),
  /** A junior is first name and last initial. */
  displayName: z.string(),
  photoUrl: z.string().optional(),
  isJunior: z.boolean(),
});

export const checkInMembershipSchema = z.object({
  /** `staff`: works here. `none`: known to the club, no membership. */
  state: z.enum(["active", "lapsed", "none", "staff"]),
  planName: z.string().optional(),
  validUntil: z.iso.datetime().optional(),
});

export const checkInSettingsSchema = z.object({
  opensMinutesBefore: z.number().int().min(0).max(240),
  closesMinutesAfterEnd: z.number().int().min(0).max(240),
  autoConfirm: z.boolean(),
  autoConfirmSeconds: z.number().int().min(2).max(10),
  /** Members may check themselves in from their own phone, with a tap. */
  selfCheckIn: z.boolean(),
  /**
   * Members may check themselves in when their phone is at the place
   * (docs/product/arrival.md). The server checks the position.
   */
  arrivalCheckIn: z.boolean(),
  /** How close to the place counts as there. */
  arrivalRadiusMeters: z.number().int().min(50).max(1000),
});

export const checkInSurfaceSchema = z.enum(["desk", "pro"]);
export const checkInMethodSchema = z.enum([
  "scanner",
  "camera",
  "search",
  "typed-code",
]);

export const checkInResolveInputSchema = z
  .object({
    /** What the scanner or camera read, prefixes and all. */
    code: z.string().trim().min(6).max(260).optional(),
    personId: z.string().uuid().optional(),
    /** The place this desk or phone is at; its matches rank first. */
    placeId: z.string().uuid().optional(),
    /** When the scan happened on the device. */
    at: z.iso.datetime(),
  })
  .refine((value) => Boolean(value.code) !== Boolean(value.personId), {
    message: "Send a code or a person, not both.",
    path: ["code"],
  });

const checkInResolveShape = z.object({
  /**
   * `matched`: `person` and `matches` are set (matches may be empty: "not
   * booked on anything"). The others carry no person.
   */
  outcome: z.enum([
    "matched",
    /** Not a Duna pass, or no pass with this code. */
    "not-found",
    /** The pass was replaced; the member's app shows the new one. */
    "pass-revoked",
    /** A real pass, but this person has nothing to do with this club. */
    "not-at-this-club",
    /** A coach scanned someone who is on none of the coach's sessions. */
    "not-on-your-sessions",
  ]),
  person: checkInPersonSchema.optional(),
  membership: checkInMembershipSchema.optional(),
  /**
   * How old the code was. `static`: a code that never changes (Apple
   * Wallet, print). `legacy`: the earlier credential or a typed member
   * number. Informational: every one of these resolves.
   */
  codeFreshness: z.enum(["fresh", "stale", "static", "legacy"]).optional(),
  /** Ranked; the best match is first. */
  matches: z.array(checkInMatchSchema).readonly(),
  /** Whether this role may check someone in past a blocker, with a reason. */
  canOverride: z.boolean(),
  /** Whether this role may open the walk-in / booking flow. */
  canBook: z.boolean(),
  settings: checkInSettingsSchema,
  resolvedAt: z.iso.datetime(),
});

export const checkInConfirmInputSchema = z.object({
  personId: z.string().uuid(),
  target: checkInTargetSchema,
  /** Required when anything blocks; staff who manage sessions only. */
  override: z.object({ reason: z.string().trim().min(3).max(300) }).optional(),
  placeId: z.string().uuid().optional(),
  at: z.iso.datetime(),
  surface: checkInSurfaceSchema,
  method: checkInMethodSchema,
  idempotencyKey: z.string().uuid(),
});

export const checkInRefusalCodeSchema = z.enum([
  /** Something blocks and no override reason came with it. */
  "BLOCKED",
  /** This role may not override. */
  "OVERRIDE_NOT_ALLOWED",
  /** The person is not on that thing (any more), or it is not near in time. */
  "TARGET_NOT_AVAILABLE",
]);

const checkInConfirmShape = z.object({
  status: z.enum(["checked-in", "already-checked-in", "refused"]),
  target: checkInTargetSchema,
  checkedInAt: z.iso.datetime().optional(),
  refusal: z
    .object({
      code: checkInRefusalCodeSchema,
      message: z.string(),
      blockers: z.array(checkInBlockerSchema).readonly(),
    })
    .optional(),
});

export const checkInTodayInputSchema = z.object({
  at: z.iso.datetime(),
  limit: z.number().int().min(1).max(200).default(50),
});

export const checkInTodayEntrySchema = z.object({
  id: z.string().uuid(),
  person: checkInPersonSchema,
  kind: checkInTargetKindSchema,
  title: z.string(),
  checkedInAt: z.iso.datetime(),
  overridden: z.boolean(),
  role: z.enum(["player", "coach"]),
});

const checkInTodayShape = z.object({
  localDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  entries: z.array(checkInTodayEntrySchema).readonly(),
});

export const checkInSearchInputSchema = z.object({
  query: z.string().trim().min(2).max(80),
});

export const checkInSearchSchema = z.object({
  people: z.array(checkInPersonSchema).readonly(),
});

export const checkInSetSettingsInputSchema = checkInSettingsSchema
  .partial()
  .extend({ idempotencyKey: z.string().uuid() });

export const checkInReplacePassInputSchema = z.object({
  personId: z.string().uuid(),
  reason: z.enum(["lost", "stolen", "replaced", "left-club"]),
  confirmed: z.literal(true),
  idempotencyKey: z.string().uuid(),
});

export const checkInReplacePassSchema = z.object({
  personId: z.string().uuid(),
  replacedAt: z.iso.datetime(),
});

/* ---------------------------------------------------------------- self */

/**
 * `player.checkIn.self`: a member checks themselves in from their own phone
 * (the arrival package calls this when the phone is at the club). The
 * server decides everything; a place or a time the phone sends is a hint.
 */
/**
 * Where the phone says it is, sent only with a self check-in. The server
 * compares it with the place and forgets it: it is never stored or logged.
 */
export const checkInArrivalEvidenceSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  /** The phone's own estimate of how far off the position may be. */
  accuracyMeters: z.number().min(0).max(5000),
  /** When the phone took the position. */
  capturedAt: z.iso.datetime(),
});

export const checkInSelfInputSchema = z.object({
  organizationId: z.string().uuid(),
  /** Omit to let the server choose when exactly one thing is ready. */
  target: checkInTargetSchema.optional(),
  placeId: z.string().uuid().optional(),
  at: z.iso.datetime(),
  /** The phone's position: makes this a check-in "by arrival". */
  arrival: checkInArrivalEvidenceSchema.optional(),
  /** A guardian's phone, for their junior. Omit for oneself. */
  forPersonId: z.string().uuid().optional(),
  idempotencyKey: z.string().uuid(),
});

export const checkInSelfRefusalCodeSchema = z.enum([
  /** The club has not turned on checking in from the app. */
  "SELF_CHECK_IN_OFF",
  /** Nothing booked here near this time. */
  "NOT_BOOKED",
  "PAYMENT_OWED",
  "WAIVER_NEEDED",
  "MEMBERSHIP_LAPSED",
  "TOO_EARLY",
  "TOO_LATE",
  /** A junior's own account: a coach or the desk checks juniors in. */
  "ASK_THE_DESK",
  /** The phone is not at the place (or the place has no map position). */
  "NOT_AT_THE_PLACE",
  /** The position was too old or too vague to count. */
  "LOCATION_NOT_FRESH",
]);

/** What the member must do first; their own money, so the amount is theirs to see. */
export const checkInSelfTodoSchema = z.object({
  code: checkInSelfRefusalCodeSchema,
  message: z.string(),
  target: checkInTargetSchema.optional(),
  amountMinor: z.number().int().positive().optional(),
  currency: z.string().length(3).optional(),
  /** Where to sign, when a waiver is needed. */
  url: z.string().url().optional(),
  /** When check-in opens, when it is too early. */
  opensAt: z.iso.datetime().optional(),
});

const checkInSelfShape = z.object({
  /**
   * `checked-in` / `already-checked-in`: done. `choose`: more than one thing
   * is ready; call again with a `target` from `matches`. `refused`: see
   * `todo`, most important first.
   */
  status: z.enum(["checked-in", "already-checked-in", "choose", "refused"]),
  target: checkInTargetSchema.optional(),
  title: z.string().optional(),
  checkedInAt: z.iso.datetime().optional(),
  /** How it was accepted: the phone was at the place, or a tap alone. */
  by: z.enum(["arrival", "app"]).optional(),
  matches: z.array(checkInMatchSchema).readonly(),
  todo: z.array(checkInSelfTodoSchema).readonly(),
});

export type CheckInTarget = z.infer<typeof checkInTargetSchema>;
export type CheckInTargetKind = z.infer<typeof checkInTargetKindSchema>;
export type CheckInBlocker = z.infer<typeof checkInBlockerSchema>;
export type CheckInBlockerCode = z.infer<typeof checkInBlockerCodeSchema>;
export type CheckInMatch = z.infer<typeof checkInMatchSchema>;
export type CheckInPerson = z.infer<typeof checkInPersonSchema>;
export type CheckInMembership = z.infer<typeof checkInMembershipSchema>;
export type CheckInSettings = z.infer<typeof checkInSettingsSchema>;
export type CheckInSelfTodo = z.infer<typeof checkInSelfTodoSchema>;
export type CheckInArrivalEvidence = z.infer<
  typeof checkInArrivalEvidenceSchema
>;

/*
 * The large outputs are named interfaces, and their schemas are typed by
 * them, so the app router's declaration refers to each by name instead of
 * writing its whole shape out (the router's declaration is close to the
 * compiler's size limit, TS7056).
 */
/* eslint-disable @typescript-eslint/no-empty-object-type */

export interface CheckInResolve extends z.infer<typeof checkInResolveShape> {}
export const checkInResolveSchema: z.ZodType<CheckInResolve> =
  checkInResolveShape;

export interface CheckInSelf extends z.infer<typeof checkInSelfShape> {}
export const checkInSelfSchema: z.ZodType<CheckInSelf> = checkInSelfShape;

export interface CheckInToday extends z.infer<typeof checkInTodayShape> {}
export const checkInTodaySchema: z.ZodType<CheckInToday> = checkInTodayShape;

export interface CheckInConfirm extends z.infer<typeof checkInConfirmShape> {}
export const checkInConfirmSchema: z.ZodType<CheckInConfirm> =
  checkInConfirmShape;
